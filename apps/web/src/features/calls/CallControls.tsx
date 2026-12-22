import { Icon } from '../../components/Icon';
import { hangUp, toggleCallFullscreen, toggleDeafen, toggleMute } from '../../controllers/calls';
import { useVoice } from '../../hooks/useVoice';
import { useTouch } from '../../lib/media';

export function CallControls() {
  const voice = useVoice();
  const touch = useTouch();
  const muted = voice.muted || voice.deafened;
  return (
    <div className="call-controls">
      <button
        className={voice.videoOn ? 'cam-on' : ''}
        data-tip={voice.videoOn ? 'Apagar cámara' : 'Encender cámara'}
        onClick={() => voice.setVideo(!voice.videoOn)}
      >
        <Icon name={voice.videoOn ? 'video' : 'videoOff'} />
      </button>
      {voice.videoOn && touch && (
        <button data-tip="Cambiar de cámara" onClick={() => voice.flipCamera()}>
          <Icon name="flip" />
        </button>
      )}
      <button className={muted ? 'on' : ''} data-tip={muted ? 'Activar micrófono' : 'Silenciar'} onClick={toggleMute}>
        <Icon name={muted ? 'micOff' : 'mic'} />
      </button>
      <button className={voice.deafened ? 'on' : ''} data-tip={voice.deafened ? 'Activar sonido' : 'Ensordecer'} onClick={toggleDeafen}>
        <Icon name={voice.deafened ? 'headphonesOff' : 'headphones'} />
      </button>
      <button className="hide-mobile" data-tip="Pantalla completa" onClick={toggleCallFullscreen}>
        <Icon name="fullscreen" />
      </button>
      <button className="hang" data-tip="Desconectar" onClick={hangUp}>
        <Icon name="hangup" />
      </button>
    </div>
  );
}
