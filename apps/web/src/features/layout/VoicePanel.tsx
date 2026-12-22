import { Icon } from '../../components/Icon';
import { hangUp } from '../../controllers/calls';
import { navigate } from '../../controllers/ui';
import { useVoice } from '../../hooks/useVoice';
import { viewForKey } from '../../lib/conversations';
import { getState, useApp } from '../../store/appStore';
import { roomLabelIn } from '../../store/selectors';

export function VoicePanel() {
  const voice = useVoice();
  const label = useApp((s) => roomLabelIn(s, voice.room));
  if (!voice.room) return <div id="voice-panel" />;
  const quality = voice.connectionQuality();
  const text = quality === 'connecting' ? 'Conectando…' : quality === 'bad' ? 'Conexión inestable' : 'Voz conectada';
  const color = quality === 'connecting' ? 'var(--yellow)' : quality === 'bad' ? 'var(--red)' : 'var(--green)';
  const room = voice.room;
  return (
    <div id="voice-panel">
      <div className="voice-panel">
        <div className="row">
          <div className="state">
            <div className="connected" style={{ color }}>
              <Icon name="signal" size={20} className="signal" />
              {text}
            </div>
            <div className="where" onClick={() => navigate(viewForKey(room, getState().me!.id))}>
              {label}
              {room.startsWith('v:') ? ' / Charla LAN' : ''}
            </div>
          </div>
          <button className="icon-btn" data-tip="Desconectar" onClick={hangUp}>
            <Icon name="hangup" />
          </button>
        </div>
        <div className="buttons">
          <button className={voice.videoOn ? 'on' : ''} data-tip={voice.videoOn ? 'Apagar cámara' : 'Encender cámara'} onClick={() => voice.setVideo(!voice.videoOn)}>
            <Icon name={voice.videoOn ? 'video' : 'videoOff'} size={20} />
            <span>Vídeo</span>
          </button>
        </div>
      </div>
    </div>
  );
}
