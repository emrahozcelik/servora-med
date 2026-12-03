import { fileURLToPath } from 'node:url';
import { Client } from 'pg';

import { readDatabaseUrl } from '../config.js';
import { loadMigrationCatalog } from './migration-catalog.js';
import {
  assertLegacyPlatformRollback, assertPlatformDatabaseIdentity, assertPlatformRuntimeIdentity, configurePlatformAccess, inspectPlatformAccess, platformDatabaseIdentity, platformIdentifier, provisionPlatformRoles,
  platformContractHead, readPlatformRoles, verifyPlatformAccess,
} from './platform-access.js';

async function main() {
  const action = process.argv[2];
  if (process.argv.length !== 3 || !['provision', 'bootstrap', 'inspect-cluster', 'inspect', 'configure', 'verify', 'verify-legacy-rollback', 'connection-id'].includes(action ?? '')) {
    throw new Error('PLATFORM_ACCESS_ACTION_INVALID');
  }
  if (action === 'verify-legacy-rollback') {
    const client = new Client({ connectionString: readDatabaseUrl(process.env.DATABASE_URL), connectionTimeoutMillis: 5_000 });
    client.on('error', () => undefined);
    try {
      await client.connect();
      await assertLegacyPlatformRollback(client, new URL(readDatabaseUrl(process.env.DATABASE_URL)).pathname.slice(1),
        process.env.PLATFORM_LEGACY_RUNTIME_ROLE ?? '');
      console.log('PLATFORM_DB_ACCESS=LEGACY_ROLLBACK_PASS');
    } finally { await client.end(); }
    return;
  }
  const roles = readPlatformRoles(process.env);
  const database = process.env.PLATFORM_DB_NAME ?? '';
  platformIdentifier(database);
  const mutatesRoles = action === 'provision' || action === 'bootstrap';
  const expectedIdentity = process.env.PLATFORM_EXPECTED_DB_IDENTITY ?? '';
  if ((mutatesRoles || action === 'configure') && process.env.PLATFORM_APPROVED_ROLE_SCOPE !==
      [database, roles.owner, roles.migrator, roles.runtime].join(':')) {
    throw new Error('PLATFORM_ACCESS_ROLE_SCOPE_MISMATCH');
  }
  const runtimeConnection = action === 'verify' || action === 'connection-id';
  const adminUrl = new URL(readDatabaseUrl(runtimeConnection ? process.env.DATABASE_URL : process.env.PLATFORM_DB_ADMIN_URL));
  if (runtimeConnection && decodeURIComponent(adminUrl.pathname) !== `/${database}`) {
    throw new Error('PLATFORM_ACCESS_TARGET_MISMATCH');
  }
  if (!runtimeConnection && (!adminUrl.hostname || !adminUrl.username
    || [...adminUrl.searchParams.keys()].some((key) => !['sslmode','sslrootcert','sslcert','sslkey'].includes(key)))) {
    throw new Error('PLATFORM_ACCESS_TARGET_MISMATCH');
  }
  if (!runtimeConnection) adminUrl.pathname = action === 'configure' || action === 'inspect' ? `/${database}` : '/postgres';
  const client = new Client({ connectionString: adminUrl.toString(), connectionTimeoutMillis: 5_000 });
  // SQL promises already reject on disconnect. Keep the accompanying
  // connection event from escaping the CLI's redacted error handler.
  client.on('error', () => undefined);
  try {
    await client.connect();
    if (mutatesRoles) {
      await assertPlatformDatabaseIdentity(client, expectedIdentity);
      if (action === 'bootstrap' && (await client.query('SELECT 1 FROM pg_database WHERE datname=$1', [database])).rowCount) {
        throw new Error('PLATFORM_ACCESS_TARGET_MISMATCH');
      }
      await client.query('BEGIN');
      try {
        await provisionPlatformRoles(client, roles, {
          migrator: process.env.PLATFORM_MIGRATOR_PASSWORD, runtime: process.env.PLATFORM_RUNTIME_PASSWORD,
        });
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      }
      if (action === 'bootstrap') {
        const name = platformIdentifier(database);
        // Keep an unconfigured target fenced even if the process stops before
        // granting database access to the migrator.
        await client.query(`CREATE DATABASE ${name} OWNER ${platformIdentifier(roles.owner)} ALLOW_CONNECTIONS false`);
        await client.query(`REVOKE ALL ON DATABASE ${name} FROM PUBLIC`);
        await client.query(`GRANT CONNECT ON DATABASE ${name} TO ${platformIdentifier(roles.migrator)}`);
        await client.query(`ALTER DATABASE ${name} ALLOW_CONNECTIONS true`);
      }
    } else if (action === 'inspect-cluster') {
      console.log(await platformDatabaseIdentity(client));
      return;
    } else if (action === 'inspect') {
      console.log(JSON.stringify(await inspectPlatformAccess(client, database, roles)));
      return;
    } else if (action === 'configure') {
      const catalog = await loadMigrationCatalog(fileURLToPath(new URL('./migrations/', import.meta.url)));
      const expectedHead = process.env.PLATFORM_EXPECTED_CONTRACT
        ? platformContractHead(process.env.PLATFORM_EXPECTED_CONTRACT) : catalog.head?.version;
      const headIndex = catalog.entries.findIndex(({ version }) => version === expectedHead);
      if (headIndex < 0) throw new Error('PLATFORM_ACCESS_CATALOG_UNSUPPORTED');
      await configurePlatformAccess(client, {
        database, previousOwner: process.env.PLATFORM_PREVIOUS_OWNER ?? '',
        roles, expectedIdentity, expectedVersions: catalog.entries.slice(0, headIndex + 1).map(({ version }) => version),
      });
    } else {
      await assertPlatformRuntimeIdentity(client, roles.runtime);
      await verifyPlatformAccess(client, database, roles);
      if (action === 'connection-id') {
        console.log(await platformDatabaseIdentity(client));
        return;
      }
    }
    console.log(`PLATFORM_DB_ACCESS=${action.toUpperCase()}_PASS`);
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  // A PostgreSQL statement/error can contain credential material.
  const code = (error as { code?: unknown })?.code;
  const message = (error as { message?: unknown })?.message;
  console.error(typeof message === 'string' && /^PLATFORM_ACCESS_[A-Z_]+$/.test(message)
    ? message : `PLATFORM_ACCESS_FAILED${typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? ` (${code})` : ''}`);
  process.exitCode = 1;
});
