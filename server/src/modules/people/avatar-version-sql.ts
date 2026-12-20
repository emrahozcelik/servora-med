/** Project only the version for a user already visible to the caller. */
export function avatarVersionSql(alias: 'assignee' | 'u'): string {
  return `(SELECT a.sha256 FROM user_avatars a
    WHERE a.organization_id = ${alias}.organization_id AND a.user_id = ${alias}.id)`;
}
