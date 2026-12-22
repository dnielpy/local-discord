import { useEffect } from 'react';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { loadAdmin, unbanIp, unbanUser } from '../../controllers/directory';
import { fmtGB, fmtSize, fullStamp, sinceText } from '../../lib/format';
import { setState, useApp } from '../../store/appStore';
import { userIn } from '../../store/selectors';
import type { AdminUser } from '../../types';
import { MobileMenuButton } from '../chat/ChatHeader';
import { openConfirmBan } from '../modals/SimpleModals';
import { AlertsPanel } from './AlertsPanel';
import { DeployPanel } from './DeployPanel';
import { openResetPassword } from './ResetPasswordModal';

const FILTERS = [
  ['all', 'Todos'],
  ['online', 'En línea'],
  ['banned', 'Baneados'],
] as const;

function Stat({ icon, label, value, sub, color }: { icon: string; label: string; value: string; sub: string; color: string }) {
  return (
    <div className="stat-card">
      <div className="stat-icon" style={{ background: color }}>
        <Icon name={icon} size={22} />
      </div>
      <div className="stat-meta">
        <div className="stat-label">{label}</div>
        <div className="stat-value">{value}</div>
        {sub && <div className="stat-sub">{sub}</div>}
      </div>
    </div>
  );
}

function AdminRow({ user }: { user: AdminUser }) {
  return (
    <div className={`admin-row ${user.banned ? 'is-banned' : ''}`}>
      <div className="c-user">
        <Avatar user={user} size={36} />
        <div className="who">
          <div className="n">
            {user.displayName}
            {user.isAdmin && <span className="tag admin">ADMIN</span>}
            {user.banned && <span className="tag banned">BANEADO</span>}
            {user.locked && <span className="tag locked">BLOQUEADO</span>}
          </div>
          <div className="u">
            {user.username} · desde {new Date(user.createdAt).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })}
          </div>
        </div>
      </div>
      <div className="c-activity">
        <span className="m-label">Actividad</span>
        {user.online ? (
          <span className="online-pill">
            <i />
            Activo ahora
          </span>
        ) : (
          <span className="last-seen" title={fullStamp(user.lastActive)}>
            {sinceText(user.lastActive)}
          </span>
        )}
      </div>
      <div className="c-ip">
        <span className="m-label">IP de registro</span>
        <code>{user.registerIp || '—'}</code>
        {user.lastIp && user.lastIp !== user.registerIp && (
          <small>
            última: <code>{user.lastIp}</code>
          </small>
        )}
      </div>
      <div className="c-num">
        <span className="m-label">Mensajes</span>
        {user.messages.toLocaleString('es')}
      </div>
      <div className="c-num">
        <span className="m-label">Multimedia</span>
        <span title={`${user.files} archivos · ${fmtSize(user.mediaBytes)}`}>{fmtGB(user.mediaBytes)}</span>
      </div>
      <div className="c-act">
        <button className="icon-action" data-tip="Restablecer contraseña" onClick={() => openResetPassword(user.id, user.displayName)}>
          <Icon name="pencil" size={16} />
        </button>
        {user.isAdmin ? null : user.banned ? (
          <button className="btn secondary small" onClick={() => unbanUser(user.id)}>
            Desbanear
          </button>
        ) : (
          <button className="btn danger small" onClick={() => openConfirmBan(user.id)}>
            <Icon name="ban" size={16} /> Banear
          </button>
        )}
      </div>
    </div>
  );
}

