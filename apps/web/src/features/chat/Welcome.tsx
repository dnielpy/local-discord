import { Avatar, GroupAvatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { startCall, startGroupCall } from '../../controllers/calls';
import { useApp } from '../../store/appStore';
import { canManageChannel, groupNameIn, userIn } from '../../store/selectors';
import type { View } from '../../types';
import { openEditChannel } from '../modals/ChannelModals';
import { openGroupPicker } from '../modals/GroupPicker';

export function Welcome({ view }: { view: View }) {
  const state = useApp();
  if (view.kind === 'channel') {
    const channel = state.channels.find((c) => c.id === view.id);
    return (
      <div className="welcome">
        <div className="big-icon">
          <Icon name="hash" size={42} />
        </div>
        <h2>¡Te damos la bienvenida a #{channel?.name}!</h2>
        <p>Este es el comienzo del canal #{channel?.name}.</p>
        {channel && canManageChannel(channel) && (
          <div className="actions">
            <button className="btn secondary small" onClick={() => openEditChannel(channel.id)}>
              <Icon name="pencil" size={16} /> Editar canal
            </button>
          </div>
        )}
      </div>
    );
  }
  if (view.kind === 'group') {
    const group = state.groups[view.id];
    const name = groupNameIn(state, group);
    return (
      <div className="welcome">
        <GroupAvatar group={group} size={80} />
        <h2>{name}</h2>
        <p>
          Te damos la bienvenida al principio del grupo <b>{name}</b>.
        </p>
        <div className="actions">
          <button className="btn secondary small" onClick={() => openGroupPicker({ groupId: view.id })}>
            <Icon name="groupAdd" size={16} /> Añadir amigos
          </button>
          <button className="btn secondary small" onClick={() => startGroupCall(view.id)}>
            <Icon name="phone" size={16} /> Llamar
          </button>
          <button className="btn secondary small" onClick={() => startGroupCall(view.id, true)}>
            <Icon name="video" size={16} /> Videollamada
          </button>
        </div>
      </div>
    );
  }
  if (view.kind !== 'dm') return null;
  const user = userIn(state, view.userId);
  const isMe = user.id === state.me!.id;
  return (
    <div className="welcome">
      <Avatar user={user} size={80} />
      <h2>{user.displayName}</h2>
      <div className="uname">{user.username}</div>
      <p>
        {isMe ? (
          'Este es tu espacio personal. Úsalo para guardar notas, enlaces o fotos.'
        ) : (
          <>
            Este es el principio de tu historial de mensajes directos con <b>{user.displayName}</b>.
          </>
        )}
      </p>
      {!isMe && (
        <div className="actions">
          <button className="btn secondary small" onClick={() => startCall(user.id)}>
            <Icon name="phone" size={16} /> Llamar
          </button>
          <button className="btn secondary small" onClick={() => startCall(user.id, true)}>
            <Icon name="video" size={16} /> Videollamada
          </button>
        </div>
      )}
    </div>
  );
}
