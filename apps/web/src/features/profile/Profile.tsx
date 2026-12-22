import { useState, type KeyboardEvent } from 'react';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Markdown } from '../../components/Markdown';
import { startCall } from '../../controllers/calls';
import { sendDirectMessage } from '../../controllers/chat';
import { closeLayer, navigate, openPopout } from '../../controllers/ui';
import { sinceText } from '../../lib/format';
import { isTouch } from '../../lib/media';
import { setState, useApp } from '../../store/appStore';
import { roomLabelIn, statusIn, userIn, voiceRoomOf } from '../../store/selectors';
import type { User } from '../../types';

interface ProfileCardProps {
  user: User;
  panel?: boolean;
  popout?: boolean;
}

export function ProfileCard({ user, panel, popout }: ProfileCardProps) {
  const status = useApp((s) => statusIn(s, user.id));
  const room = useApp((s) => voiceRoomOf(s, user.id));
  const roomName = useApp((s) => roomLabelIn(s, room));
  const isMe = useApp((s) => s.me?.id === user.id);
  const [draft, setDraft] = useState('');
  const since = new Date(user.createdAt).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
  const sendDm = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || !draft.trim()) return;
    const content = draft.trim();
    closeLayer();
    navigate({ kind: 'dm', userId: user.id });
    void sendDirectMessage(user.id, content);
  };
  const call = (video: boolean) => {
    closeLayer();
    void startCall(user.id, video);
  };
  return (
    <div
      className="profile"
      style={panel ? { width: 'auto', background: 'var(--bg-secondary-alt)', minHeight: '100%', position: 'relative' } : { position: 'relative' }}
    >
      <div className="banner" style={{ background: user.bannerColor || user.avatarColor }} />
      <div className="avatar-wrap" style={panel ? { background: 'var(--bg-secondary-alt)' } : undefined}>
        <Avatar user={user} size={80} status ring={panel ? 'var(--bg-secondary-alt)' : 'var(--bg-floating)'} />
      </div>
      <div className="body">
        <div className="dname">{user.displayName}</div>
        <div className="uname">{user.username}</div>
        {user.customStatus && <div className="cstatus">{user.customStatus}</div>}
        <div className="sep" />
        {user.about && (
          <>
            <h4>Sobre mí</h4>
            <Markdown className="text" text={user.about} block />
          </>
        )}
        {room && status !== 'offline' && (
          <>
            <h4>Ahora mismo</h4>
            <div className="text">
              <Icon name="speaker" size={14} style={{ verticalAlign: '-2px' }} />{' '}
              {room.startsWith('v:') ? `En voz: ${roomName}` : 'En una llamada'}
            </div>
          </>
        )}
        <h4>Miembro desde</h4>
        <div className="text">{since}</div>
        {status === 'offline' && user.lastSeen && (
          <>
            <h4>Última conexión</h4>
            <div className="text">{sinceText(user.lastSeen)}</div>
          </>
        )}
        {popout &&
          (isMe ? (
            <div className="actions">
              <button
                className="btn"
                onClick={() => {
                  closeLayer();
                  setState({ settingsTab: 'profile' });
                }}
              >
                <Icon name="pencil" size={16} /> Editar perfil
              </button>
            </div>
          ) : (
            <>
              <input
                className="dm-input"
                id="profile-dm"
                placeholder={`Enviar mensaje a @${user.displayName}`}
                autoFocus={!isTouch()}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={sendDm}
              />
              <div className="actions" style={{ marginTop: 8 }}>
                <button
                  className="btn secondary small"
                  onClick={() => {
                    closeLayer();
                    navigate({ kind: 'dm', userId: user.id });
                  }}
                >
                  <Icon name="chat" size={16} /> Mensaje
                </button>
                <button className="btn secondary small icon-only" data-tip="Llamar" onClick={() => call(false)}>
                  <Icon name="phone" size={16} />
                </button>
                <button className="btn secondary small icon-only" data-tip="Videollamada" onClick={() => call(true)}>
                  <Icon name="video" size={16} />
                </button>
              </div>
            </>
          ))}
      </div>
    </div>
  );
}

function LiveProfile({ userId }: { userId: number }) {
  const user = useApp((s) => userIn(s, userId));
  return <ProfileCard user={user} popout />;
}

export function openProfile(userId: number, anchor: Element) {
  const inMembers = !!anchor.closest('.members');
  openPopout(<LiveProfile userId={userId} />, anchor, inMembers ? 'left' : 'right', 'profile-pop');
}
