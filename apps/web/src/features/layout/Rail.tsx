import { Icon } from '../../components/Icon';
import { navigate } from '../../controllers/ui';
import { channelKey, otherInDm } from '../../lib/conversations';
import { initials } from '../../lib/format';
import { load } from '../../lib/storage';
import { getState, useApp } from '../../store/appStore';
import { channelById, groupNameIn, isUnreadIn, userIn } from '../../store/selectors';
import { openInvite } from '../modals/SimpleModals';

export function openServer() {
  const last = load<number | null>('lastChannel', null);
  const channel = (last && channelById(last)) || getState().channels.find((c) => c.kind === 'text');
  if (channel) navigate({ kind: 'channel', id: channel.id });
}

export function Rail() {
  const state = useApp();
  const me = state.me!;
  const kind = state.view.kind;
  const groupInServer = state.view.kind === 'group' && !!state.view.inServer;
  const home = (kind === 'home' || kind === 'dm' || kind === 'group' || kind === 'chats') && !groupInServer;
  const admin = kind === 'admin';
  const unreadDms = state.dmOrder.filter((k) => state.dmUnread[k]).slice(0, 5);
  const textChannels = state.channels.filter((c) => c.kind === 'text');
  const serverUnread = textChannels.some((c) => isUnreadIn(state, channelKey(c.id)));
  const serverMentions = state.channels.reduce((n, c) => n + (state.mentions[channelKey(c.id)] || 0), 0);
  return (
    <nav className="rail none-scroll" id="rail">
      <div className={`rail-item ${home ? 'active' : ''}`} data-tip="Mensajes directos" data-tip-pos="right" onClick={() => navigate({ kind: 'home' })}>
        <span className="rail-pill" />
        <div className="rail-icon">
          <img src="/logo.svg" alt="" />
        </div>
      </div>
      {unreadDms.map((key) => {
        if (key.startsWith('g:')) {
          const group = state.groups[Number(key.slice(2))];
          if (!group) return null;
          return (
            <div
              key={key}
              className="rail-item rail-dm unread"
              data-tip={groupNameIn(state, group)}
              data-tip-pos="right"
              onClick={() => navigate({ kind: 'group', id: group.id })}
            >
              <span className="rail-pill" />
              <div className="rail-icon" style={{ background: group.color, color: '#fff' }}>
                <Icon name="group" size={26} />
              </div>
              <span className="rail-badge">{state.dmUnread[key]}</span>
            </div>
          );
        }
        const user = userIn(state, otherInDm(key, me.id));
        return (
          <div
            key={key}
            className="rail-item rail-dm unread"
            data-tip={user.displayName}
            data-tip-pos="right"
            onClick={() => navigate({ kind: 'dm', userId: user.id })}
          >
            <span className="rail-pill" />
            <div className="rail-icon">
              {user.avatar ? (
                <img src={user.avatar} alt="" />
              ) : (
                <span
                  style={{
                    width: '100%',
                    height: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: user.avatarColor,
                    color: '#fff',
                  }}
                >
                  {initials(user.displayName)}
                </span>
              )}
            </div>
            <span className="rail-badge">{state.dmUnread[key]}</span>
          </div>
        );
      })}
      <div className="rail-sep" />
      <div
        className={`rail-item ${!home && !admin ? 'active' : ''} ${serverUnread ? 'unread' : ''}`}
        data-tip="Charla LAN"
        data-tip-pos="right"
        onClick={openServer}
      >
        <span className="rail-pill" />
        <div className="rail-icon" style={{ fontSize: 16, fontWeight: 600 }}>
          CL
        </div>
        {serverMentions > 0 && <span className="rail-badge">{serverMentions}</span>}
      </div>
      <div className="rail-item green" data-tip="Invitar a alguien" data-tip-pos="right" onClick={openInvite}>
        <span className="rail-pill" />
        <div className="rail-icon">
          <Icon name="plus" />
        </div>
      </div>
      {me.isAdmin && (
        <div className={`rail-item green ${admin ? 'active' : ''}`} data-tip="Panel de administración" data-tip-pos="right" onClick={() => navigate({ kind: 'admin' })}>
          <span className="rail-pill" />
          <div className="rail-icon">
            <Icon name="shield" />
          </div>
        </div>
      )}
    </nav>
  );
}
