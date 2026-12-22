import { Fragment, useState } from 'react';
import { Icon } from '../../components/Icon';
import { logout } from '../../controllers/session';
import { isMobile } from '../../lib/media';
import { setState, useApp } from '../../store/appStore';
import { AccountTab } from './AccountTab';
import { NotificationsTab } from './NotificationsTab';
import { ProfileTab } from './ProfileTab';
import { VoiceTab } from './VoiceTab';

const TABS: [string, string?][] = [
  ['h', 'Ajustes de usuario'],
  ['account', 'Mi cuenta'],
  ['profile', 'Perfil'],
  ['sep'],
  ['h', 'Ajustes de la aplicación'],
  ['voice', 'Voz y vídeo'],
  ['notifications', 'Notificaciones'],
  ['sep'],
  ['logout', 'Cerrar sesión'],
];

export const closeSettings = () => setState({ settingsTab: null });

export function SettingsScreen() {
  const tab = useApp((s) => s.settingsTab);
  return tab ? <SettingsPanel tab={tab} /> : null;
}

function SettingsPanel({ tab }: { tab: string }) {
  const [showNav, setShowNav] = useState(() => isMobile() && tab === 'account');
  const label = TABS.find(([id]) => id === tab)?.[1] ?? '';
  const pick = (id: string) => {
    if (id === 'logout') {
      closeSettings();
      void logout();
      return;
    }
    setShowNav(false);
    setState({ settingsTab: id });
  };
  const back = () => {
    if (isMobile() && !showNav) setShowNav(true);
    else closeSettings();
  };
  return (
    <div className={`settings ${showNav ? 'show-nav' : ''}`} id="settings">
      <header className="settings-topbar">
        <button className="settings-back" id="settings-back" onClick={back}>
          <Icon name="back" size={20} />
          Atrás
        </button>
        <div className="crumbs">
          <span className="muted">Ajustes</span>
          {!showNav && (
            <>
              <Icon name="chevron" size={14} style={{ transform: 'rotate(-90deg)' }} />
              <span>{label}</span>
            </>
          )}
        </div>
      </header>
      <div className="settings-body">
        <div className="settings-side thin-scroll">
          <nav>
            {TABS.map(([id, text], i) => (
              <Fragment key={`${id}${i}`}>
                {id === 'h' ? (
                  <h5>{text}</h5>
                ) : id === 'sep' ? (
                  <div className="sep" />
                ) : (
                  <button className={`item ${id === tab ? 'active' : ''} ${id === 'logout' ? 'danger' : ''}`} onClick={() => pick(id)}>
                    {text}
                  </button>
                )}
              </Fragment>
            ))}
          </nav>
        </div>
        <div className="settings-content thin-scroll">
          <div className="inner" id="settings-inner">
            {tab === 'account' && <AccountTab />}
            {tab === 'profile' && !showNav && <ProfileTab />}
            {tab === 'voice' && !showNav && <VoiceTab />}
            {tab === 'notifications' && <NotificationsTab />}
          </div>
        </div>
      </div>
    </div>
  );
}
