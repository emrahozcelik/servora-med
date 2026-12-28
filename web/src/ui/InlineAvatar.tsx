import { userAvatarSrc } from '../services/avatar-api';
import { UserAvatar } from './antd/UserAvatar';

type Props = { name: string; id?: string; avatarVersion?: string | null };

/** Decorative companion to the visible name. */
export function InlineAvatar({ name, id, avatarVersion }: Props) {
  return (
    <span aria-hidden="true" className="inline-avatar">
      <UserAvatar name={name} userId={id} size="small"
        src={id && userAvatarSrc(id, avatarVersion)} />
    </span>
  );
}
