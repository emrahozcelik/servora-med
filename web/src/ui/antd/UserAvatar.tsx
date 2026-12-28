import { Avatar } from 'antd';
import type { ReactNode } from 'react';

export type UserAvatarProps = {
  name: string;
  userId?: string;
  size?: 'default' | 'large' | 'small';
  src?: string;
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.charAt(0) ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? '') : '';
  return `${first}${last}`.toUpperCase();
}

const sizeMap: Record<string, number> = {
  default: 40,
  large: 56,
  small: 32,
};

const tones = ['--accent-soft', '--canvas', '--rule', '--success-soft'];

function avatarTone(id: string): string {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return tones[hash % tones.length];
}

export function UserAvatar({
  name,
  userId,
  size = 'default',
  src,
}: UserAvatarProps): ReactNode {
  return (
    <Avatar
      className="servora-user-avatar"
      src={src}
      alt={name}
      style={{
        backgroundColor: userId ? `var(${avatarTone(userId)})` : 'var(--accent-soft)',
        color: userId ? 'var(--ink)' : 'var(--accent)',
      }}
      size={sizeMap[size]}
      gap={4}
    >
      {initials(name)}
    </Avatar>
  );
}
