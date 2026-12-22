import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { toggleDeafen, toggleMute } from '../../controllers/calls';
import { useVoice } from '../../hooks/useVoice';
import { useApp } from '../../store/appStore';
import { STATUS_LABEL } from '../../store/selectors';
import { openInputDeviceMenu, openOutputDeviceMenu } from '../menus/DeviceMenu';
import { openSettings, statusMenu } from '../menus/menus';

export function UserPanel() {
  const me = useApp((s) => s.me!);
  const voice = useVoice();
  const muted = voice.muted || voice.deafened;
  const status = me.status === 'invisible' ? 'Invisible' : STATUS_LABEL[me.status] || 'En línea';
  return (
    <section className="user-panel" id="user-panel">
      <div className="me" data-tip="Cambiar estado" onClick={(e) => statusMenu(e.currentTarget)}>
        <Avatar user={me} size={32} status speak ring="var(--bg-secondary-alt)" />
        <div className="names">
          <div className="display">{me.displayName}</div>
          <div className="tag">{me.customStatus || status}</div>
        </div>
      </div>
      <div className="split-btn">
        <button className={`icon-btn ${muted ? 'on' : ''}`} data-tip={muted ? 'Activar micrófono' : 'Silenciar'} onClick={toggleMute}>
          <Icon name={muted ? 'micOff' : 'mic'} />
        </button>
        <button className="caret" id="input-devices" data-tip="Micrófono y cámara" onClick={(e) => openInputDeviceMenu(e.currentTarget)}>
          <Icon name="chevron" size={12} />
        </button>
      </div>
      <div className="split-btn">
        <button className={`icon-btn ${voice.deafened ? 'on' : ''}`} data-tip={voice.deafened ? 'Activar sonido' : 'Ensordecer'} onClick={toggleDeafen}>
          <Icon name={voice.deafened ? 'headphonesOff' : 'headphones'} />
        </button>
        <button className="caret" id="output-devices" data-tip="Salida de audio" onClick={(e) => openOutputDeviceMenu(e.currentTarget)}>
          <Icon name="chevron" size={12} />
        </button>
      </div>
      <button className="icon-btn" data-tip="Ajustes de usuario" onClick={() => openSettings()}>
        <Icon name="gear" />
      </button>
    </section>
  );
}
