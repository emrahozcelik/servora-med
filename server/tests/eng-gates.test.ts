import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { engProfileV1, engProfileV2 } from '../src/db/eng-acl-digest.js';
import { PLATFORM_ACCESS_V10, PLATFORM_ACCESS_V10_HEAD, PLATFORM_ACCESS_V11, PLATFORM_ACCESS_V11_HEAD,
  PLATFORM_ACCESS_V12, PLATFORM_ACCESS_V12_HEAD } from '../src/db/platform-access.js';
import { assertReleaseCatalog, sha256, parseHostRecord, resolveRelease, migrationIdentity, backupFormat } from '../src/db/eng-gates.js';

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
  it('binds the controlled catalog and the pending ledger prefix before migration', () => {
    const versions = [PLATFORM_ACCESS_V10_HEAD, PLATFORM_ACCESS_V11_HEAD];
    const prior = versions.slice(0, 1);
    const host = JSON.stringify({ ...record, profileVersion: 2, activeAclDigest: engProfileV2.activeAclDigest,
      status: 'pending', ledgerDigest: sha256(JSON.stringify(prior)) });
    const candidate = resolveRelease({ ...installed, marker: PLATFORM_ACCESS_V11 + '\n',
      definition: JSON.stringify(engProfileV2), host }, 'migration');
    assertReleaseCatalog(candidate, versions);
    expect(() => assertReleaseCatalog(candidate, prior)).toThrow('ENG_CATALOG_MISMATCH');
    expect(() => assertReleaseCatalog(prep, versions)).toThrow('ENG_CATALOG_MISMATCH');
    expect(() => assertReleaseCatalog(candidate, ['001_changed', ...versions])).toThrow('ENG_HOST_RECORD_MISMATCH');
  });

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

it('binds V11 to v2 and permits 087 only as the pending predecessor', () => {
  const current = { ...installed, marker: PLATFORM_ACCESS_V11 + '\n', definition: JSON.stringify(engProfileV2) };
  const v2 = { ...record, profileVersion: 2, activeAclDigest: engProfileV2.activeAclDigest, ledgerHead: PLATFORM_ACCESS_V11_HEAD };
  const host = JSON.stringify(v2);
  expect(backupFormat(resolveRelease({ ...current, host }))).toMatchObject({
    formatVersion: 2, platformProfile: { profileVersion: 2, activeAclDigest: engProfileV2.activeAclDigest },
  });
  for (const input of [{ ...current, host, marker }, { ...current, host, definition },
    { ...current, host: JSON.stringify(record) }, { ...installed, host },
    { ...current, host: JSON.stringify({ ...v2, ledgerHead: PLATFORM_ACCESS_V10_HEAD }) }]) {
    expect(() => resolveRelease(input)).toThrow('ENG_HOST_RECORD_MISMATCH');
  }
  const prior = JSON.stringify({ ...v2, status: 'pending', ledgerHead: PLATFORM_ACCESS_V10_HEAD });
  expect(resolveRelease({ ...current, host: prior }, 'migration').kind).toBe('v5b');
  expect(() => resolveRelease({ ...current, host: prior })).toThrow();
});

it('binds V12 to 089 even though it shares the V11 ACL profile', () => {
  const versions = [PLATFORM_ACCESS_V10_HEAD, PLATFORM_ACCESS_V11_HEAD, PLATFORM_ACCESS_V12_HEAD];
  const current = { ...installed, marker: PLATFORM_ACCESS_V12 + '\n', definition: JSON.stringify(engProfileV2) };
  const v2 = { ...record, profileVersion: 2, activeAclDigest: engProfileV2.activeAclDigest,
    ledgerHead: PLATFORM_ACCESS_V12_HEAD, ledgerDigest: sha256(JSON.stringify(versions)) };
  const host = JSON.stringify(v2);
  const release = resolveRelease({ ...current, host });
  expect(backupFormat(release)).toMatchObject({ formatVersion: 2, platformProfile: { profileVersion: 2 } });
  expect(() => resolveRelease({ ...current, host, marker: PLATFORM_ACCESS_V11 + '\n' })).toThrow('ENG_HOST_RECORD_MISMATCH');
  for (const count of [1, 2]) {
    const prefix = versions.slice(0, count);
    const prior = { ...v2, ledgerHead: prefix.at(-1), ledgerDigest: sha256(JSON.stringify(prefix)) };
    expect(() => resolveRelease({ ...current, host: JSON.stringify(prior) })).toThrow('ENG_HOST_RECORD_MISMATCH');
    const pending = resolveRelease({ ...current, host: JSON.stringify({ ...prior, status: 'pending' }) }, 'migration');
    expect(() => assertReleaseCatalog(pending, versions)).not.toThrow();
    expect(() => assertReleaseCatalog(pending, prefix)).toThrow('ENG_CATALOG_MISMATCH');
  }
});

