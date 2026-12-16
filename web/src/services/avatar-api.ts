import { object, request, string } from './api';

/**
 * Returns the authenticated avatar URL with cache-busting version query,
 * or `undefined` when the user has no photo so `UserAvatar` falls back to initials.
 */
export function userAvatarSrc(
  userId: string,
  avatarVersion: string | null | undefined,
): string | undefined {
  if (!avatarVersion) return undefined;
  return `/api/users/${encodeURIComponent(userId)}/avatar?v=${encodeURIComponent(avatarVersion)}`;
}

/**
 * Uploads the prepared 256x256 WebP or JPEG avatar for self or an active user managed by ADMIN.
 */
export async function uploadUserAvatar(
  userId: string,
  blob: Blob,
): Promise<{ avatarVersion: string }> {
  const body = object(
    await request(`/api/users/${encodeURIComponent(userId)}/avatar`, {
      method: 'PUT',
      headers: { 'content-type': blob.type },
      body: blob,
    }),
  );
  return { avatarVersion: string(body.avatarVersion, 'avatarVersion') };
}

/**
 * Removes a user's avatar (self or organization ADMIN).
 */
export async function removeUserAvatar(userId: string): Promise<void> {
  await request(`/api/users/${encodeURIComponent(userId)}/avatar`, {
    method: 'DELETE',
  });
}
