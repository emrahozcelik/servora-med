import type { AuthUserRecord, SessionRecord } from './types.js';
import type { Pool, PoolClient } from 'pg';

export type SessionWithUser = {
  session: SessionRecord;
  user: AuthUserRecord;
};

export type SessionAction = 'count' | 'revokeOthers';

export interface AuthRepository {
  manageSessions?(userId: string, currentId: string, action: SessionAction): Promise<number | null>;
  findUserByEmail(normalizedEmail: string): Promise<AuthUserRecord | null>;
  findUserById(id: string): Promise<AuthUserRecord | null>;
  createSessionIfCredentialCurrent(
    input: Omit<SessionRecord, 'id' | 'revokedAt'> & { expectedPasswordHash: string },
  ): Promise<SessionRecord | null>;
  findSessionWithUser(tokenHash: string): Promise<SessionWithUser | null>;
  revokeSession(tokenHash: string, revokedAt: Date): Promise<void>;
  updatePasswordAndRevokeSessions(
    userId: string,
    expectedPasswordHash: string,
    passwordHash: string,
    revokedAt: Date,
  ): Promise<boolean>;
  /**
   * Transparent KDF-maintenance CAS: replaces the stored credential ONLY when
   * the row is active and its hash still exactly equals the verified old hash.
   * Never revokes sessions, never validates policy, never touches
   * must_change_password, version, or updated_at, and never emits activity
   * events — the replacement represents the SAME credential secret.
   */
  upgradePasswordHashIfCurrent(
    userId: string,
    expectedPasswordHash: string,
    replacementPasswordHash: string,
  ): Promise<'updated' | 'conflict'>;
  /**
   * PEOPLE-001 slice C: the sha256 of the user's profile photo, or null when
   * the user has none. Optional so auth-only doubles need not carry avatar
   * storage; an absent implementation means "no photo". The Postgres
   * implementation is one primary-key lookup and is used only by
   * `GET /api/auth/me` — never by the per-request session authentication path.
   */
  findUserAvatarVersion?(organizationId: string, userId: string): Promise<string | null>;
}

type UserRow = {
  id: string;
  organization_id: string;
  name: string;
  email: string;
  password_hash: string;
  role: AuthUserRecord['role'];
  must_change_password: boolean;
  is_active: boolean;
  version: number;
};

type SessionRow = {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: Date;
  revoked_at: Date | null;
};

function mapUser(row: UserRow): AuthUserRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    name: row.name,
    email: row.email,
    passwordHash: row.password_hash,
    role: row.role,
    mustChangePassword: row.must_change_password,
    isActive: row.is_active,
    version: row.version,
  };
}

function mapSession(row: SessionRow): SessionRecord {
  return {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
  };
}

const USER_COLUMNS = `
  id, organization_id, name, email, password_hash, role,
  must_change_password, is_active
  , version
`;

export class PostgresAuthRepository implements AuthRepository {
  constructor(private readonly pool: Pool) {}

