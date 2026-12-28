import type { PoolClient } from 'pg';
import { AppError } from '../../errors/index.js';
import { PostgresWebPushTransaction } from '../web-push/repository.js';
import { departureNameSql, scrubCreationIdentity } from './address-reservation.js';

// Caller holds the user lock in the departure or isolated restore transaction.
export async function retireStaffIdentity(
  client: PoolClient, organizationId: string, targetUserId: string, departedAt: Date,
  replay?: { alias: string; version: number },
) {
  await client.query(
    `UPDATE sessions SET revoked_at = COALESCE(revoked_at, $2) WHERE user_id = $1`,
    [targetUserId, departedAt],
  );
  await scrubCreationIdentity(client, organizationId, targetUserId);
  await new PostgresWebPushTransaction(client).unlinkDepartedStaff(organizationId, targetUserId, departedAt);
  await client.query(
    `UPDATE staff_profiles
        SET title = NULL, phone = NULL, region = NULL, manager_user_id = NULL,
            version = version + 1, updated_at = $3
      WHERE organization_id = $1 AND user_id = $2 AND (title IS NOT NULL OR phone IS NOT NULL OR region IS NOT NULL OR manager_user_id IS NOT NULL)`,
    [organizationId, targetUserId, departedAt],
  );
  // The reservation survives only as a per-identity digest in the departure event.
  const inactive = await client.query<{ version: number; email: string }>(
    `UPDATE users SET is_active = FALSE, version = COALESCE($5, version + 1), updated_at = $3,
            name = ${departureNameSql},
            email = COALESCE($4, 'retired-' || gen_random_uuid()::text || '@staff.invalid'),
            password_hash = '!offboarded', must_change_password = FALSE, last_login_at = NULL
      WHERE organization_id = $1 AND id = $2 AND role = 'STAFF' AND (is_active OR $4::text IS NOT NULL)
      RETURNING version, email`,
    [organizationId, targetUserId, departedAt, replay?.alias ?? null, replay?.version ?? null],
  );
  if ((inactive.rowCount ?? 0) !== 1) throw new AppError('VERSION_CONFLICT', 409, 'Staff başka bir işlem tarafından güncellendi.');

  const deletedAvatar = await client.query<{
    sha256: string; content_type: string; byte_size: number;
  }>(
    `DELETE FROM user_avatars
      WHERE organization_id = $1 AND user_id = $2
      RETURNING sha256, content_type, byte_size`,
    [organizationId, targetUserId],
  );
  const removedAvatar = deletedAvatar.rows[0];
  return { removedAvatar, retired: inactive.rows[0]! };
}
