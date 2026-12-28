import { Pool } from 'pg';

import type { MigrationStore } from './migrate-runner.js';

type QueryResultLike = {
  rows: unknown[];
};

type MigrationConnection = {
  query(sql: string, values?: unknown[]): Promise<QueryResultLike>;
  release(destroy?: boolean): void;
  on?(event: 'error', listener: (error: Error) => void): unknown;
  off?(event: 'error', listener: (error: Error) => void): unknown;
};

type MigrationIdentity = { database: string; login: string; owner: string; target: string };

/** Stable key shared by migration runs and platform access transitions. */
export const MIGRATION_ADVISORY_LOCK_KEY = 872_014_011;

class PostgresMigrationSession implements MigrationStore {
  constructor(private readonly client: MigrationConnection) {}

  async initialize() {
    await this.client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(255) PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
  }

  async getAppliedVersions() {
    // Only version ASC reflects canonical catalog order.
    const result = await this.client.query('SELECT version FROM schema_migrations ORDER BY version ASC');
    return result.rows.map((row) => (row as { version: string }).version);
  }

  async applyMigration(version: string, sql: string) {
    await this.client.query('BEGIN');
    try {
      await this.client.query(sql);
      await this.client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [version]);
      await this.client.query('COMMIT');
    } catch (error) {
      await this.client.query('ROLLBACK').catch(() => undefined);
      throw error;
    }
  }
}

export class PostgresMigrationStore {
  constructor(
    private readonly pool: { connect(): Promise<MigrationConnection> },
    private readonly identity?: MigrationIdentity,
    private readonly afterLock?: () => void,
  ) {}

  async initialize() {
    return this.withConnection((client) => new PostgresMigrationSession(client).initialize());
  }

  async getAppliedVersions() {
    return this.withConnection((client) => new PostgresMigrationSession(client).getAppliedVersions());
  }

  async applyMigration(version: string, sql: string) {
    return this.withConnection((client) => new PostgresMigrationSession(client).applyMigration(version, sql));
  }

  async withMigrationLock<T>(fn: (store: MigrationStore, connection: Pick<MigrationConnection, 'query'>) => Promise<T>): Promise<T> {
    return this.withConnection(async (client) => {
      await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_ADVISORY_LOCK_KEY]);
      this.afterLock?.();
      return fn(new PostgresMigrationSession(client), client);
    });
  }

  private async withConnection<T>(work: (client: MigrationConnection) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let connectionError: Error | undefined;
    const onError = (error: Error) => { connectionError = error; };
    // pg removes the pool's idle error listener while the client is checked
    // out. Handle disconnects even when no SQL statement is in flight.
    client.on?.('error', onError);
    try {
      if (this.identity) await this.assumeOwner(client, this.identity);
      const result = await work(client);
      if (connectionError) throw connectionError;
      return result;
    } finally {
      // Closing the physical connection releases the lock and never returns an
      // elevated or potentially broken session to the pool.
      client.release(true);
      client.off?.('error', onError);
    }
  }

  private async assumeOwner(client: MigrationConnection, identity: MigrationIdentity) {
    const { rows } = await client.query(`
      SELECT current_database() AS database, session_user AS login, current_user AS effective,
             (SELECT system_identifier::text FROM pg_catalog.pg_control_system()) || ':' ||
               (SELECT oid::text FROM pg_database WHERE datname = current_database()) AS target,
             pg_has_role(session_user, $1, 'USAGE') AS inherits_owner,
             EXISTS (SELECT 1 FROM pg_roles r JOIN pg_auth_members m ON m.roleid = r.oid
                     WHERE r.rolname = $1 AND NOT r.rolcanlogin
                       AND r.oid = (SELECT datdba FROM pg_catalog.pg_database WHERE datname = current_database())
                       AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
                       AND m.member = (SELECT oid FROM pg_roles WHERE rolname = session_user)
                       AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option) AS owner_grant,
             EXISTS (SELECT 1 FROM pg_roles WHERE rolname = session_user AND rolcanlogin
                AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)) AS valid_login
    `, [identity.owner]);
    const row = rows[0] as { database: string; login: string; effective: string; target: string; inherits_owner: boolean; owner_grant: boolean; valid_login: boolean };
    if (row.database !== identity.database || row.target !== identity.target || row.login !== identity.login || row.effective !== identity.login
      || row.inherits_owner || !row.owner_grant || !row.valid_login) throw new Error('MIGRATION_IDENTITY_MISMATCH');
    // The identifier is validated when parsing the controlled migration configuration.
    if (!/^[a-z][a-z0-9_]{0,62}$/.test(identity.owner)) throw new Error('MIGRATION_IDENTITY_MISMATCH');
    await client.query(`SET ROLE "${identity.owner}"`);
    const effective = await client.query('SELECT current_user AS owner');
    if ((effective.rows[0] as { owner: string }).owner !== identity.owner) {
      throw new Error('MIGRATION_OWNER_ROLE_REQUIRED');
    }
  }
}

export type Database = {
  pool: Pool;
  migrations: PostgresMigrationStore;
};

export type CreateDatabaseOptions = {
  max?: number;
  connectionTimeoutMillis?: number;
  idleTimeoutMillis?: number;
  applicationName?: string;
};

export function createDatabase(
  databaseUrl: string,
  options: CreateDatabaseOptions = {},
): Database {
  const pool = new Pool({
    connectionString: databaseUrl,
    max: options.max ?? 20,
    connectionTimeoutMillis: options.connectionTimeoutMillis ?? 5_000,
    idleTimeoutMillis: options.idleTimeoutMillis ?? 30_000,
    application_name: options.applicationName ?? 'servora-med',
  });
  return {
    pool,
    migrations: new PostgresMigrationStore(pool),
  };
}

export async function closeDatabase(database: Database) {
  await database.pool.end();
}
