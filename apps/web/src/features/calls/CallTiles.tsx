import { useRef, type CSSProperties, type MouseEvent } from 'react';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { toggleFocusTile } from '../../controllers/calls';
import { useTileLayout } from '../../hooks/useTileLayout';
import { useVoice } from '../../hooks/useVoice';
import { useApp } from '../../store/appStore';
import { useSpeaking, userIn } from '../../store/selectors';
import type { VoiceMember } from '../../types';
import { openProfile } from '../profile/Profile';
import { VideoSurface } from './VideoSurface';

const AUDIO_TILE_MAX_WIDTH = 320;

export function useHasVideo() {
  const voice = useVoice();
  const meId = useApp((s) => s.me!.id);
  return (member: VoiceMember | null | undefined) => {
    if (!member) return false;
    if (member.userId === meId) return voice.videoOn;
    return !!member.video;
  };
}

export function CallTile({ userId, member, extra = '' }: { userId: number; member: VoiceMember | null; extra?: string }) {
  const user = useApp((s) => userIn(s, userId));
  const isMe = useApp((s) => s.me!.id === userId);
  const focused = useApp((s) => s.focusTile === userId);
  const speaking = useSpeaking(userId);
  const hasVideo = useHasVideo()(member);
  const flag = member && (member.deafened ? <Icon name="headphonesOff" size={14} /> : member.muted ? <Icon name="micOff" size={14} /> : null);
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (hasVideo) toggleFocusTile(userId);
    else openProfile(userId, e.currentTarget);
  };
  return (
    <div
      className={`call-tile ${extra} ${hasVideo ? 'has-video' : ''} ${focused ? 'focused' : ''} ${speaking ? 'speaking' : ''}`}
      data-user={userId}
      onClick={onClick}
    >
      {hasVideo ? <VideoSurface userId={userId} /> : <Avatar user={user} size={80} />}
      <div className="label">
        {flag}
        {user.displayName}
        {isMe ? ' (tú)' : ''}
      </div>
    </div>
  );
}

export function CallTiles({ members, waitingFor }: { members: VoiceMember[]; waitingFor?: number | null }) {
  const hasVideo = useHasVideo();
  const focusTile = useApp((s) => s.focusTile);
  const focusOn = !!focusTile && members.some((m) => m.userId === focusTile && hasVideo(m));
  const anyVideo = members.some((m) => hasVideo(m));
  const container = useRef<HTMLDivElement>(null);
  const layout = useTileLayout(container, members.length + (waitingFor ? 1 : 0), focusOn, anyVideo ? Infinity : AUDIO_TILE_MAX_WIDTH);
  const sizes = layout
    ? ({
        '--tile-width': `${layout.width}px`,
        '--tile-height': `${layout.height}px`,
        '--strip-width': `${layout.stripWidth}px`,
        '--strip-height': `${layout.stripHeight}px`,
      } as CSSProperties)
    : undefined;
  return (
    <div ref={container} className={`call-tiles ${focusOn ? 'has-focus' : ''}`} style={sizes}>
      {members.map((m) => (
        <CallTile key={m.userId} userId={m.userId} member={m} />
      ))}
      {waitingFor ? <CallTile userId={waitingFor} member={null} extra="waiting" /> : null}
    </div>
  );
}
