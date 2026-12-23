import { Fragment, type MouseEvent, type ReactNode } from 'react';
import { Avatar, GroupAvatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { openVoiceChannel } from '../../controllers/calls';
import { navigate } from '../../controllers/ui';
import { useVoice } from '../../hooks/useVoice';
import { channelKey, otherInDm, voiceKey } from '../../lib/conversations';
import { save } from '../../lib/storage';
import { setState, useApp, type AppState } from '../../store/appStore';
import { canManageChannel, groupNameIn, isUnreadIn, userIn } from '../../store/selectors';
import { CHANNEL_ICON } from '../../lib/channelKinds';
import type { CallChannelKind, Channel, ChannelKind, VoiceMember } from '../../types';
import { groupMenu, serverMenu } from '../menus/menus';
import { openCreateChannel, openEditChannel } from '../modals/ChannelModals';
import { openGroupPicker } from '../modals/GroupPicker';
import { openQuickSwitcher } from '../modals/QuickSwitcher';
import { openProfile } from '../profile/Profile';
import { UserPanel } from './UserPanel';
import { VoicePanel } from './VoicePanel';

const stop = (run: (e: MouseEvent<HTMLElement>) => void) => (e: MouseEvent<HTMLElement>) => {
  e.stopPropagation();
  run(e);
};

function VoiceUser({ member }: { member: VoiceMember }) {
  const user = useApp((s) => userIn(s, member.userId));
  return (
    <div className="voice-user" data-user={user.id} onClick={stop((e) => openProfile(user.id, e.currentTarget))}>
      <Avatar user={user} size={24} speak />
      <span className="name">{user.displayName}</span>
      <span className="flags">
        {member.video && <Icon name="video" size={16} className="cam" />}
        {member.deafened ? <Icon name="headphonesOff" size={16} /> : member.muted ? <Icon name="micOff" size={16} /> : null}
      </span>
    </div>
  );
}

function Category({
  id,
  name,
  children,
  addTip = 'Crear canal',
  onAdd,
}: {
  id: string;
  name: string;
  children: (collapsed: boolean) => ReactNode;
  addTip?: string;
  onAdd?: () => void;
}) {
  const collapsed = useApp((s) => !!s.collapsed[id]);
  const toggle = () =>
    setState((s) => {
      const next = { ...s.collapsed, [id]: !s.collapsed[id] };
      save('collapsed', next);
      return { collapsed: next };
    });
  return (
    <>
      <div className={`category ${collapsed ? 'collapsed' : ''}`} onClick={toggle}>
        <Icon name="chevron" size={12} className="chev" />
        <span className="name">{name}</span>
        <button className="add" data-tip={addTip} onClick={stop(() => (onAdd ? onAdd() : openCreateChannel(id as ChannelKind)))}>
          <Icon name="plus" size={18} />
        </button>
      </div>
      {children(collapsed)}
    </>
  );
}

function Gear({ channel }: { channel: Channel }) {
  if (!canManageChannel(channel)) return null;
  return (
    <span className="actions">
      <button data-tip="Editar canal" onClick={stop(() => openEditChannel(channel.id))}>
        <Icon name="gear" size={16} />
      </button>
    </span>
  );
}

function CallCategory({ kind, name, empty }: { kind: CallChannelKind; name: string; empty: string }) {
  const state = useApp();
  const voice = useVoice();
  const view = state.view;
  const channels = state.channels.filter((c) => c.kind === kind);
  return (
    <Category id={kind} name={name}>
      {(collapsed) => {
        const rows = channels
          .map((c) => {
            const room = voiceKey(c.id);
            const members = state.voiceRooms[room] ?? [];
            const active = view.kind === 'voice' && view.id === c.id;
            const connected = voice.room === room;
            if (collapsed && !connected && !members.length) return null;
            return (
              <Fragment key={c.id}>
                <div
                  className={`channel ${active || connected ? 'active' : ''}`}
                  data-id={c.id}
                  data-ctx="channel"
                  onClick={() => openVoiceChannel(c.id)}
                >
                  <Icon name={CHANNEL_ICON[kind]} size={20} className="icon" />
                  <span className="label">{c.name}</span>
                  {members.length > 0 && <span className="count">{members.length}</span>}
                  <Gear channel={c} />
                </div>
                {members.length > 0 && (
                  <div className="voice-users">
                    {members.map((m) => (
                      <VoiceUser key={m.userId} member={m} />
                    ))}
                  </div>
                )}
              </Fragment>
            );
          })
          .filter(Boolean);
        return rows.length ? rows : collapsed ? null : <div className="empty-cat">{empty}</div>;
      }}
    </Category>
  );
}

function GroupsCategory() {
  const state = useApp();
  const view = state.view;
  const groups = Object.values(state.groups).sort((a, b) => groupNameIn(state, a).localeCompare(groupNameIn(state, b)));
  return (
    <Category id="groups" name="Grupos" addTip="Crear grupo" onAdd={() => openGroupPicker()}>
      {(collapsed) => {
        const rows = groups
          .map((group) => {
            const key = `g:${group.id}`;
            const active = view.kind === 'group' && view.id === group.id;
            const unread = (state.dmUnread[key] || 0) > 0;
            if (collapsed && !active && !unread) return null;
            return (
              <div
                key={group.id}
                className={`channel group-channel ${active ? 'active' : ''} ${unread && !active ? 'unread' : ''}`}
                data-id={group.id}
                data-ctx="group"
                onClick={() => navigate({ kind: 'group', id: group.id, inServer: true })}
              >
                <GroupAvatar group={group} size={20} />
                <span className="label">{groupNameIn(state, group)}</span>
                {unread && <span className="badge">{state.dmUnread[key]}</span>}
              </div>
            );
          })
          .filter(Boolean);
        return rows.length ? rows : collapsed ? null : <div className="empty-cat">Aún no estás en ningún grupo.</div>;
      }}
    </Category>
  );
}

function ChannelList() {
  const state = useApp();
  const view = state.view;
  const text = state.channels.filter((c) => c.kind === 'text');
  return (
    <>
      <div className="server-banner" />
      <GroupsCategory />
      <Category id="text" name="Canales de texto">
        {(collapsed) => {
          const rows = text
            .map((c) => {
              const key = channelKey(c.id);
              const active = view.kind === 'channel' && view.id === c.id;
              const unread = isUnreadIn(state, key);
              if (collapsed && !active && !unread) return null;
              const mentions = state.mentions[key] || 0;
              return (
                <div
                  key={c.id}
                  className={`channel ${active ? 'active' : ''} ${unread && !active ? 'unread' : ''}`}
                  data-id={c.id}
                  data-ctx="channel"
                  onClick={() => {
                    save('lastChannel', c.id);
                    navigate({ kind: 'channel', id: c.id });
                  }}
                >
                  <Icon name="hash" size={20} className="icon" />
                  <span className="label">{c.name}</span>
                  {mentions > 0 && <span className="badge">{mentions}</span>}
                  <Gear channel={c} />
                </div>
              );
            })
            .filter(Boolean);
          return rows.length ? rows : collapsed ? null : <div className="empty-cat">No hay canales de texto.</div>;
        }}
      </Category>
      <CallCategory kind="voice" name="Canales de voz" empty="No hay canales de voz." />
      <CallCategory kind="video" name="Canales de video" empty="No hay canales de video." />
    </>
  );
}

function DmRow({ state, conversationKey }: { state: AppState; conversationKey: string }) {
  const me = state.me!;
  const view = state.view;
  const unread = state.dmUnread[conversationKey] || 0;
  const inCall = (state.voiceRooms[conversationKey] ?? []).length > 0;
  if (conversationKey.startsWith('g:')) {
    const group = state.groups[Number(conversationKey.slice(2))];
    if (!group) return null;
    const active = view.kind === 'group' && view.id === group.id;
    return (
      <div
        className={`dm-item ${active ? 'active' : ''} ${unread ? 'unread' : ''}`}
        data-id={group.id}
        data-ctx="group"
        onClick={() => navigate({ kind: 'group', id: group.id })}
      >
        <GroupAvatar group={group} size={32} />
        <div className="meta">
          <div className="name">{groupNameIn(state, group)}</div>
          <div className="subtext">{inCall ? <span style={{ color: 'var(--green)' }}>Llamada en curso</span> : `${group.members.length} miembros`}</div>
        </div>
        {unread > 0 && <span className="pill-badge">{unread}</span>}
        <button className="dm-close" data-tip="Opciones" onClick={stop((e) => groupMenu(group.id, e.currentTarget, 'bottom'))}>
          <Icon name="more" size={16} />
        </button>
      </div>
    );
  }
  const user = userIn(state, otherInDm(conversationKey, me.id));
  const active = view.kind === 'dm' && view.userId === user.id;
  const sub = inCall ? <span style={{ color: 'var(--green)' }}>En llamada</span> : user.customStatus || '';
  return (
    <div
      className={`dm-item ${active ? 'active' : ''} ${unread ? 'unread' : ''}`}
      data-user={user.id}
      data-ctx="user"
      onClick={() => navigate({ kind: 'dm', userId: user.id })}
    >
      <Avatar user={user} size={32} status speak ring={active ? 'var(--channel-selected)' : 'var(--bg-secondary)'} />
      <div className="meta">
        <div className="name">
          {user.displayName}
          {user.id === me.id && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}> (tú)</span>}
        </div>
        {sub && <div className="subtext">{sub}</div>}
      </div>
      {unread > 0 && <span className="pill-badge">{unread}</span>}
    </div>
  );
}

