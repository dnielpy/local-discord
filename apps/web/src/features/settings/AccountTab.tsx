import { useState } from 'react';
import { Avatar } from '../../components/Avatar';
import { updateMe } from '../../controllers/directory';
import { closeLayer, openModal, toast } from '../../controllers/ui';
import { api, errorMessage } from '../../lib/api';
import { setState, useApp } from '../../store/appStore';
import { CancelButton, ModalHead } from '../modals/ModalParts';

function DisplayNameModal() {
  const current = useApp((s) => s.me!.displayName);
  const [value, setValue] = useState(current);
  const go = async () => {
    await updateMe({ displayName: value }).catch(() => {});
    closeLayer();
  };
  return (
    <>
      <ModalHead title="Cambia tu nombre visible" center />
      <div className="modal-body">
        <div className="field">
          <label>Nombre visible</label>
          <input
            className="input"
            id="dn-input"
            maxLength={32}
            autoFocus
            onFocus={(e) => e.target.select()}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && go()}
          />
        </div>
      </div>
      <div className="modal-foot">
        <CancelButton />
        <button className="btn" onClick={go}>
          Hecho
        </button>
      </div>
    </>
  );
}

function PasswordModal() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const go = async () => {
    if (next !== confirm) {
      setError('Las contraseñas nuevas no coinciden.');
      return;
    }
    try {
      await api.patch('/api/me', { currentPassword: current, newPassword: next });
      closeLayer();
      toast('Contraseña actualizada.', 'ok');
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <>
      <ModalHead title="Cambia tu contraseña" sub="Escribe tu contraseña actual y una nueva." center />
      <div className="modal-body">
        <div id="pw-err">{error && <div className="form-error">{error}</div>}</div>
        <div className="field">
          <label>Contraseña actual</label>
          <input className="input" type="password" id="pw-cur" autoComplete="current-password" autoFocus value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
        <div className="field">
          <label>Nueva contraseña</label>
          <input className="input" type="password" id="pw-new" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label>Confirmar nueva contraseña</label>
          <input className="input" type="password" id="pw-new2" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
      </div>
      <div className="modal-foot">
        <CancelButton />
        <button className="btn" onClick={go}>
          Hecho
        </button>
      </div>
    </>
  );
}

export function AccountTab() {
  const me = useApp((s) => s.me!);
  return (
    <>
      <h2>Mi cuenta</h2>
      <div className="account-card">
        <div className="banner" style={{ background: me.bannerColor }} />
        <div className="top">
          <div className="avatar-wrap">
            <Avatar user={me} size={80} status ring="var(--bg-tertiary)" />
          </div>
          <div className="who">{me.displayName}</div>
          <button className="btn small" onClick={() => setState({ settingsTab: 'profile' })}>
            Editar perfil de usuario
          </button>
        </div>
        <div className="fields">
          <div className="frow">
            <div>
              <div className="flabel">Nombre visible</div>
              <div className="fval">{me.displayName}</div>
            </div>
            <button className="btn secondary small" onClick={() => openModal(<DisplayNameModal />)}>
              Editar
            </button>
          </div>
          <div className="frow">
            <div>
              <div className="flabel">Nombre de usuario</div>
              <div className="fval">{me.username}</div>
            </div>
          </div>
          <div className="frow">
            <div>
              <div className="flabel">Miembro desde</div>
              <div className="fval">{new Date(me.createdAt).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })}</div>
            </div>
          </div>
        </div>
      </div>
      <div className="settings-section">
        <h3>Contraseña</h3>
        <p>Cambia la contraseña con la que entras a Charla.</p>
        <button className="btn" onClick={() => openModal(<PasswordModal />)}>
          Cambiar contraseña
        </button>
      </div>
    </>
  );
}
