import { useState, type FormEvent } from 'react';
import { submitAuth } from '../../controllers/session';
import { ApiError, errorMessage } from '../../lib/api';
import { setState, useApp } from '../../store/appStore';

function AuthArt() {
  return (
    <svg className="auth-art" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="ga" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7983f5" />
          <stop offset="1" stopColor="#404eed" />
        </linearGradient>
      </defs>
      <rect width="1440" height="900" fill="#5865f2" />
      <path d="M0 620C220 540 380 700 620 640s360-260 560-220 260 120 260 120v380H0z" fill="#4752c4" opacity=".55" />
      <path d="M0 760c180-60 360 40 560 0s420-180 620-120 260 100 260 100v160H0z" fill="#3c45a5" opacity=".7" />
      <circle cx="1180" cy="170" r="140" fill="url(#ga)" opacity=".5" />
      <circle cx="210" cy="230" r="90" fill="#7983f5" opacity=".35" />
      <g fill="#fff" opacity=".18">
        <circle cx="320" cy="120" r="3" />
        <circle cx="900" cy="80" r="2" />
        <circle cx="1320" cy="420" r="3" />
        <circle cx="640" cy="260" r="2" />
        <circle cx="120" cy="480" r="2" />
        <circle cx="1040" cy="340" r="2" />
      </g>
      <g fill="none" stroke="#fff" strokeWidth="2" opacity=".12">
        <rect x="980" y="560" width="120" height="84" rx="20" />
        <rect x="280" y="380" width="90" height="64" rx="16" />
        <path d="M1200 640l40-24 40 24" />
      </g>
    </svg>
  );
}

type FieldErrors = Partial<Record<'username' | 'password' | 'displayName', string>>;

function Label({ htmlFor, field, text, error }: { htmlFor: string; field?: string; text: string; error?: string }) {
  return (
    <label htmlFor={htmlFor} data-for={field} className={error ? 'has-error' : undefined}>
      {text}
      {field && field !== 'displayName' && (
        <>
          {' '}
          <span className="req">*</span>
        </>
      )}
      {error && <span className="err"> - {error}</span>}
    </label>
  );
}

export function AuthScreen() {
  const mode = useApp((s) => s.authMode);
  const login = mode === 'login';
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState('');
  const switchMode = (next: 'login' | 'register') => {
    setErrors({});
    setFormError('');
    setState({ authMode: next });
  };
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setErrors({});
    setFormError('');
    setBusy(true);
    try {
      await submitAuth(mode, body);
    } catch (err) {
      setBusy(false);
      const message = errorMessage(err);
      const field = err instanceof ApiError ? err.field : undefined;
      if (login) setErrors({ username: message, password: message });
      else if (field) setErrors({ [field]: message });
      else setFormError(message);
    }
  };
  return (
    <div className="auth">
      <AuthArt />
      <div className="auth-brand">
        <img src="/logo.svg" alt="" />
        Charla
      </div>
      <div className={`auth-card ${login ? 'wide' : ''}`}>
        <form className="auth-form" id="auth-form" noValidate onSubmit={submit} key={mode}>
          <h1>{login ? '¡Hola de nuevo!' : 'Crear una cuenta'}</h1>
          <p className="sub">{login ? '¡Qué alegría volver a verte por aquí!' : 'Únete a la charla de tu red local.'}</p>
          <div id="auth-error">{formError && <div className="form-error">{formError}</div>}</div>
          {!login && (
            <div className="field">
              <Label htmlFor="f-display" text="Nombre visible" error={errors.displayName} />
              <input className="input" id="f-display" name="displayName" maxLength={32} autoComplete="nickname" />
            </div>
          )}
          <div className="field">
            <Label htmlFor="f-user" field="username" text="Nombre de usuario" error={errors.username} />
            <input
              className="input"
              id="f-user"
              name="username"
              required
              maxLength={32}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
            />
          </div>
          <div className="field">
            <Label htmlFor="f-pass" field="password" text="Contraseña" error={errors.password} />
            <input className="input" id="f-pass" name="password" type="password" required autoComplete={login ? 'current-password' : 'new-password'} />
            {!login && <div className="hint">Mínimo 6 caracteres.</div>}
          </div>
          <button className="btn block" type="submit" id="auth-submit" disabled={busy}>
            {busy ? (
              <span className="spinner">
                <i />
                <i />
                <i />
              </span>
            ) : login ? (
              'Iniciar sesión'
            ) : (
              'Continuar'
            )}
          </button>
          <div className="auth-foot">
            {login ? (
              <>
                ¿Necesitas una cuenta?{' '}
                <button type="button" className="link-btn" onClick={() => switchMode('register')}>
                  Registrarse
                </button>
              </>
            ) : (
              <button type="button" className="link-btn" onClick={() => switchMode('login')}>
                ¿Ya tienes una cuenta?
              </button>
            )}
          </div>
        </form>
        {login && (
          <div className="auth-side">
            <div className="qr">
              <img src="/logo.svg" alt="" style={{ width: 140, height: 140 }} />
            </div>
            <h2>Charla en tu red</h2>
            <p>Chatea, comparte fotos y habla por voz con todos los de la red local, sin internet.</p>
          </div>
        )}
      </div>
    </div>
  );
}
