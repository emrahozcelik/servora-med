import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { engProfileV1 } from '../src/db/eng-acl-digest.js';
import { PLATFORM_ACCESS_V10, PLATFORM_ACCESS_V10_HEAD } from '../src/db/platform-access.js';
import { parseHostRecord, resolveRelease, migrationIdentity, backupFormat } from '../src/db/eng-gates.js';

const { fencedAclDigest, ...profile } = engProfileV1;
const sha = 'a'.repeat(40);
const digest = '1'.repeat(64);
const record = {
  ...profile, releaseSha: sha, artifactSha256: digest, databaseIdentity: '123:456',
  ledgerDigest: digest, ledgerHead: PLATFORM_ACCESS_V10_HEAD, hostProfileDigest: digest,
  status: 'active', invocationId: '69ba7b0f-e766-412a-8750-3037e6576c30',
  createdAt: '2026-12-18T01:00:00.000Z', updatedAt: '2026-12-18T01:01:00.000Z',
};
const marker = PLATFORM_ACCESS_V10 + '\n';
const definition = JSON.stringify(engProfileV1);
const installed = { marker, definition, releaseSha: sha, installedSha: sha };
const legacy = resolveRelease({});
const prep = resolveRelease({ marker, installedSha: sha });
const active = resolveRelease({ ...installed, host: JSON.stringify(record) });
const pending = resolveRelease({ ...installed, host: JSON.stringify({ ...record, status: 'pending' }) }, 'migration');
const user = 'servora-med-migrate';
const credentials = {
  SERVORA_CONTROLLED_MIGRATION: '1', MIGRATION_DATABASE_URL: 'postgresql://m@localhost/db',
  MIGRATION_EXPECTED_DATABASE: 'db', MIGRATION_EXPECTED_LOGIN: 'm',
  MIGRATION_OWNER_ROLE: 'o', MIGRATION_EXPECTED_IDENTITY: record.databaseIdentity,
};
const invocation = { ...credentials, MIGRATION_EXPECTED_INVOCATION_ID: record.invocationId };

describe('PG14b startup and migration', () => {
  it('allows format 1 only for legacy and V5a', () => {
    expect(legacy.kind).toBe('legacy');
    expect(prep.kind).toBe('v5a');
    expect(active.kind).toBe('v5b');
    expect(backupFormat(legacy)).toEqual({ formatVersion: 1 });
    expect(backupFormat(prep)).toEqual({ formatVersion: 1 });
    expect(backupFormat(active)).toEqual({ formatVersion: 2, platformProfile: profile, gitCommit: sha });
    expect(() => backupFormat(pending)).toThrow('ENG_HOST_RECORD_MISMATCH');
  });

  it('refuses invalid combinations without downgrade', () => {
    const host = JSON.stringify(record);
    for (const input of [{ host }, { marker, host }, { definition }, { marker: 'unknown' }, installed,
      { ...installed, host: '{' }, { ...installed, host, releaseSha: undefined },
      { ...installed, host, installedSha: 'f'.repeat(40) },
      { ...installed, host, definition: JSON.stringify({ ...engProfileV1, fencedAclDigest: digest }) },
      { ...installed, host: JSON.stringify({ ...record, status: 'pending' }) }]) {
      expect(() => resolveRelease(input)).toThrow();
    }
    expect(() => resolveRelease({ ...installed, host }, 'migration')).toThrow();
    expect(() => resolveRelease(installed, 'migration')).toThrow();
  });

  it('rejects unknown, unsafe and malformed host data', () => {
    for (const changes of [{ password: 'secret' }, { profileVersion: 2 }, { status: 'ok' },
      { activeAclDigest: digest }, { ledgerHead: '' }, { updatedAt: 'yesterday' },
      { invocationId: 'abc' }, { databaseIdentity: '1' }, { artifactSha256: sha }]) {
      expect(() => parseHostRecord(JSON.stringify({ ...record, ...changes }))).toThrow();
    }
  });

  it('requires the complete controlled identity and isolates marked migration', () => {
    expect(migrationIdentity(legacy, {}, 'developer')).toBeUndefined();
    for (const mode of [legacy, prep]) {
      expect(migrationIdentity(mode, credentials, user)?.target).toBe(record.databaseIdentity);
      expect(() => migrationIdentity(mode, invocation, user)).toThrow();
      expect(() => migrationIdentity(mode, { MIGRATION_EXPECTED_INVOCATION_ID: '' }, user)).toThrow();
    }
    expect(migrationIdentity(pending, invocation, user)?.target).toBe(record.databaseIdentity);
    for (const mode of [prep, pending]) {
      expect(() => migrationIdentity(mode, {}, user)).toThrow();
      expect(() => migrationIdentity(mode, mode === prep ? credentials : invocation, 'servora-med')).toThrow();
    }
    for (const key of Object.keys(invocation)) {
      expect(() => migrationIdentity(pending, { ...invocation, [key]: undefined }, user)).toThrow();
    }
    for (const changes of [{ MIGRATION_EXPECTED_IDENTITY: '123:457' },
      { MIGRATION_EXPECTED_INVOCATION_ID: 'wrong' }, { DATABASE_URL: 'unexpected' }, { SERVORA_CONTROLLED_MIGRATION: '0' }]) {
      expect(() => migrationIdentity(pending, { ...invocation, ...changes }, user)).toThrow();
    }
  });
});

// Inject a dangling host record in each built child, without touching /var/lib.
it.each(['index', 'backup-worker', 'db/schema-check', 'db/migrate'])(
  'stops %s before reading database or backup credentials on an untrusted host entry', entry => {
    const preload = `
      import fs from 'node:fs';
      import { syncBuiltinESMExports } from 'node:module';
      const original = fs.lstatSync;
      console.error = (...args) => fs.writeSync(2, args.join(" "));
      fs.lstatSync = (path, options) => {
        if (['/', '/var', '/var/lib', '/var/lib/servora-med-platform'].includes(path)) return { isDirectory: () => true, uid: 0, mode: 0o755 };
        if (path === '/var/lib/servora-med-platform/profile.json') return { isFile: () => false };
        return original(path, options);
      };
      syncBuiltinESMExports();
    `;
    const result = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(preload),
      fileURLToPath(new URL('../dist/' + entry + '.js', import.meta.url))], {
      env: { NODE_ENV: 'production', BACKUP_WORKER_ENABLED: 'true' }, encoding: 'utf8', timeout: 15000,
    });
    expect(result.status).toBe(1);
    expect(result.stderr + result.stdout).toContain('ENG_FILE_UNTRUSTED');
  }, 20000,
);

it.each([
  ['verify-rebind'],
  ['verify-rebind', '--attempt-id', record.invocationId],
  ['rebind-preflight', '--invocation-id', record.invocationId],
])('rejects invalid rebind arguments before opening a database (%s)', (...args) => {
  const result = spawnSync(process.execPath, [
    fileURLToPath(new URL('../dist/db/platform-access-cli.js', import.meta.url)), ...args,
  ], { env: { NODE_ENV: 'production' }, encoding: 'utf8', timeout: 10000 });
  expect(result.status).toBe(1);
  expect(result.stderr.trim()).toBe('PLATFORM_ACCESS_ACTION_INVALID');
});
