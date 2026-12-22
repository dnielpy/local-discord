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
  ['profile', 'Perfiles'],
  ['sep'],
  ['h', 'Ajustes de la aplicación'],
  ['voice', 'Voz y audio'],
  ['notifications', 'Notificaciones'],
  ['sep'],
  ['logout', 'Cerrar sesión'],
];

export const closeSettings = () => setState({ settingsTab: null });

function CloseButton({ size }: { size: number }) {
  return (
    <button aria-label="Cerrar" onClick={closeSettings}>
      <Icon name="x" size={size} />
    </button>
  );
}

export function SettingsScreen() {
  const tab = useApp((s) => s.settingsTab);
  const [showNav, setShowNav] = useState(() => isMobile() && tab === 'account');
  if (!tab) return null;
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
  return (
    <div className={`settings ${showNav ? 'show-nav' : ''}`} id="settings">
      <div className="settings-side thin-scroll">
        <div className="settings-mobile-top mobile-only">
          <span>Ajustes</span>
          <CloseButton size={22} />
        </div>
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
        <div className="settings-mobile-top mobile-only">
          <button aria-label="Volver" onClick={() => setShowNav(true)}>
            <Icon name="back" size={22} />
          </button>
          <span>{label}</span>
          <CloseButton size={22} />
        </div>
        <div className="inner" id="settings-inner">
          {tab === 'account' && <AccountTab />}
          {tab === 'profile' && !showNav && <ProfileTab />}
          {tab === 'voice' && !showNav && <VoiceTab />}
          {tab === 'notifications' && <NotificationsTab />}
        </div>
        <div className="settings-close">
          <CloseButton size={18} />
          <span>ESC</span>
        </div>
      </div>
    </div>
  );
}
