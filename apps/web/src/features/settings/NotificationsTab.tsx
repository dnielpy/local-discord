import { toast } from '../../controllers/ui';
import { sounds } from '../../services/voice/sounds';
import { useApp } from '../../store/appStore';
import { updateSettings } from './settingsStore';

export function NotificationsTab() {
  const settings = useApp((s) => s.settings);
  const permission = 'Notification' in window ? Notification.permission : 'unsupported';
  const toggleDesktop = async () => {
    if (settings.desktop) return updateSettings({ desktop: false });
    if (!('Notification' in window)) return toast('Este navegador no permite notificaciones aquí.', 'error');
    const result = await Notification.requestPermission();
    if (result !== 'granted') return toast('No se concedió el permiso de notificaciones.', 'error');
    updateSettings({ desktop: true });
  };
  const toggleSounds = () => {
    const next = updateSettings({ sounds: !settings.sounds });
    if (next.sounds) sounds.play('message');
  };
  return (
    <>
      <h2>Notificaciones</h2>
      <div className="toggle-row">
        <div>
          <div className="t">Activar notificaciones de escritorio</div>
          <div className="d">
            Avisos del sistema para mensajes directos, menciones y llamadas cuando la pestaña no está visible.
            {permission === 'denied' && <b style={{ color: 'var(--red)' }}> El navegador las tiene bloqueadas.</b>}
            {(permission === 'unsupported' || !window.isSecureContext) && <b style={{ color: 'var(--yellow)' }}> Requiere abrir Charla con https://.</b>}
          </div>
        </div>
        <button className={`switch ${settings.desktop && permission === 'granted' ? 'on' : ''}`} id="sn-desk" onClick={toggleDesktop} />
      </div>
      <div className="toggle-row">
        <div>
          <div className="t">Sonidos</div>
          <div className="d">Mensajes, entrar y salir de la voz, llamadas.</div>
        </div>
        <button className={`switch ${settings.sounds ? 'on' : ''}`} id="sn-sound" onClick={toggleSounds} />
      </div>
    </>
  );
}
