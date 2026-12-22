import type { MouseEvent, ReactNode } from 'react';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { kickFromGroup } from '../../controllers/directory';
import { groupKey } from '../../lib/conversations';
import { useNarrow } from '../../lib/media';
import { useApp, type AppState } from '../../store/appStore';
import { roomLabelIn, statusIn, userIn, voiceRoomOf } from '../../store/selectors';
import type { User, View } from '../../types';
import { openGroupPicker } from '../modals/GroupPicker';
import { openProfile, ProfileCard } from '../profile/Profile';

const showProfile = (userId: number) => (e: MouseEvent<HTMLElement>) => {
  e.stopPropagation();
  openProfile(userId, e.currentTarget);
};

function MemberRow({ user, online, activity, badge, extra }: { user: User; online: boolean; activity: ReactNode; badge?: ReactNode; extra?: ReactNode }) {
  return (
    <div className={`member ${online ? 'online' : 'offline'}`} data-user={user.id} data-ctx="user" onClick={showProfile(user.id)}>
      <Avatar user={user} size={32} status speak />
      <div className="meta">
        <div className="name">
          {user.displayName}
          {badge}
        </div>
        {activity && <div className="activity">{activity}</div>}
      </div>
      {extra}
    </div>
  );
}

const speakerIcon = <Icon name="speaker" size={12} style={{ verticalAlign: '-1px' }} />;

function sortMembers(state: AppState, users: User[]) {
  const offline = (u: User) => (statusIn(state, u.id) === 'offline' ? 1 : 0);
  return users.sort((a, b) => offline(a) - offline(b) || a.displayName.localeCompare(b.displayName, 'es'));
}

function GroupMembers({ groupId }: { groupId: number }) {
  const state = useApp();
  const group = state.groups[groupId];
  if (!group) return null;
  const me = state.me!;
  const members = sortMembers(state, group.members.map((id) => userIn(state, id)));
  const callers = state.voiceRooms[groupKey(group.id)] ?? [];
  return (
    <>
      <h3>Miembros — {members.length}</h3>
      {members.map((user) => {
        const inCall = callers.some((m) => m.userId === user.id);
        const activity = inCall ? <>{speakerIcon} En la llamada</> : user.customStatus || '';
        return (
          <MemberRow
            key={user.id}
            user={user}
            online={statusIn(state, user.id) !== 'offline'}
            activity={activity}
            badge={user.id === group.ownerId && <Icon name="crown" size={14} className="crown" tip="Propietario del grupo" />}
            extra={
              (group.ownerId === me.id || me.isAdmin) &&
              user.id !== group.ownerId && (
                <button
                  className="member-x"
                  data-tip="Quitar del grupo"
                  onClick={(e) => {
                    e.stopPropagation();
                    void kickFromGroup(group.id, user.id);
                  }}
                >
                  <Icon name="x" size={16} />
                </button>
              )
            }
          />
        );
      })}
      <div className="member-add">
        <button className="btn secondary small" onClick={() => openGroupPicker({ groupId: group.id })}>
          <Icon name="groupAdd" size={16} /> Añadir amigos
        </button>
      </div>
    </>
  );
}

function ServerMembers() {
  const state = useApp();
  const all = Object.values(state.users).sort((a, b) => a.displayName.localeCompare(b.displayName, 'es'));
  const online = all.filter((u) => statusIn(state, u.id) !== 'offline');
  const offline = all.filter((u) => statusIn(state, u.id) === 'offline');
  const row = (user: User, on: boolean) => {
    const room = voiceRoomOf(state, user.id);
    let activity: ReactNode = '';
    if (on && room && room.startsWith('v:'))
      activity = (
        <>
          {speakerIcon} En voz: <b>{roomLabelIn(state, room)}</b>
        </>
      );
    else if (on && room) activity = 'En una llamada';
    else if (user.customStatus) activity = user.customStatus;
    return (
      <MemberRow
        key={user.id}
        user={user}
        online={on}
        activity={activity}
        badge={user.isAdmin && <Icon name="crown" size={14} className="crown" tip="Administrador" />}
      />
    );
  };
  return (
    <>
      <h3>En línea — {online.length}</h3>
      {online.map((u) => row(u, true))}
      {offline.length > 0 && (
        <>
          <h3>Desconectado — {offline.length}</h3>
          {offline.map((u) => row(u, false))}
        </>
      )}
    </>
  );
}

function DmProfile({ userId }: { userId: number }) {
  const user = useApp((s) => userIn(s, userId));
  return <ProfileCard user={user} panel />;
}

export function MembersPanel({ view }: { view: View }) {
  const narrow = useNarrow();
  const drawer = useApp((s) => s.membersDrawer);
  const show = useApp((s) => s.showMembers);
  const hidden = narrow ? !drawer : !show;
  return (
    <aside
      className={`members thin-scroll ${narrow && drawer ? 'force' : ''}`}
      id="members"
      hidden={hidden}
      style={view.kind === 'dm' ? { padding: 0 } : undefined}
    >
      {!hidden && view.kind === 'group' && <GroupMembers groupId={view.id} />}
      {!hidden && view.kind === 'dm' && <DmProfile userId={view.userId} />}
      {!hidden && view.kind === 'channel' && <ServerMembers />}
    </aside>
  );
}
