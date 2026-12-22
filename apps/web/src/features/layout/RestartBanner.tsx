import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon';
import { useApp } from '../../store/appStore';

const TICK_MS = 250;

export function RestartBanner() {
  const restartAt = useApp((s) => (s.phase === 'app' ? s.restartAt : null));
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (restartAt === null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, [restartAt]);

  if (restartAt === null) return null;
  const secondsLeft = Math.max(0, Math.ceil((restartAt - now) / 1000));
  return (
    <div className="restart-banner" id="restart-banner" role="alert">
      <Icon name="refresh" size={18} />
      {secondsLeft > 0 ? (
        <span>
          La app se va a actualizar en <b>{secondsLeft} s</b>. Habrá un corte breve.
        </span>
      ) : (
        <span>Actualizando la app… vuelve en unos segundos.</span>
      )}
    </div>
  );
}
