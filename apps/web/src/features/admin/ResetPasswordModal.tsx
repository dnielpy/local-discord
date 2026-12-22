import { useState } from 'react';
import { resetPassword } from '../../controllers/directory';
import { openModal } from '../../controllers/ui';
import { errorMessage } from '../../lib/api';
import { CancelButton, ModalHead } from '../modals/ModalParts';

function ResetPasswordModal({ userId, name }: { userId: number; name: string }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (password.length < 6 || busy) return;
    setBusy(true);
    setError('');
    try {
      await resetPassword(userId, password);
    } catch (err) {
      setBusy(false);
      setError(errorMessage(err));
    }
  };
  return (
    <>
      <ModalHead title={`Nueva contraseña para ${name}`} sub="Se cerrarán sus sesiones abiertas y se desbloqueará la cuenta. Dile la contraseña para que pueda entrar." />
      <div className="modal-body">
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="rp-password" className={error ? 'has-error' : undefined}>
            Contraseña nueva {error && <span className="err"> - {error}</span>}
          </label>
          <input
            className="input"
            id="rp-password"
            type="text"
            autoComplete="off"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
          <div className="hint">Mínimo 6 caracteres.</div>
        </div>
      </div>
      <div className="modal-foot">
        <CancelButton />
        <button className="btn" id="rp-save" disabled={password.length < 6 || busy} onClick={save}>
          Restablecer contraseña
        </button>
      </div>
    </>
  );
}

export const openResetPassword = (userId: number, name: string) => openModal(<ResetPasswordModal userId={userId} name={name} />);
