import { LayerHost } from '../components/LayerHost';
import { Toasts } from '../components/Toasts';
import { Tooltip } from '../components/Tooltip';
import { AuthScreen } from '../features/auth/AuthScreen';
import { BannedScreen, LoadingScreen } from '../features/auth/StatusScreens';
import { IncomingCall } from '../features/calls/IncomingCall';
import { AppShell } from '../features/layout/AppShell';
import { SettingsScreen } from '../features/settings/SettingsScreen';
import { RulesModal } from '../features/auth/RulesModal';
import { RestartNotice } from '../features/layout/RestartNotice';
import { useApp } from '../store/appStore';

function ConnectionBanner() {
  const show = useApp((s) => s.phase === 'app' && !s.connected && s.restartAt === null);
  if (!show) return null;
  return (
    <div
      id="conn-banner"
      className="new-bar"
      style={{
        position: 'fixed',
        top: 0,
        left: '50%',
        right: 'auto',
        transform: 'translateX(-50%)',
        width: 'auto',
        gap: 12,
        background: 'var(--red-button)',
        borderRadius: '0 0 8px 8px',
        zIndex: 150,
      }}
    >
      Sin conexión con el servidor. Reconectando…
    </div>
  );
}

export function App() {
  const phase = useApp((s) => s.phase);
  return (
    <>
      {phase === 'loading' && <LoadingScreen />}
      {phase === 'auth' && <AuthScreen />}
      {phase === 'banned' && <BannedScreen />}
      {phase === 'app' && <AppShell />}
      <Toasts />
      <ConnectionBanner />
      <RulesModal />
      <RestartNotice />
      {phase === 'app' && <SettingsScreen />}
      {phase === 'app' && <IncomingCall />}
      <LayerHost />
      <Tooltip />
    </>
  );
}