function AdminBody() {
  const state = useApp();
  if (!state.admin) return <div className="admin-loading">Cargando…</div>;
  const { totals, users, bans, alerts } = state.admin;
  const q = state.adminQuery.toLowerCase();
  const filter = state.adminFilter;
  const list = users
    .filter(
      (u) =>
        !q ||
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.registerIp || '').includes(q) ||
        (u.lastIp || '').includes(q),
    )
    .filter((u) => filter === 'all' || (filter === 'online' && u.online) || (filter === 'banned' && u.banned))
    .sort((a, b) => Number(b.online) - Number(a.online) || b.lastActive - a.lastActive);
  return (
    <div className="admin-inner">
      <div className="admin-hero">
        <div>
          <h2>Panel de administración</h2>
          <p>Se actualiza solo cada 15 segundos.</p>
        </div>
      </div>
      {alerts.length > 0 && <AlertsPanel alerts={alerts} />}
      <div className="stat-grid">
        <Stat icon="people" label="Usuarios totales" value={totals.users.toLocaleString('es')} sub={`${totals.online} en línea ahora`} color="var(--brand)" />
        <Stat
          icon="chat"
          label="Mensajes enviados"
          value={totals.messages.toLocaleString('es')}
          sub={`${totals.channels} canales · ${totals.groups} grupos`}
          color="var(--green)"
        />
        <Stat icon="image" label="Multimedia enviada" value={fmtGB(totals.mediaBytes)} sub={`${totals.files.toLocaleString('es')} archivos`} color="#eb459e" />
        <Stat icon="upload" label="Espacio en disco" value={fmtGB(totals.diskBytes)} sub="fotos y avatares guardados" color="var(--yellow)" />
      </div>
      <div className="admin-section">
        <div className="admin-section-head">
          <h3>Usuarios</h3>
          <div className="admin-filters">
            {FILTERS.map(([id, label]) => (
              <button key={id} className={`tab ${filter === id ? 'active' : ''}`} onClick={() => setState({ adminFilter: id })}>
                {label}
              </button>
            ))}
          </div>
          <label className="people-search admin-search">
            <input id="admin-q" placeholder="Buscar por nombre o IP" value={state.adminQuery} onChange={(e) => setState({ adminQuery: e.target.value })} />
            <Icon name="search" size={20} />
          </label>
        </div>
        <div className="admin-table">
          <div className="admin-row head">
            <div className="c-user">Usuario</div>
            <div className="c-activity">Última actividad</div>
            <div className="c-ip">IP</div>
            <div className="c-num">Mensajes</div>
            <div className="c-num">Multimedia</div>
            <div className="c-act" />
          </div>
          {list.length ? list.map((u) => <AdminRow key={u.id} user={u} />) : <div className="admin-empty">No hay usuarios que coincidan.</div>}
        </div>
      </div>
      {alerts.length === 0 && <AlertsPanel alerts={alerts} />}
      <DeployPanel />
      <div className="admin-section">
        <div className="admin-section-head">
          <h3>IP bloqueadas — {bans.length}</h3>
        </div>
        {bans.length ? (
          <div className="ban-list">
            {bans.map((ban) => (
              <div className="ban-row" key={ban.ip}>
                <code>{ban.ip}</code>
                <span>{ban.userId ? userIn(state, ban.userId).displayName : ''}</span>
                <span className="muted">{sinceText(ban.createdAt)}</span>
                <button className="btn secondary small" onClick={() => unbanIp(ban.ip)}>
                  Quitar
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">No hay ninguna IP bloqueada.</p>
        )}
      </div>
    </div>
  );
}

export function AdminView() {
  useEffect(() => {
    void loadAdmin();
  }, []);
  return (
    <>
      <header className="chat-header">
        <MobileMenuButton />
        <div className="title">
          <Icon name="shield" />
          <h1>Administración</h1>
        </div>
        <div className="divider hide-mobile" />
        <div className="topic hide-mobile">Usuarios, alertas, despliegue y bloqueos</div>
        <div className="tools">
          <button className="tool" data-tip="Actualizar" data-tip-pos="bottom" onClick={() => loadAdmin()}>
            <Icon name="refresh" />
          </button>
        </div>
      </header>
      <div className="admin-view thin-scroll" id="admin-view">
        <AdminBody />
      </div>
    </>
  );
}