  async findUserByEmail(normalizedEmail: string) {
    const result = await this.pool.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM users WHERE lower(email) = $1 LIMIT 1`,
      [normalizedEmail],
    );
    return result.rows[0] ? mapUser(result.rows[0]) : null;
  }

  async findUserById(id: string) {
    const result = await this.pool.query<UserRow>(
      `SELECT ${USER_COLUMNS} FROM users WHERE id = $1 LIMIT 1`,
      [id],
    );
    return result.rows[0] ? mapUser(result.rows[0]) : null;
  }

  async findUserAvatarVersion(organizationId: string, userId: string) {
    // One primary-key lookup on `user_avatars`, scoped to the organization.
    // Used only by the `/api/auth/me` payload; the session path stays as-is.
    const result = await this.pool.query<{ sha256: string }>(
      `SELECT sha256 FROM user_avatars WHERE organization_id = $1 AND user_id = $2`,
      [organizationId, userId],
    );
    return result.rows[0]?.sha256 ?? null;
  }

  async createSessionIfCredentialCurrent(
    input: Omit<SessionRecord, 'id' | 'revokedAt'> & { expectedPasswordHash: string },
  ) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const userResult = await client.query<UserRow>(
        `SELECT ${USER_COLUMNS} FROM users WHERE id = $1 FOR UPDATE`,
        [input.userId],
      );
      const user = userResult.rows[0];
      if (!user || !user.is_active || user.password_hash !== input.expectedPasswordHash) {
        await client.query('ROLLBACK');
        return null;
      }
      const result = await client.query<SessionRow>(
        `INSERT INTO sessions (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)
         RETURNING id, user_id, token_hash, expires_at, revoked_at`,
        [input.userId, input.tokenHash, input.expiresAt],
      );
      await client.query('COMMIT');
      return mapSession(result.rows[0]!);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async findSessionWithUser(tokenHash: string) {
    const result = await this.pool.query<SessionRow & UserRow>(
      `SELECT
         s.id, s.user_id, s.token_hash, s.expires_at, s.revoked_at,
         u.id AS user_record_id, u.organization_id, u.name, u.email,
         u.password_hash, u.role, u.must_change_password, u.is_active, u.version
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1
       LIMIT 1`,
      [tokenHash],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      session: mapSession(row),
      user: mapUser({ ...row, id: (row as typeof row & { user_record_id: string }).user_record_id }),
    };
  }

  async manageSessions(userId: string, currentId: string, action: SessionAction) {
    const count = `SELECT count(*)::int AS total FROM sessions
      WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > statement_timestamp()
      HAVING bool_or(id = $2)`;
    if (action === 'count') {
      const result = await this.pool.query<{ total: number }>(count, [userId, currentId]);
      return result.rows[0]?.total ?? null;
    }

    // Same lock order as login and password changes. Recheck the caller after
    // waiting so a competing sign-out cannot revoke the winning session.
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
      const current = await client.query(
        `SELECT id FROM sessions WHERE user_id = $1 AND id = $2 AND revoked_at IS NULL
         AND expires_at > statement_timestamp() FOR UPDATE`, [userId, currentId],
      );
      if (!current.rowCount) {
        await client.query('ROLLBACK');
        return null;
      }
      await client.query(
        `UPDATE sessions SET revoked_at = statement_timestamp()
         WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL AND expires_at > statement_timestamp()`,
        [userId, currentId],
      );
      await client.query('COMMIT');
      return 1;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async revokeSession(tokenHash: string, revokedAt: Date) {
    await this.pool.query(
      `UPDATE sessions SET revoked_at = COALESCE(revoked_at, $2) WHERE token_hash = $1`,
      [tokenHash, revokedAt],
    );
  }

  async updatePasswordAndRevokeSessions(
    userId: string,
    expectedPasswordHash: string,
    passwordHash: string,
    revokedAt: Date,
  ) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await this.updatePassword(client, userId, expectedPasswordHash, passwordHash);
      if (updated) {
        await client.query(
          `UPDATE sessions SET revoked_at = COALESCE(revoked_at, $2) WHERE user_id = $1`,
          [userId, revokedAt],
        );
      }
      await client.query('COMMIT');
      return updated;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async updatePassword(
    client: PoolClient,
    userId: string,
    expectedPasswordHash: string,
    passwordHash: string,
  ) {
    const result = await client.query(
      `UPDATE users
       SET password_hash = $3, must_change_password = FALSE,
           version = version + 1, updated_at = NOW()
       WHERE id = $1 AND password_hash = $2`,
      [userId, expectedPasswordHash, passwordHash],
    );
    return result.rowCount === 1;
  }

  async upgradePasswordHashIfCurrent(
    userId: string,
    expectedPasswordHash: string,
    replacementPasswordHash: string,
  ): Promise<'updated' | 'conflict'> {
    // Single-statement atomic CAS. Deliberately touches ONLY password_hash:
    // transparent KDF maintenance must not bump users.version (consumed by
    // user-management optimistic concurrency), must not change updated_at or
    // must_change_password, and must not revoke sessions or emit activity.
    // The is_active guard skips pointless maintenance writes for rows that
    // were deactivated between verification and this update.
    const result = await this.pool.query(
      `UPDATE users
       SET password_hash = $3
       WHERE id = $1 AND password_hash = $2 AND is_active = TRUE`,
      [userId, expectedPasswordHash, replacementPasswordHash],
    );
    return result.rowCount === 1 ? 'updated' : 'conflict';
  }
}
