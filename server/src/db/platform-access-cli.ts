import { fileURLToPath } from 'node:url';
import { Client, Pool } from 'pg';

import { installedRelease } from './eng-host.js';
import { verifyRebind } from './eng-gates.js';

import { readDatabaseUrl } from '../config.js';
import { loadMigrationCatalog } from './migration-catalog.js';
import {
  assertLegacyPlatformRollback, assertRebindIdle, assertPlatformDatabaseIdentity, assertPlatformRuntimeIdentity, configurePlatformAccess, inspectPlatformAccess, platformDatabaseIdentity, platformIdentifier,
  platformContractHead, readPlatformRoles, verifyPlatformAccess, verifyPlatformRoleContract, verifyV5bRoleContract,
} from './platform-access.js';

async function main() {
  const action = process.argv[2];
  if (process.env.PLATFORM_MIGRATOR_PASSWORD !== undefined || process.env.PLATFORM_RUNTIME_PASSWORD !== undefined) {
    throw new Error('PLATFORM_ACCESS_LOGIN_PASSWORD_NOT_ACCEPTED');
  }
  const heldGuard = process.env.SERVORA_REBIND_HELD_GUARD === '1';
  if (action === 'rebind-snapshot' && process.argv.length === 3) {
    const client = new Client({ connectionString: readDatabaseUrl(process.env.DATABASE_URL), connectionTimeoutMillis: 5_000 });
    client.on('error', () => undefined);
    try {
      await client.connect();
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await client.query('SET LOCAL search_path = pg_catalog');
      await assertPlatformRuntimeIdentity(client, readPlatformRoles(process.env).runtime);
      await assertRebindIdle(client, heldGuard);
      const databaseIdentity = await platformDatabaseIdentity(client);
      const { rows } = await client.query<{version: string}>('SELECT version FROM public.schema_migrations ORDER BY version');
      await client.query('COMMIT');
      console.log(JSON.stringify({ databaseIdentity, versions: rows.map(row => row.version) }));
    } finally { await client.end(); }
    return;
  }
  if (action === 'rebind-preflight' || action === 'verify-rebind') {
    const preflight = action === 'rebind-preflight';
    if (preflight ? process.argv.length !== 3
      : process.argv.length !== 5 || process.argv[3] !== '--invocation-id' || !process.argv[4]) {
      throw new Error('PLATFORM_ACCESS_ACTION_INVALID');
    }
    const purpose = preflight ? 'runtime' : 'migration';
    const release = installedRelease(purpose);
    const catalog = await loadMigrationCatalog(fileURLToPath(new URL('./migrations/', import.meta.url)));
    const pool = new Pool({ connectionString: readDatabaseUrl(process.env.DATABASE_URL),
      max: 1, connectionTimeoutMillis: 5_000 });
    try {
      const evidence = await verifyRebind(release, pool, process.env,
        catalog.entries.map(entry => entry.version), process.argv[4], heldGuard);
      if (JSON.stringify(installedRelease(purpose)) !== JSON.stringify(release)) {
        throw new Error('PLATFORM_ACCESS_REBIND_MISMATCH');
      }
      console.log(JSON.stringify(evidence));
    } finally { await pool.end(); }
    return;
  }
  if (process.argv.length !== 3 || !['verify-v5b-roles', 'provision', 'bootstrap', 'inspect-cluster', 'inspect', 'configure', 'verify', 'verify-legacy-rollback', 'connection-id'].includes(action ?? '')) {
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
  const v5b = action === 'verify-v5b-roles';
  const scope = [database, roles.owner, roles.migrator, roles.runtime];
  const guard = process.env.DB_GUARD_ROLE ?? '';
  if (v5b) {
    platformIdentifier(guard);
    scope.push(guard);
  }
  const checksMaintenanceRoles = v5b || action === 'provision' || action === 'bootstrap';
  const expectedIdentity = process.env.PLATFORM_EXPECTED_DB_IDENTITY ?? '';
  if ((checksMaintenanceRoles || action === 'configure') && process.env.PLATFORM_APPROVED_ROLE_SCOPE !==
      scope.join(':')) {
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
    if (checksMaintenanceRoles) {
      await assertPlatformDatabaseIdentity(client, expectedIdentity);
      if (v5b) await verifyV5bRoleContract(client, roles, guard);
      else await verifyPlatformRoleContract(client, roles);
      if (action === 'bootstrap' && (await client.query('SELECT 1 FROM pg_database WHERE datname=$1', [database])).rowCount) {
        throw new Error('PLATFORM_ACCESS_TARGET_MISMATCH');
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
