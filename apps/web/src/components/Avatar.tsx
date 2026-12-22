import { initials } from '../lib/format';
import { useSpeaking, useStatus } from '../store/selectors';
import type { Group, User } from '../types';
import { Icon } from './Icon';

interface AvatarProps {
  user: User;
  size?: number;
  status?: boolean;
  speak?: boolean;
  ring?: string;
  className?: string;
}

function StatusDot({ userId }: { userId: number }) {
  const status = useStatus(userId);
  return <span className={`status ${status}`} />;
}

export function Avatar({ user, size = 40, status, speak, ring, className = '' }: AvatarProps) {
  const speaking = useSpeaking(user.id) && !!speak;
  const style = {
    width: size,
    height: size,
    fontSize: Math.max(8, Math.round(size * 0.38)),
    ...(ring ? { ['--ring' as string]: ring } : {}),
  };
  return (
    <div className={`avatar ${className} ${speaking ? 'speaking' : ''}`} style={style}>
      <div className="img" style={{ background: user.avatar ? 'transparent' : user.avatarColor }}>
        {user.avatar ? <img src={user.avatar} alt="" loading="lazy" /> : initials(user.displayName)}
      </div>
      {status && <StatusDot userId={user.id} />}
    </div>
  );
}

export function GroupAvatar({ group, size = 32, className = '' }: { group?: Group | null; size?: number; className?: string }) {
  return (
    <div className={`avatar group-avatar ${className}`} style={{ width: size, height: size }}>
      <div className="img" style={{ background: group?.color || '#5865F2' }}>
        <Icon name="group" size={Math.round(size * 0.58)} />
      </div>
    </div>
  );
}
