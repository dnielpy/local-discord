import { useEffect, useState } from 'react';
import { useApp } from '../../store/appStore';

const TICK_MS = 100;
const NOTICE_MS = 10_000;

export function RestartNotice() {
  const restartAt = useApp((s) => (s.phase === 'app' ? s.restartAt : null));
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (restartAt === null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, [restartAt]);

  if (restartAt === null) return null;
  const remaining = Math.max(0, restartAt - now);
  const secondsLeft = Math.ceil(remaining / 1000);
  const progress = 1 - remaining / NOTICE_MS;
  const restarting = secondsLeft === 0;
  return (
    <div className="restart-overlay" id="restart-banner" role="alertdialog" aria-labelledby="restart-title">
      <div className="restart-card">
        <div className="restart-logo">
          <svg className="restart-ring" viewBox="0 0 120 120" aria-hidden="true">
            <circle cx="60" cy="60" r="54" className="track" />
            <circle
              cx="60"
              cy="60"
              r="54"
              className="bar"
              style={{ strokeDashoffset: `${339.3 * (1 - Math.min(1, Math.max(0, progress)))}` }}
            />
          </svg>
          <img src="/logo.svg" alt="" />
        </div>
        <h2 id="restart-title">{restarting ? 'Actualizando…' : 'Hay una versión nueva'}</h2>
        <p>
          {restarting
            ? 'La app se está reiniciando. Vuelve sola en unos segundos.'
            : 'La app se va a actualizar y habrá un corte breve mientras se reinicia.'}
        </p>
        <div className={`restart-count ${restarting ? 'done' : ''}`}>
          {restarting ? <span className="restart-dots"><i /><i /><i /></span> : <><b>{secondsLeft}</b> s</>}
        </div>
      </div>
    </div>
  );
}
