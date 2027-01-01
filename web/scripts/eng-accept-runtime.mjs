// Disposable PG17 only. Substitute the root-owned installation files at the
// test boundary. The compiled entry point must itself verify the live DB.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mock } from 'node:test';
import { createRequire } from 'node:module';
import { engProfileV3 } from '../../server/dist/db/eng-acl-digest.js';
import { hostProfileDigest, resolveRelease, sha256 } from '../../server/dist/db/eng-gates.js';
import { PLATFORM_ACCESS_V13, platformDatabaseIdentity } from '../../server/dist/db/platform-access.js';
import { loadMigrationCatalog } from '../../server/dist/db/migration-catalog.js';

const env = process.env;
assert.equal(env.NODE_ENV, 'test');
assert.equal(env.HOST, '127.0.0.1');
assert.equal(env.DATABASE_URL, env.TEST_DATABASE_URL);
const url = new URL(env.DATABASE_URL);
assert.equal(url.host, '127.0.0.1:55419');
assert.equal(url.username, 'eng_runtime');
assert.equal(url.pathname, '/servora_med_test_eng_accept856');
assert(!url.search && !url.hash && url.password);
Object.assign(env, {
  PLATFORM_DB_NAME: url.pathname.slice(1), DB_SCHEMA_OWNER_ROLE: 'eng_owner',
  DB_MIGRATION_ROLE: 'eng_migrator', DB_RUNTIME_ROLE: 'eng_runtime', DB_GUARD_ROLE: 'eng_guard',
});

const { Client } = createRequire(new URL('../../server/package.json', import.meta.url))('pg');
const client = new Client({ connectionString: url.href });
await client.connect();
let databaseIdentity;
try { databaseIdentity = await platformDatabaseIdentity(client); }
finally { await client.end(); }
const catalog = await loadMigrationCatalog(env.ENG_FIXTURE_CATALOG);
const versions = catalog.entries.map(entry => entry.version);
const releaseSha = 'a'.repeat(40);
const { fencedAclDigest, ...profile } = engProfileV3;
const now = new Date().toISOString();
const release = resolveRelease({
  marker: PLATFORM_ACCESS_V13 + '\n', definition: JSON.stringify(engProfileV3),
  installedSha: releaseSha, releaseSha,
  host: JSON.stringify({
    ...profile, releaseSha, artifactSha256: 'b'.repeat(64), databaseIdentity,
    ledgerHead: versions.at(-1), ledgerDigest: sha256(JSON.stringify(versions)),
    hostProfileDigest: hostProfileDigest(env), invocationId: randomUUID(),
    createdAt: now, updatedAt: now, status: 'active',
  }),
});
mock.module(new URL('../../server/dist/db/eng-host.js', import.meta.url), {
  namedExports: { installedRelease: () => release },
});
await import('../../server/dist/index.js');
