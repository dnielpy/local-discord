import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { DEPLOY_ACTIVE_STATES, fetchDeployStatus, startDeploy } from '../../controllers/deploy';
import { toast } from '../../controllers/ui';
import { errorMessage } from '../../lib/api';
import { fullStamp, sinceText } from '../../lib/format';
import type { DeployState, DeployStatus } from '../../types';

const STATE_LABEL: Record<DeployState, string> = {
  unavailable: 'No instalado',
  idle: 'Listo',
  queued: 'En cola',
  running: 'En marcha',
  restarting: 'Reiniciando',
  success: 'Desplegado',
  failed: 'Falló',
  up_to_date: 'Al día',
};

const ACTIVE_POLL_MS = 2000;
const IDLE_POLL_MS = 30000;

export function DeployPanel() {
  const [status, setStatus] = useState<DeployStatus | null>(null);
  const [starting, setStarting] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const logRef = useRef<HTMLPreElement>(null);
  const active = !!status && DEPLOY_ACTIVE_STATES.has(status.state);

  const refresh = useCallback(async () => {
    try {
      setStatus(await fetchDeployStatus());
    } catch {
      setStatus((current) => current);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(refresh, active ? ACTIVE_POLL_MS : IDLE_POLL_MS);
    return () => clearInterval(timer);
  }, [active, refresh]);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [status?.log, showLog]);

  const deploy = async () => {
    setStarting(true);
    try {
      setStatus(await startDeploy());
      setShowLog(true);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setStarting(false);
    }
  };

  if (!status) return null;
  return (
    <div className="admin-section" id="admin-deploy">
      <div className="admin-section-head">
        <h3>Despliegue</h3>
      </div>
      <div className="deploy-card">
        <div className="deploy-info">
          <span className={`deploy-state s-${status.state}`}>
            {active && <span className="deploy-spin" />}
            {STATE_LABEL[status.state]}
          </span>
          {status.available ? (
            <>
              <div className="deploy-message">{status.message || 'Baja los cambios de GitHub, construye la imagen y despliega si hay algo nuevo.'}</div>
              {status.commit && (
                <div className="deploy-commit">
                  Versión actual <code>{status.commit}</code> {status.commitSubject}
                </div>
              )}
              {status.finishedAt && (
                <div className="muted deploy-when" title={fullStamp(status.finishedAt)}>
                  Último despliegue {sinceText(status.finishedAt)}
                  {status.requestedBy && ` · por ${status.requestedBy}`}
                </div>
              )}
            </>
          ) : (
            <div className="deploy-message">El servicio de despliegue no está instalado en el servidor (deploy/install.sh).</div>
          )}
        </div>
        <div className="deploy-actions">
          <button className="btn" id="deploy-start" disabled={!status.available || active || starting} onClick={deploy}>
            <Icon name="refresh" size={16} /> {active ? 'Desplegando…' : 'Buscar cambios y desplegar'}
          </button>
          {status.log.length > 0 && (
            <button className="btn ghost small" onClick={() => setShowLog((v) => !v)}>
              {showLog ? 'Ocultar registro' : 'Ver registro'}
            </button>
          )}
        </div>
      </div>
      {showLog && status.log.length > 0 && (
        <pre className="deploy-log thin-scroll" ref={logRef}>
          {status.log.join('\n')}
        </pre>
      )}
    </div>
  );
}
