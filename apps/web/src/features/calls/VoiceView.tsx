import { Icon } from '../../components/Icon';
import { joinVoiceChannel } from '../../controllers/calls';
import { useVoice } from '../../hooks/useVoice';
import { voiceKey } from '../../lib/conversations';
import { useApp } from '../../store/appStore';
import { CallControls } from './CallControls';
import { CallTiles } from './CallTiles';

const EMPTY: never[] = [];

export function VoiceView({ channelId }: { channelId: number }) {
  const voice = useVoice();
  const room = voiceKey(channelId);
  const channel = useApp((s) => s.channels.find((c) => c.id === channelId));
  const members = useApp((s) => s.voiceRooms[room] ?? EMPTY);
  const inRoom = voice.room === room;
  const isVideo = channel?.kind === 'video';
  if (!members.length && !inRoom) {
    return (
      <div className="voice-channel-view" id="voice-view">
        <div className="voice-empty">
          <div className="voice-empty-icon">
            <Icon name={isVideo ? 'video' : 'speaker'} size={40} />
          </div>
          <h2>{channel?.name}</h2>
          <p>Nadie está aquí todavía.</p>
          <div className="voice-empty-actions">
            <button className="btn success" onClick={() => joinVoiceChannel(channelId, isVideo)}>
              <Icon name={isVideo ? 'video' : 'phone'} size={18} /> {isVideo ? 'Unirse con cámara' : 'Unirse a la voz'}
            </button>
            <button className="btn secondary" onClick={() => joinVoiceChannel(channelId, !isVideo)}>
              <Icon name={isVideo ? 'phone' : 'video'} size={18} /> {isVideo ? 'Solo voz' : 'Con cámara'}
            </button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="voice-channel-view" id="voice-view">
      <CallTiles members={members} />
      {inRoom ? (
        <CallControls />
      ) : (
        <div className="call-controls">
          <button className="btn success pill" onClick={() => joinVoiceChannel(channelId, isVideo)}>
            <Icon name={isVideo ? 'video' : 'phone'} size={18} /> {isVideo ? 'Unirse con cámara' : 'Unirse a la voz'}
          </button>
        </div>
      )}
    </div>
  );
}
