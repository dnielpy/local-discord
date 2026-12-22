import { CHANNEL_ICON } from '../../lib/channelKinds';
import { useEffect, useState } from 'react';
import { Avatar, GroupAvatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { startCall, startGroupCall } from '../../controllers/calls';
import { closePanel, openPins, openSearch } from '../../controllers/chat';
import { setNav } from '../../controllers/ui';
import { sinceText } from '../../lib/format';
import { useNarrow } from '../../lib/media';
import { save } from '../../lib/storage';
import { getState, setState, useApp } from '../../store/appStore';
import { canManageChannel, groupNameIn, STATUS_LABEL, statusIn, userIn } from '../../store/selectors';
import type { View } from '../../types';
import { mobileMoreMenu } from '../menus/menus';
import { openEditChannel } from '../modals/ChannelModals';
import { openGroupPicker } from '../modals/GroupPicker';
import { openRenameGroup } from '../modals/SimpleModals';
import { openProfile } from '../profile/Profile';

export function MobileMenuButton() {
  return (
    <button className="icon-btn mobile-only nav-btn" aria-label="Abrir menú" onClick={() => setNav(!getState().navOpen)}>
      <Icon name="menu" />
    </button>
  );
}

function CallTools({ group, userId }: { group?: number; userId?: number }) {
  const call = (video: boolean) => (group ? startGroupCall(group, video) : startCall(userId!, video));
  return (
    <>
      <button className="tool" data-tip="Iniciar llamada de voz" data-tip-pos="bottom" onClick={() => call(false)}>
        <Icon name="phone" />
      </button>
      <button className="tool" data-tip="Iniciar videollamada" data-tip-pos="bottom" onClick={() => call(true)}>
        <Icon name="video" />
      </button>
    </>
  );
}

function SearchBox() {
  const panel = useApp((s) => s.panel);
  const [value, setValue] = useState(panel?.kind === 'search' ? panel.q : '');
  useEffect(() => {
    if (!panel) setValue('');
  }, [panel]);
  return (
    <label className="header-search">
      <input
        id="header-search-input"
        placeholder="Buscar"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void openSearch(value);
          if (e.key === 'Escape') {
            setValue('');
            e.currentTarget.blur();
            closePanel();
          }
        }}
      />
      <Icon name="search" size={16} />
    </label>
  );
}

function CommonTools({ membersLabel }: { membersLabel: string }) {
  const narrow = useNarrow();
  const panelKind = useApp((s) => s.panel?.kind);
  const membersOn = useApp((s) => (narrow ? s.membersDrawer : s.showMembers));
  const toggleMembers = () => {
    const state = getState();
    if (narrow) setState({ membersDrawer: !state.membersDrawer });
    else {
      save('showMembers', !state.showMembers);
      setState({ showMembers: !state.showMembers });
    }
  };
  return (
    <>
      <button
        className={`tool hide-mobile ${panelKind === 'pins' ? 'active' : ''}`}
        data-tip="Mensajes fijados"
        data-tip-pos="bottom"
        onClick={() => (panelKind === 'pins' ? closePanel() : openPins())}
      >
        <Icon name="pin" />
      </button>
      <button
        className={`tool ${membersOn ? 'active' : ''}`}
        data-tip={`${membersOn ? 'Ocultar' : 'Mostrar'} ${membersLabel}`}
        data-tip-pos="bottom"
        onClick={toggleMembers}
      >
        <Icon name="people" />
      </button>
      <SearchBox />
      <button className="tool mobile-only" data-tip="Más" data-tip-pos="bottom" onClick={(e) => mobileMoreMenu(e.currentTarget)}>
        <Icon name="more" />
      </button>
    </>
  );
}

export function ChatHeader({ view }: { view: View }) {
  const state = useApp();
  if (view.kind === 'channel' || view.kind === 'voice') {
    const channel = state.channels.find((c) => c.id === view.id);
    const manage = canManageChannel(channel);
    return (
      <header className="chat-header" id="chat-header">
        <MobileMenuButton />
        <div
          className="title"
          style={manage ? { cursor: 'pointer' } : undefined}
          onClick={manage && channel ? () => openEditChannel(channel.id) : undefined}
        >
          <Icon name={channel ? CHANNEL_ICON[channel.kind] : 'hash'} />
          <h1>{channel?.name}</h1>
        </div>
        {view.kind === 'channel' && channel?.topic ? (
          <>
            <div className="divider hide-mobile" />
            <div className="topic hide-mobile" title={channel.topic}>
              {channel.topic}
            </div>
          </>
        ) : (
          <div className="topic" />
        )}
        {view.kind === 'channel' && (
          <div className="tools">
            <CommonTools membersLabel="lista de miembros" />
          </div>
        )}
      </header>
    );
  }
  if (view.kind === 'dm') {
    const user = userIn(state, view.userId);
    const status = statusIn(state, user.id);
    return (
      <header className="chat-header" id="chat-header">
        <MobileMenuButton />
        <div className="title" style={{ cursor: 'pointer' }} onClick={(e) => openProfile(user.id, e.currentTarget)}>
          <Avatar user={user} size={24} status ring="var(--bg-primary)" />
          <h1>{user.displayName}</h1>
        </div>
        <div className="topic hide-mobile" style={{ fontSize: 12 }}>
          {status === 'offline' && user.lastSeen ? `Visto ${sinceText(user.lastSeen)}` : STATUS_LABEL[status]}
        </div>
        <div className="tools">
          {user.id !== state.me!.id && <CallTools userId={user.id} />}
          <CommonTools membersLabel="perfil de usuario" />
        </div>
      </header>
    );
  }
  if (view.kind !== 'group') return null;
  const group = state.groups[view.id];
  return (
    <header className="chat-header" id="chat-header">
      <MobileMenuButton />
      <div
        className="title"
        style={{ cursor: 'pointer' }}
        data-tip="Cambiar el nombre del grupo"
        data-tip-pos="bottom"
        onClick={() => openRenameGroup(view.id)}
      >
        <GroupAvatar group={group} size={24} />
        <h1>{groupNameIn(state, group)}</h1>
      </div>
      <div className="topic hide-mobile" style={{ fontSize: 12 }}>
        {group ? `${group.members.length} miembros` : ''}
      </div>
      <div className="tools">
        <CallTools group={view.id} />
        <button className="tool hide-mobile" data-tip="Añadir amigos al grupo" data-tip-pos="bottom" onClick={() => openGroupPicker({ groupId: view.id })}>
          <Icon name="groupAdd" />
        </button>
        <CommonTools membersLabel="lista de miembros" />
      </div>
    </header>
  );
}
