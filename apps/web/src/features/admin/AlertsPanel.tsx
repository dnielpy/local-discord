import { Icon } from '../../components/Icon';
import { dismissAlert } from '../../controllers/directory';
import { fullStamp, sinceText } from '../../lib/format';
import type { AdminAlert } from '../../types';
import { openResetPassword } from './ResetPasswordModal';

export function AlertsPanel({ alerts }: { alerts: AdminAlert[] }) {
  return (
    <div className="admin-section" id="admin-alerts">
      <div className="admin-section-head">
        <h3>Alertas — {alerts.length}</h3>
      </div>
      {alerts.length ? (
        <div className="alert-list">
          {alerts.map((alert) => (
            <div className="alert-row" key={alert.id}>
              <div className="alert-icon">
                <Icon name="bell" size={20} />
              </div>
              <div className="alert-body">
                <div className="alert-head">
                  <b>{alert.displayName}</b>
                  <span className="muted">@{alert.username}</span>
                  {alert.ip && <code>{alert.ip}</code>}
                  <span className="muted" title={fullStamp(alert.createdAt)}>
                    {sinceText(alert.createdAt)}
                  </span>
                </div>
                <p className="alert-message">{alert.message || <i className="muted">Sin mensaje</i>}</p>
                <small className="muted">Cuenta bloqueada por demasiados intentos fallidos de contraseña.</small>
              </div>
              <div className="alert-actions">
                <button className="btn small" onClick={() => openResetPassword(alert.userId, alert.displayName)}>
                  Restablecer contraseña
                </button>
                <button className="btn ghost small" onClick={() => dismissAlert(alert.id)}>
                  Descartar
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">No hay alertas.</p>
      )}
    </div>
  );
}
