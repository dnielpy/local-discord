import type { MouseEvent } from 'react';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { openVoiceChannel, startCall } from '../../controllers/calls';
import { navigate } from '../../controllers/ui';
import { otherInDm } from '../../lib/conversations';
import { sinceText } from '../../lib/format';
import { setState, useApp } from '../../store/appStore';
import { roomLabelIn, STATUS_LABEL, statusIn, userIn } from '../../store/selectors';
import { MobileMenuButton } from '../chat/ChatHeader';
import { userMenu } from '../menus/menus';

const stop = (run: () => void) => (e: MouseEvent) => {
  e.stopPropagation();
  run();
};

function People() {
  const state = useApp();
  const me = state.me!;
  const q = state.homeQuery.toLowerCase();
  const offline = (id: number) => (statusIn(state, id) === 'offline' ? 1 : 0);
  const list = Object.values(state.users)
    .filter((u) => u.id !== me.id)
    .filter((u) => state.homeTab === 'all' || statusIn(state, u.id) !== 'offline')
    .filter((u) => !q || u.displayName.toLowerCase().includes(q) || u.username.toLowerCase().includes(q))
    .sort((a, b) => offline(a.id) - offline(b.id) || a.displayName.localeCompare(b.displayName, 'es'));
  return (
    <div className="people thin-scroll">
      <label className="people-search">
        <input id="people-search" placeholder="Buscar" value={state.homeQuery} onChange={(e) => setState({ homeQuery: e.target.value })} />
        <Icon name="search" size={20} />
      </label>
      <h2>
        {state.homeTab === 'online' ? 'En línea' : 'Todos los usuarios'} — {list.length}
      </h2>
      {list.length ? (
        list.map((u) => {
          const status = statusIn(state, u.id);
          const sub = u.customStatus || (status === 'offline' && u.lastSeen ? `Visto ${sinceText(u.lastSeen)}` : STATUS_LABEL[status]);
          return (
            <div className="person" key={u.id} data-user={u.id} data-ctx="user" onClick={() => navigate({ kind: 'dm', userId: u.id })}>
              <Avatar user={u} size={32} status />
              <div className="meta">
                <div className="name">
                  {u.displayName}
                  <span>{u.username}</span>
                </div>
                <div className="sub">{sub}</div>
              </div>
              <div className="actions">
                <button className="round-btn hide-mobile" data-tip="Mensaje" onClick={stop(() => navigate({ kind: 'dm', userId: u.id }))}>
                  <Icon name="chat" size={20} />
                </button>
                <button className="round-btn" data-tip="Llamar" onClick={stop(() => startCall(u.id))}>
                  <Icon name="phone" size={20} />
                </button>
                <button className="round-btn" data-tip="Videollamada" onClick={stop(() => startCall(u.id, true))}>
                  <Icon name="video" size={20} />
                </button>
                <button
                  className="round-btn"
                  data-tip="Más"
                  onClick={(e) => {
                    e.stopPropagation();
                    userMenu(u.id, e.currentTarget, 'bottom');
                  }}
                >
                  <Icon name="more" size={20} />
                </button>
              </div>
            </div>
          );
        })
      ) : (
        <div className="active-empty" style={{ marginTop: 80 }}>
          <h3>{state.homeTab === 'online' ? 'No hay nadie más en línea ahora mismo.' : 'Todavía no hay nadie más registrado.'}</h3>
          <p>Comparte el enlace de Charla para que se unan.</p>
        </div>
      )}
    </div>
  );
}

function ActiveNow() {
  const state = useApp();
  const me = state.me!;
  const rooms = Object.entries(state.voiceRooms).filter(
    ([room, members]) => members.length && (room.startsWith('v:') || room.startsWith('g:') || members.some((m) => m.userId === me.id)),
  );
  const open = (room: string) => {
    const id = Number(room.split(':')[1]);
    if (room.startsWith('v:')) openVoiceChannel(id);
    else if (room.startsWith('g:')) navigate({ kind: 'group', id });
    else navigate({ kind: 'dm', userId: otherInDm(room, me.id) });
  };
  return (
    <aside className="active-now" id="active-now">
      <h2>Activo ahora</h2>
      {rooms.length ? (
        rooms.map(([room, members]) => {
          const first = userIn(state, members[0].userId);
          return (
            <div className="active-card" key={room} onClick={() => open(room)}>
              <div className="head">
                <Avatar user={first} size={32} status />
                <div>
                  <div className="who">
                    {first.displayName}
                    {members.length > 1 ? ` y ${members.length - 1} más` : ''}
                  </div>
                  <div className="what">
                    <Icon name="speaker" size={12} style={{ verticalAlign: '-1px' }} /> {roomLabelIn(state, room)}
                  </div>
                </div>
              </div>
              <div className="faces">
                {members.map((m) => (
                  <Avatar key={m.userId} user={userIn(state, m.userId)} size={24} speak />
                ))}
              </div>
            </div>
          );
        })
      ) : (
        <div className="active-empty">
          <h3>Por ahora está tranquilo…</h3>
          <p>Cuando alguien entre en un canal de voz, lo verás aquí.</p>
        </div>
      )}
    </aside>
  );
}

export function HomeView() {
  const tab = useApp((s) => s.homeTab);
  return (
    <>
      <header className="chat-header">
        <MobileMenuButton />
        <div className="title">
          <Icon name="people" />
          <h1>Amigos</h1>
        </div>
        <div className="divider" />
        <div className="home-tabs">
          {(['online', 'all'] as const).map((t) => (
            <button key={t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setState({ homeTab: t })}>
              {t === 'online' ? 'En línea' : 'Todos'}
            </button>
          ))}
        </div>
      </header>
      <div className="chat-body">
        <div className="home-main" id="home-main">
          <People />
        </div>
        <ActiveNow />
      </div>
    </>
  );
}
