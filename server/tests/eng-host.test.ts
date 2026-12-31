import { chmodSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { installedRelease as coordinatorRelease } from '../../ops/recovery-tools/v5b-rebind.mjs';
import { engProfileV1, engProfileV2, engProfileV3 } from '../src/db/eng-acl-digest.js';
import { sha256, PROFILE_FILE, type HostRecord } from '../src/db/eng-gates.js';
import { installedRelease, writeHostRecord } from '../src/db/eng-host.js';
import { PLATFORM_ACCESS_MARKER, PLATFORM_ACCESS_V10, PLATFORM_ACCESS_V10_HEAD,
  PLATFORM_ACCESS_V12, PLATFORM_ACCESS_V12_HEAD, PLATFORM_ACCESS_V13, PLATFORM_ACCESS_V13_HEAD } from '../src/db/platform-access.js';

const fixture = vi.hoisted(() => ({
  root: '', sha: 'a'.repeat(40), failRename: false, syncs: 0, uid: 0,
}));
vi.mock('node:url', async importOriginal => {
  const url = await importOriginal<typeof import('node:url')>();
  return { ...url, fileURLToPath: (file: string) => String(file).endsWith('/eng-host.ts')
    ? '/opt/servora-med/releases/' + fixture.sha + '/server/dist/db/eng-host.ts' : url.fileURLToPath(file) };
});

// Only substitute the host namespace and privileged operations. Exercise real
// file creation, fsync, archival, replacement and cleanup in a private directory.
vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs')>();
  const map = (path: string) => /^\/(opt|var)(\/|$)/.test(path) ? fixture.root + path : path;
  return {
    ...fs,
    realpathSync: (path: string) => path,
    lstatSync(path: string, options: object) {
      const info = fs.lstatSync(map(path), options);
      return info && Object.assign(info, { uid: path.endsWith('/profile.json') ? fixture.uid : 0, gid: 0 });
    },
    readdirSync: (path: string) => fs.readdirSync(map(path)),
    readFileSync: (path: string, encoding: BufferEncoding) => fs.readFileSync(map(path), encoding),
    openSync: (path: string, flags: string, mode: number) => fs.openSync(map(path), flags, mode),
    fchownSync: (fd: number, uid: number, gid: number) => expect([uid, gid]).toEqual([0, 0]),
    fsyncSync(fd: number) { fixture.syncs++; fs.fsyncSync(fd); },
    linkSync: (from: string, to: string) => fs.linkSync(map(from), map(to)),
    renameSync(from: string, to: string) {
      if (fixture.failRename) throw new Error('rename failed');
      fs.renameSync(map(from), map(to));
    },
    unlinkSync: (path: string) => fs.unlinkSync(map(path)),
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  if (fixture.root) rmSync(fixture.root, { recursive: true, force: true });
});

it.each([
  [engProfileV1, PLATFORM_ACCESS_V10, PLATFORM_ACCESS_V10_HEAD],
  [engProfileV2, PLATFORM_ACCESS_V12, PLATFORM_ACCESS_V12_HEAD],
  [engProfileV3, PLATFORM_ACCESS_V13, PLATFORM_ACCESS_V13_HEAD],
] as const)('archives the previous record and keeps it readable on failed replacement (%s)', (contract, marker, head) => {
  Object.assign(fixture, { uid: 0, syncs: 0, failRename: false });
  fixture.root = mkdtempSync(join(tmpdir(), 'eng-host-'));
  const release = join(fixture.root, 'opt/servora-med/releases', fixture.sha);
  const host = join(fixture.root, 'var/lib/servora-med-platform');
  const db = join(release, 'server/dist/db');
  mkdirSync(db, { recursive: true, mode: 0o755 });
  mkdirSync(join(host, 'evidence'), { recursive: true, mode: 0o755 });
  vi.stubEnv('SERVORA_RELEASE_SHA', fixture.sha);
  const { fencedAclDigest, ...profile } = contract;
  const record: HostRecord = {
    ...profile, releaseSha: fixture.sha, artifactSha256: 'b'.repeat(64), databaseIdentity: '123:456',
    ledgerDigest: 'c'.repeat(64), ledgerHead: head, hostProfileDigest: 'd'.repeat(64),
    status: 'pending', invocationId: '69ba7b0f-e766-412a-8750-3037e6576c30',
    createdAt: '2026-12-18T01:00:00.000Z', updatedAt: '2026-12-18T01:01:00.000Z',
  };
  const source = join(process.cwd(), 'src/db/migrations');
  const entries = readdirSync(source).filter(name => name.endsWith('.sql') && name.slice(0, 3) <= head.slice(0, 3)).sort();
  mkdirSync(join(db, 'migrations'), { mode: 0o755 });
  const files = [[PLATFORM_ACCESS_MARKER, marker + '\n'], [PROFILE_FILE, JSON.stringify(contract)],
    ...entries.map(name => ['migrations/' + name, readFileSync(join(source, name), 'utf8')])];
  const manifest = files.map(([name, data]) => {
    writeFileSync(join(db, name), data, { mode: 0o644 });
    chmodSync(join(db, name), 0o644);
    return 'f ./server/dist/db/' + name + ' ' + sha256(data);
  });
  writeFileSync(join(release, '.servora-release-artifact.sha256'), record.artifactSha256 + '\n', { mode: 0o600 });
  const content = join(release, '.servora-release-content.sha256');
  writeFileSync(content, '', { mode: 0o600 });
  const uid = vi.spyOn(process, 'geteuid').mockReturnValue(1000);
  expect(() => writeHostRecord(record)).toThrow('ROOT_REQUIRED');
  uid.mockReturnValue(0);
  expect(() => writeHostRecord(record)).toThrow('CONTENT_MISMATCH');
  writeFileSync(content, manifest.join('\n'));
  expect(coordinatorRelease(fixture.sha)).toEqual({
    artifact: record.artifactSha256, versions: entries.map(name => name.slice(0, -4)), definition: contract,
  });
  const last = join(db, 'migrations', head + '.sql');
  const sql = readFileSync(last, 'utf8');
  writeFileSync(last, sql + ' ');
  expect(() => coordinatorRelease(fixture.sha)).toThrow('V5B_REBIND_INCOMPLETE');
  writeFileSync(last, sql);
  expect(() => writeHostRecord({ ...record, artifactSha256: 'f'.repeat(64) })).toThrow('ARTIFACT_MISMATCH');
  writeHostRecord(record);
  expect(fixture.syncs).toBe(2);
  expect(installedRelease('migration')).toEqual({ kind: 'v5b', head: record.ledgerHead, record });
  expect(() => installedRelease()).toThrow('RECORD_MISMATCH');
  const active = { ...record, status: 'active' as const };
  fixture.failRename = true;
  expect(() => writeHostRecord(active)).toThrow('rename failed');
  expect(readdirSync(host).sort()).toEqual(['evidence', 'profile.json']);
  expect(installedRelease('migration')).toEqual({ kind: 'v5b', head: record.ledgerHead, record });
  fixture.failRename = false;
  writeHostRecord(active);
  expect(installedRelease()).toEqual({ kind: 'v5b', head: record.ledgerHead, record: active });
  const archives = readdirSync(join(host, 'evidence'));
  expect(archives.length).toBe(2);
  expect(JSON.parse(readFileSync(join(host, 'evidence', archives[0]), 'utf8'))).toEqual(record);
  fixture.uid = 1000;
  expect(() => installedRelease()).toThrow('UNTRUSTED');
});
