import { Icon } from '../../components/Icon';
import { startCall, startGroupCall } from '../../controllers/calls';
import { useVoice } from '../../hooks/useVoice';
import { keyForView } from '../../lib/conversations';
import { useApp } from '../../store/appStore';
import { userIn } from '../../store/selectors';
import type { View } from '../../types';
import { CallControls } from './CallControls';
import { CallTiles, useHasVideo } from './CallTiles';
import { CallTimer } from './CallTimer';

const EMPTY: never[] = [];

export function CallStage({ view }: { view: View }) {
  const voice = useVoice();
  const hasVideo = useHasVideo();
  const meId = useApp((s) => s.me!.id);
  const room = keyForView(view, meId)!;
  const members = useApp((s) => s.voiceRooms[room] ?? EMPTY);
  const outgoingTo = useApp((s) => s.outgoingTo);
  const otherName = useApp((s) => (view.kind === 'dm' ? userIn(s, view.userId).displayName : ''));
  if (view.kind !== 'dm' && view.kind !== 'group') return null;
  const inRoom = voice.room === room;
  if (!members.length && !inRoom) return null;
  const isGroup = view.kind === 'group';
  const other = view.kind === 'dm' ? view.userId : null;
  const waitingFor = !isGroup && inRoom && outgoingTo === other && !members.some((m) => m.userId === other) ? other : null;
  const anyVideo = members.some((m) => hasVideo(m));
  const join = (video: boolean) => (view.kind === 'group' ? startGroupCall(view.id, video) : startCall(view.userId, video));
  const title = inRoom ? (waitingFor ? 'Llamando…' : 'En llamada') : isGroup ? 'Hay una llamada en curso' : `${otherName} está en una llamada`;
  return (
    <div id="call-stage-slot">
      <div className={`call-stage ${anyVideo ? 'video' : ''}`} id="call-stage">
        <div className="call-top">
          <Icon name={anyVideo ? 'video' : 'phone'} size={22} />
          <span>{title}</span>
          <CallTimer room={room} />
        </div>
        <CallTiles members={members} waitingFor={waitingFor} />
        {inRoom ? (
          <CallControls />
        ) : (
          <div className="call-controls">
            <button className="join" data-tip="Unirse con voz" onClick={() => join(false)}>
              <Icon name="phone" />
            </button>
            <button className="join" data-tip="Unirse con vídeo" onClick={() => join(true)}>
              <Icon name="video" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
