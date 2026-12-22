import { Avatar, GroupAvatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { acceptRing, declineRing } from '../../controllers/calls';
import { useApp } from '../../store/appStore';
import { groupNameIn, userIn } from '../../store/selectors';

export function IncomingCall() {
  const state = useApp();
  const ring = state.ring;
  if (!ring) return null;
  const caller = userIn(state, ring.from);
  const group = ring.group ? state.groups[ring.group] : null;
  const what = ring.video ? 'Videollamada entrante…' : 'Llamada entrante…';
  return (
    <div className="incoming" id="incoming">
      {group ? <GroupAvatar group={group} size={80} /> : <Avatar user={caller} size={80} />}
      <h3>{group ? groupNameIn(state, group) : caller.displayName}</h3>
      <p>
        {group ? `${caller.displayName} te invita · ` : ''}
        {what}
      </p>
      <div className="row">
        <button className="decline" data-tip="Rechazar" onClick={declineRing}>
          <Icon name="hangup" />
        </button>
        {ring.video && (
          <button className="accept" data-tip="Aceptar sin cámara" onClick={() => acceptRing(true)}>
            <Icon name="phone" />
          </button>
        )}
        <button className="accept" data-tip={ring.video ? 'Aceptar con cámara' : 'Aceptar'} onClick={() => acceptRing(false)}>
          <Icon name={ring.video ? 'video' : 'phone'} />
        </button>
      </div>
    </div>
  );
}
