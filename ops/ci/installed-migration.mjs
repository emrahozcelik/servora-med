// Disposable CI container only. Use the built server and the isolated PG17 service.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname } from 'node:path';
import { installedRelease } from '../recovery-tools/v5b-rebind.mjs';

const server = process.cwd();
const release = dirname(server);
const releaseSha = basename(release);
assert.ok(existsSync('/.dockerenv') && process.getuid() === 0);
assert.equal(server, '/opt/servora-med/releases/' + 'a'.repeat(40) + '/server');
const db = server + '/dist/db';
const { Client, Pool } = createRequire(server + '/package.json')('pg');
const { engProfileV2, engProfileV3 } = await import(db + '/eng-acl-digest.js');
const { sha256, PROFILE_FILE } = await import(db + '/eng-gates.js');
const { writeHostRecord } = await import(db + '/eng-host.js');
const { loadMigrationCatalog } = await import(db + '/migration-catalog.js');
const { runMigrations } = await import(db + '/migrate-runner.js');
const { PostgresMigrationStore } = await import(db + '/index.js');
const { configurePlatformAccess, transferEngGuardOwnership, platformDatabaseIdentity,
  PLATFORM_ACCESS_MARKER, PLATFORM_ACCESS_V12, PLATFORM_ACCESS_V12_HEAD, PLATFORM_ACCESS_V13, PLATFORM_ACCESS_V13_HEAD } =
  await import(db + '/platform-access.js');

const admin = { host: '127.0.0.1', port: 5432, user: 'platform_pg_admin', password: 'platform_fixture_only' };
const cluster = new Client({ ...admin, database: 'postgres' });
const envFile = '/etc/servora-med/servora-med-migration.env';
const invocationId = randomUUID();
const catalog = await loadMigrationCatalog(db + '/migrations');
const versions = catalog.entries.map(entry => entry.version);
const contract = process.argv[2];
assert.ok(contract === 'v12' || contract === 'v13');
const [prefixCount, marker, head, profile, upgrade] = contract === 'v12'
  ? [87, PLATFORM_ACCESS_V12, PLATFORM_ACCESS_V12_HEAD, engProfileV2, 'upgrade-v2']
  : [89, PLATFORM_ACCESS_V13, PLATFORM_ACCESS_V13_HEAD, engProfileV3, 'upgrade-v3'];
assert.equal(versions.at(-1), head);
const predecessor = versions.slice(0, prefixCount);
const roles = { owner: 'eng_owner', migrator: 'eng_migrator', runtime: 'eng_runtime' };
const access = (expectedIdentity, previous) => ({
  database: 'eng_pending', roles, expectedIdentity,
  profile: { kind: 'v5b', guard: 'eng_guard', profileVersion: profile.profileVersion - (previous ? 1 : 0) },
  expectedVersions: previous ? predecessor : versions,
});

function migrate(identity, extra = {}, expectedError) {
  const env = { PATH: process.env.PATH, NODE_ENV: 'production', SERVORA_CONTROLLED_MIGRATION: '1',
    SERVORA_RELEASE_SHA: releaseSha, MIGRATION_EXPECTED_IDENTITY: identity, ...extra };
  const result = spawnSync('runuser', ['-u', 'servora-med-migrate', '--', 'env', '-i',
    ...Object.entries(env).map(([key, value]) => key + '=' + value),
    process.execPath, '--env-file=' + envFile, db + '/migrate.js'], { encoding: 'utf8', timeout: 90000 });
  if (result.error) throw result.error;
  assert.equal(result.status, expectedError ? 1 : 0, result.stderr);
  if (expectedError) assert.ok(result.stderr.includes('Error: ' + expectedError), result.stderr);
}

async function preparePending(client, identity) {
  // Build the historical source with its own grants before the privileged handoff.
  const prefix = '/tmp/eng-prefix';
  mkdirSync(prefix);
  for (const entry of catalog.entries.slice(0, prefixCount)) copyFileSync(entry.path, prefix + '/' + entry.filename);
  const pool = new Pool({ ...admin, database: 'eng_pending', options: '-c role=eng_owner' });
  try {
    await runMigrations({ migrationsDirectory: prefix, store: new PostgresMigrationStore(pool),
      requireOrderedPrefix: true, logger: { info() {}, error() {} } });
  } finally { await pool.end(); }
  const history = await ledger(client);
  assert.deepEqual(history, predecessor);
  const previous = access(identity, true);
  await configurePlatformAccess(client, { ...previous, previousOwner: roles.owner });
  const definition = JSON.stringify(profile) + '\n';
  writeFileSync(db + '/' + PROFILE_FILE, definition, { mode: 0o644 });
  const manifest = [[PLATFORM_ACCESS_MARKER, marker + '\n'], [PROFILE_FILE, definition],
    ...catalog.entries.map(entry => ['migrations/' + entry.filename, readFileSync(entry.path)])]
    .map(([name, contents]) => 'f ./server/dist/db/' + name + ' ' + sha256(contents) + '\n').join('');
  const artifactSha256 = sha256('isolated migration fixture');
  writeFileSync(release + '/.servora-release-content.sha256', manifest, { mode: 0o600 });
  writeFileSync(release + '/.servora-release-artifact.sha256', artifactSha256 + '\n', { mode: 0o600 });
  assert.deepEqual(installedRelease(releaseSha), { versions, definition: profile, artifact: artifactSha256 });
  const { profileName, profileVersion, activeAclDigest } = profile;
  const now = new Date().toISOString();
  const pending = { profileName, profileVersion, activeAclDigest, releaseSha, artifactSha256,
    databaseIdentity: identity, ledgerHead: history.at(-1), ledgerDigest: sha256(JSON.stringify(history)),
    hostProfileDigest: sha256('eng_pending:eng_owner:eng_migrator:eng_runtime:eng_guard'),
    status: 'pending', invocationId, createdAt: now, updatedAt: now };
  writeHostRecord(pending);
  await transferEngGuardOwnership(client, previous, 'prepare');
  return pending;
}

