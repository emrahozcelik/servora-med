import type { CurrentUser } from './api';

// Remount protected read surfaces before painting another viewer's results.
export function viewerKey(user: CurrentUser) {
  return JSON.stringify([user.organizationId, user.id, user.role, user.isActive,
    user.mustChangePassword, user.version, user.capabilities]);
}
