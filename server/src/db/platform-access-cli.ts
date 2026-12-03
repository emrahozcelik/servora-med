import { fileURLToPath } from 'node:url';
import { Client } from 'pg';

import { readDatabaseUrl } from '../config.js';
import { loadMigrationCatalog } from './migration-catalog.js';
import {
  assertPlatformRuntimeIdentity, configurePlatformAccess, inspectPlatformAccess, platformDatabaseIdentity, platformIdentifier, provisionPlatformRoles,
  readPlatformRoles, verifyPlatformAccess,
} from './platform-access.js';

async function main() {
  const action = process.argv[2];
  if (process.argv.length !== 3 || !['provision', 'bootstrap', 'inspect', 'configure', 'verify', 'connection-id'].includes(action ?? '')) {
    throw new Error('PLATFORM_ACCESS_ACTION_INVALID');
  }
  const roles = readPlatformRoles(process.env);
  const database = process.env.PLATFORM_DB_NAME ?? '';
  if (action !== 'provision') platformIdentifier(database);
  const runtimeConnection = action === 'verify' || action === 'connection-id';
  const adminUrl = new URL(readDatabaseUrl(runtimeConnection ? process.env.DATABASE_URL : process.env.PLATFORM_DB_ADMIN_URL));
  if (runtimeConnection && decodeURIComponent(adminUrl.pathname) !== `/${database}`) {
    throw new Error('PLATFORM_ACCESS_TARGET_MISMATCH');
  }
  if (!runtimeConnection) adminUrl.pathname = action === 'configure' || action === 'inspect' ? `/${database}` : '/postgres';
  const client = new Client({ connectionString: adminUrl.toString(), connectionTimeoutMillis: 5_000 });
  // SQL promises already reject on disconnect. Keep the accompanying
  // connection event from escaping the CLI's redacted error handler.
  client.on('error', () => undefined);
  try {
    await client.connect();
    if (action === 'bootstrap' || action === 'provision') {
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
    } else if (action === 'inspect') {
      console.log(JSON.stringify(await inspectPlatformAccess(client, database, roles)));
      return;
    } else if (action === 'configure') {
      const catalog = await loadMigrationCatalog(fileURLToPath(new URL('./migrations/', import.meta.url)));
      await configurePlatformAccess(client, {
        database, previousOwner: process.env.PLATFORM_PREVIOUS_OWNER ?? '',
        roles, expectedVersions: catalog.entries.map(({ version }) => version),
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