function checkRebind(pending) {
  const runtimeFile = '/etc/servora-med/servora-med.env';
  writeFileSync(runtimeFile, [
    'DATABASE_URL=postgresql://eng_runtime:runtime_fixture_only@127.0.0.1:5432/eng_pending',
    'PLATFORM_DB_NAME=eng_pending', 'DB_SCHEMA_OWNER_ROLE=eng_owner', 'DB_MIGRATION_ROLE=eng_migrator',
    'DB_RUNTIME_ROLE=eng_runtime', 'DB_GUARD_ROLE=eng_guard', '',
  ].join('\n'));
  const probe = (...args) => {
    const result = spawnSync('runuser', ['-u', 'servora-med', '--', 'env', '-i',
      'PATH=' + process.env.PATH, 'SERVORA_RELEASE_SHA=' + releaseSha,
      process.execPath, '--env-file=' + runtimeFile, db + '/platform-access-cli.js', ...args],
    { encoding: 'utf8', timeout: 90000 });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const ledgerDigest = sha256(JSON.stringify(versions));
  const expected = { databaseIdentity: pending.databaseIdentity, releaseSha, invocationId,
    ledgerHead: head, ledgerDigest };
  assert.deepEqual(probe('verify-rebind', '--invocation-id', invocationId), { ...expected, migrationsApplied: versions.length - prefixCount });
  writeHostRecord({ ...pending, status: 'active', ledgerHead: head,
    ledgerDigest, updatedAt: new Date().toISOString() });
  assert.deepEqual(probe('rebind-preflight'), { ...expected, migrationsApplied: 0 });
  console.log('Verified installed rebind', predecessor.at(-1), head, 'profile', profile.profileVersion);
}

async function ledger(client) {
  return (await client.query('SELECT version FROM public.schema_migrations ORDER BY version')).rows.map(r => r.version);
}

await cluster.connect();
try {
  await cluster.query('CREATE ROLE eng_owner NOLOGIN NOINHERIT');
  await cluster.query('CREATE ROLE eng_guard NOLOGIN NOINHERIT');
  await cluster.query("CREATE ROLE eng_runtime LOGIN NOINHERIT PASSWORD 'runtime_fixture_only'");
  await cluster.query("CREATE ROLE eng_migrator LOGIN NOINHERIT PASSWORD 'migration_fixture_only'");
  await cluster.query('GRANT eng_owner TO eng_migrator WITH SET TRUE, INHERIT FALSE, ADMIN FALSE');
  for (const database of ['eng_preparation', 'eng_pending']) {
    await cluster.query('CREATE DATABASE ' + database + ' OWNER eng_owner');
    const client = new Client({ ...admin, database });
    let pending;
    await client.connect();
    try {
      const identity = await platformDatabaseIdentity(client);
      writeFileSync(envFile, [
        'MIGRATION_DATABASE_URL=postgresql://eng_migrator:migration_fixture_only@127.0.0.1:5432/' + database,
        'MIGRATION_EXPECTED_DATABASE=' + database, 'MIGRATION_EXPECTED_LOGIN=eng_migrator',
        'MIGRATION_OWNER_ROLE=eng_owner', '',
      ].join('\n'));
      const invocation = { MIGRATION_EXPECTED_INVOCATION_ID: invocationId };
      if (database === 'eng_preparation') {
        migrate(identity, invocation, 'MIGRATION_IDENTITY_CONFIGURATION_INCOMPLETE');
        migrate('0:0', {}, 'MIGRATION_IDENTITY_MISMATCH');
        migrate(identity);
      } else {
        pending = await preparePending(client, identity);
        migrate(identity, {}, 'MIGRATION_IDENTITY_CONFIGURATION_INCOMPLETE');
        migrate(identity, { MIGRATION_EXPECTED_INVOCATION_ID: randomUUID() }, 'MIGRATION_IDENTITY_CONFIGURATION_INCOMPLETE');
        migrate('0:0', invocation, 'MIGRATION_IDENTITY_CONFIGURATION_INCOMPLETE');
        migrate(identity, { ...invocation, SERVORA_RELEASE_SHA: 'b'.repeat(40) }, 'ENG_RELEASE_INVALID');
        assert.deepEqual(await ledger(client), predecessor);
        migrate(identity, invocation);
        await transferEngGuardOwnership(client, access(identity, false), upgrade);
      }
      assert.deepEqual(await ledger(client), versions);
      console.log(database, 'verified through', versions.at(-1));
    } finally { await client.end(); }
    if (pending) checkRebind(pending);
    await cluster.query('DROP DATABASE ' + database);
  }
  await cluster.query('DROP ROLE eng_runtime, eng_guard, eng_migrator, eng_owner');
} finally { await cluster.end(); }