it('admits 090 under V5a but never reuses the V12 V5b profile or a pending handoff', () => {
  const marker = 'servora-platform-db-access-v13\n';
  const head = '090_eng_visit_ledger';
  const v5a = resolveRelease({ marker, installedSha: installed.installedSha });
  expect(v5a).toEqual({ kind: 'v5a', head });
  expect(() => assertReleaseCatalog(v5a, [PLATFORM_ACCESS_V12_HEAD])).toThrow('ENG_CATALOG_MISMATCH');
  for (const status of ['active', 'pending']) {
    const host = JSON.stringify({ ...record, profileVersion: 2, activeAclDigest: engProfileV2.activeAclDigest,
      ledgerHead: head, ledgerDigest: sha256(JSON.stringify([head])), status });
    expect(() => resolveRelease({ ...installed, marker, definition: JSON.stringify(engProfileV2), host },
      status === 'active' ? 'runtime' : 'migration')).toThrow('ENG_HOST_RECORD_MISMATCH');
  }
});

describe('V13 profile binding', () => {
  const head = '090_eng_visit_ledger';
  const versions = [PLATFORM_ACCESS_V11_HEAD, PLATFORM_ACCESS_V12_HEAD, head];
  const v3 = {
    profileName: engProfileV2.profileName, profileVersion: 3,
    activeAclDigest: '621741e1f08f4fad4fa57ed5b34a539740aea7931de05115a2f11499c96a3b3d',
    fencedAclDigest: '35ae7f14d35e9f8033fdf9b11d729445610492ce989c2a646ece34c4e29171f3',
  };
  const files = { ...installed, marker: 'servora-platform-db-access-v13\n', definition: JSON.stringify(v3) };
  const host = { ...record, profileVersion: 3, activeAclDigest: v3.activeAclDigest, ledgerHead: head,
    ledgerDigest: sha256(JSON.stringify(versions)) };
  it('requires v3 at 090 and keeps format 2 free of private host fields', () => {
    const release = resolveRelease({ ...files, host: JSON.stringify(host) });
    assertReleaseCatalog(release, versions);
    expect(backupFormat(release)).toEqual({ formatVersion: 2, gitCommit: sha,
      platformProfile: { profileName: v3.profileName, profileVersion: 3, activeAclDigest: v3.activeAclDigest } });
    for (const change of [{ activeAclDigest: engProfileV2.activeAclDigest }, { fencedAclDigest: engProfileV2.fencedAclDigest }]) {
      expect(() => resolveRelease({ ...files, host: JSON.stringify(host), definition: JSON.stringify({ ...v3, ...change }) }))
        .toThrow('ENG_PROFILE_REQUIRED');
    }
    expect(() => resolveRelease({ ...files, marker: PLATFORM_ACCESS_V12 + '\n',
      host: JSON.stringify({ ...host, ledgerHead: PLATFORM_ACCESS_V12_HEAD }) })).toThrow('ENG_HOST_RECORD_MISMATCH');
  });

  it('allows a pending v3 record for 089 or 090 only, never runtime or backup', () => {
    for (const count of [2, 3]) {
      const prefix = versions.slice(0, count);
      const input = { ...files, host: JSON.stringify({ ...host, status: 'pending', ledgerHead: prefix.at(-1),
        ledgerDigest: sha256(JSON.stringify(prefix)) }) };
      const candidate = resolveRelease(input, 'migration');
      assertReleaseCatalog(candidate, versions);
      expect(() => resolveRelease(input)).toThrow('ENG_HOST_RECORD_MISMATCH');
      expect(() => backupFormat(candidate)).toThrow('ENG_HOST_RECORD_MISMATCH');
    }
    expect(() => resolveRelease({ ...files, host: JSON.stringify({ ...host, status: 'pending',
      ledgerHead: PLATFORM_ACCESS_V11_HEAD, ledgerDigest: sha256(JSON.stringify(versions.slice(0, 1))) }) },
    'migration')).toThrow('ENG_HOST_RECORD_MISMATCH');
  });
});