function DmList() {
  const state = useApp();
  const kind = state.view.kind;
  return (
    <>
      <div className={`dm-item friends ${kind === 'home' ? 'active' : ''}`} onClick={() => navigate({ kind: 'home' })}>
        <span className="ficon">
          <Icon name="people" />
        </span>
        <div className="meta">
          <div className="name">Amigos</div>
        </div>
      </div>
      {state.canReadAllChats && (
        <div className={`dm-item friends ${kind === 'chats' ? 'active' : ''}`} onClick={() => navigate({ kind: 'chats' })}>
          <span className="ficon">
            <Icon name="eye" />
          </span>
          <div className="meta">
            <div className="name">Todos los chats</div>
          </div>
        </div>
      )}
      {state.me?.isAdmin && (
        <div className={`dm-item friends ${kind === 'admin' ? 'active' : ''}`} onClick={() => navigate({ kind: 'admin' })}>
          <span className="ficon">
            <Icon name="shield" />
          </span>
          <div className="meta">
            <div className="name">Administración</div>
          </div>
        </div>
      )}
      <div className="dm-heading">
        <span>Mensajes directos</span>
        <button data-tip="Crear MD o grupo" onClick={stop(() => openGroupPicker())}>
          <Icon name="plus" size={16} />
        </button>
      </div>
      {state.dmOrder.length ? (
        state.dmOrder.map((key) => <DmRow key={key} state={state} conversationKey={key} />)
      ) : (
        <div style={{ padding: '8px 18px', color: 'var(--text-muted)', fontSize: 14 }}>
          Aún no tienes conversaciones. Abre una desde Amigos o crea un grupo con el botón +.
        </div>
      )}
    </>
  );
}

export function Sidebar() {
  const kind = useApp((s) => s.view.kind);
  const groupInServer = useApp((s) => s.view.kind === 'group' && !!s.view.inServer);
  const home = (kind === 'home' || kind === 'dm' || kind === 'group' || kind === 'admin' || kind === 'chats') && !groupInServer;
  return (
    <aside className="sidebar">
      <div id="sb-header">
        {home ? (
          <div className="sidebar-header dm">
            <button className="search-fake" onClick={openQuickSwitcher}>
              Busca o inicia una conversación
            </button>
          </div>
        ) : (
          <header className="sidebar-header" onClick={(e) => serverMenu(e.currentTarget)}>
            <span className="name">Charla LAN</span>
            <Icon name="chevron" size={18} />
          </header>
        )}
      </div>
      <div className="sidebar-scroll thin-scroll" id="sb-scroll">
        {home ? <DmList /> : <ChannelList />}
      </div>
      <VoicePanel />
      <UserPanel />
    </aside>
  );
}
