// Disposable CI container only. Use the built server and the isolated PG17 service.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname } from 'node:path';

const server = process.cwd();
const release = dirname(server);
const releaseSha = basename(release);
assert.ok(existsSync('/.dockerenv') && process.getuid() === 0);
assert.equal(server, '/opt/servora-med/releases/' + 'a'.repeat(40) + '/server');
const db = server + '/dist/db';
const { Client, Pool } = createRequire(server + '/package.json')('pg');
const { engProfileV2 } = await import(db + '/eng-acl-digest.js');
const { sha256, PROFILE_FILE } = await import(db + '/eng-gates.js');
const { writeHostRecord } = await import(db + '/eng-host.js');
const { loadMigrationCatalog } = await import(db + '/migration-catalog.js');
const { runMigrations } = await import(db + '/migrate-runner.js');
const { PostgresMigrationStore } = await import(db + '/index.js');
const { platformDatabaseIdentity, PLATFORM_ACCESS_MARKER, PLATFORM_ACCESS_V12, PLATFORM_ACCESS_V12_HEAD } =
  await import(db + '/platform-access.js');

const admin = { host: '127.0.0.1', port: 5432, user: 'platform_pg_admin', password: 'platform_fixture_only' };
const cluster = new Client({ ...admin, database: 'postgres' });
const envFile = '/etc/servora-med/servora-med-migration.env';
const invocationId = randomUUID();
const catalog = await loadMigrationCatalog(db + '/migrations');
const versions = catalog.entries.map(entry => entry.version);
assert.equal(versions.at(-1), PLATFORM_ACCESS_V12_HEAD);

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
  // Seed a real 087 predecessor so the pending invocation must apply 088 and 089.
  const prefix = '/tmp/eng-prefix';
  mkdirSync(prefix);
  for (const entry of catalog.entries.slice(0, 87)) copyFileSync(entry.path, prefix + '/' + entry.filename);
  const pool = new Pool({ ...admin, database: 'eng_pending', options: '-c role=eng_owner' });
  try {
    await runMigrations({ migrationsDirectory: prefix, store: new PostgresMigrationStore(pool),
      requireOrderedPrefix: true, logger: { info() {}, error() {} } });
  } finally { await pool.end(); }
  const history = await ledger(client);
  assert.deepEqual(history, versions.slice(0, 87));
  const definition = JSON.stringify(engProfileV2) + '\n';
  writeFileSync(db + '/' + PROFILE_FILE, definition, { mode: 0o644 });
  const manifest = [[PLATFORM_ACCESS_MARKER, PLATFORM_ACCESS_V12 + '\n'], [PROFILE_FILE, definition]]
    .map(([name, contents]) => 'f ./server/dist/db/' + name + ' ' + sha256(contents) + '\n').join('');
  const artifactSha256 = sha256('isolated migration fixture');
  writeFileSync(release + '/.servora-release-content.sha256', manifest, { mode: 0o600 });
  writeFileSync(release + '/.servora-release-artifact.sha256', artifactSha256 + '\n', { mode: 0o600 });
  const { profileName, profileVersion, activeAclDigest } = engProfileV2;
  const now = new Date().toISOString();
  writeHostRecord({ profileName, profileVersion, activeAclDigest, releaseSha, artifactSha256,
    databaseIdentity: identity, ledgerHead: history.at(-1), ledgerDigest: sha256(JSON.stringify(history)),
    hostProfileDigest: sha256('eng_pending:eng_owner:eng_migrator:eng_runtime:eng_guard'),
    status: 'pending', invocationId, createdAt: now, updatedAt: now });
}

async function ledger(client) {
  return (await client.query('SELECT version FROM public.schema_migrations ORDER BY version')).rows.map(r => r.version);
}

await cluster.connect();
try {
  await cluster.query('CREATE ROLE eng_owner NOLOGIN NOINHERIT');
  await cluster.query("CREATE ROLE eng_migrator LOGIN NOINHERIT PASSWORD 'migration_fixture_only'");
  await cluster.query('GRANT eng_owner TO eng_migrator WITH SET TRUE, INHERIT FALSE, ADMIN FALSE');
  for (const database of ['eng_preparation', 'eng_pending']) {
    await cluster.query('CREATE DATABASE ' + database + ' OWNER eng_owner');
    const client = new Client({ ...admin, database });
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
        await preparePending(client, identity);
        migrate(identity, {}, 'MIGRATION_IDENTITY_CONFIGURATION_INCOMPLETE');
        migrate(identity, { MIGRATION_EXPECTED_INVOCATION_ID: randomUUID() }, 'MIGRATION_IDENTITY_CONFIGURATION_INCOMPLETE');
        migrate('0:0', invocation, 'MIGRATION_IDENTITY_CONFIGURATION_INCOMPLETE');
        migrate(identity, { ...invocation, SERVORA_RELEASE_SHA: 'b'.repeat(40) }, 'ENG_RELEASE_INVALID');
        assert.deepEqual(await ledger(client), versions.slice(0, 87));
        migrate(identity, invocation);
      }
      assert.deepEqual(await ledger(client), versions);
      console.log(database, 'verified through', versions.at(-1));
    } finally { await client.end(); }
    await cluster.query('DROP DATABASE ' + database);
  }
  await cluster.query('DROP ROLE eng_migrator, eng_owner');
} finally { await cluster.end(); }
