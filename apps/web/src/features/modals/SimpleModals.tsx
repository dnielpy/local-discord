import { useState } from 'react';
import { Icon } from '../../components/Icon';
import { openSearch } from '../../controllers/chat';
import { banUser, leaveGroup, renameGroup, updateMe } from '../../controllers/directory';
import { closeLayer, copyText, openModal } from '../../controllers/ui';
import { getState, useApp } from '../../store/appStore';
import { groupNameIn, userById } from '../../store/selectors';
import { CancelButton, ModalHead } from './ModalParts';

function CustomStatusModal() {
  const current = useApp((s) => s.me!.customStatus);
  const [value, setValue] = useState(current);
  const save = async (next: string) => {
    await updateMe({ customStatus: next });
    closeLayer();
  };
  return (
    <>
      <ModalHead title="Establecer un estado personalizado" />
      <div className="modal-body">
        <div className="field">
          <label>¿Qué estás haciendo?</label>
          <input
            className="input"
            id="cs-input"
            maxLength={128}
            autoFocus
            onFocus={(e) => e.target.select()}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save(value.trim())}
            placeholder="Jugando una LAN, comiendo, estudiando…"
          />
        </div>
      </div>
      <div className="modal-foot">
        <CancelButton />
        {current && (
          <button className="btn secondary" onClick={() => save('')}>
            Borrar estado
          </button>
        )}
        <button className="btn" onClick={() => save(value.trim())}>
          Guardar
        </button>
      </div>
    </>
  );
}

export const openCustomStatus = () => openModal(<CustomStatusModal />);

function InviteModal() {
  const link = `${location.origin}/`;
  const [copied, setCopied] = useState(false);
  return (
    <>
      <ModalHead title="Invita a tus amigos a Charla LAN" />
      <div className="modal-body">
        <div className="field" style={{ marginBottom: 8 }}>
          <label>Envía este enlace a alguien de la red</label>
          <div style={{ display: 'flex', gap: 8, background: 'var(--bg-tertiary)', borderRadius: 3, padding: 4 }}>
            <input className="input" readOnly value={link} id="invite-link" style={{ background: 'transparent' }} />
            <button
              className={`btn small ${copied ? 'success' : ''}`}
              onClick={() => {
                void copyText(link);
                setCopied(true);
              }}
            >
              {copied ? '¡Copiado!' : 'Copiar'}
            </button>
          </div>
        </div>
        <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0, lineHeight: '16px' }}>
          La primera vez el navegador avisará de que el certificado no es de confianza. Pulsa «Configuración avanzada» y luego
          «Continuar». Es necesario para que funcione el micrófono.
        </p>
      </div>
    </>
  );
}

export const openInvite = () => openModal(<InviteModal />);

function RenameGroupModal({ groupId }: { groupId: number }) {
  const group = useApp((s) => s.groups[groupId]);
  const placeholder = useApp((s) => (group ? groupNameIn(s, { ...group, name: '' }) : ''));
  const [value, setValue] = useState(group?.name ?? '');
  if (!group) return null;
  const go = () => renameGroup(groupId, value);
  return (
    <>
      <ModalHead title="Cambiar el nombre del grupo" />
      <div className="modal-body">
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="rg-name">Nombre del grupo</label>
          <input
            className="input"
            id="rg-name"
            maxLength={100}
            autoFocus
            onFocus={(e) => e.target.select()}
            value={value}
            placeholder={placeholder}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && go()}
          />
        </div>
      </div>
      <div className="modal-foot">
        <CancelButton />
        <button className="btn" onClick={go}>
          Guardar
        </button>
      </div>
    </>
  );
}

export function openRenameGroup(groupId: number) {
  if (getState().groups[groupId]) openModal(<RenameGroupModal groupId={groupId} />);
}

function LeaveGroupModal({ groupId }: { groupId: number }) {
  const group = useApp((s) => s.groups[groupId]);
  const name = useApp((s) => groupNameIn(s, group));
  if (!group) return null;
  return (
    <>
      <ModalHead
        title={`Salir de «${name}»`}
        close={false}
        sub={`¿Seguro que quieres salir? No podrás volver a menos que alguien del grupo te añada de nuevo.${
          group.members.length === 1 ? ' Eres la última persona, así que el grupo y sus mensajes se borrarán.' : ''
        }`}
      />
      <div className="modal-foot">
        <CancelButton />
        <button className="btn danger" onClick={() => leaveGroup(groupId)}>
          Salir del grupo
        </button>
      </div>
    </>
  );
}

export function openLeaveGroup(groupId: number) {
  if (getState().groups[groupId]) openModal(<LeaveGroupModal groupId={groupId} />);
}

function MobileSearchModal() {
  const [value, setValue] = useState('');
  const go = () => {
    closeLayer();
    void openSearch(value);
  };
  return (
    <>
      <ModalHead title="Buscar mensajes" />
      <div className="modal-body">
        <input
          className="input"
          id="ms-q"
          placeholder="¿Qué buscas?"
          enterKeyHint="search"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && go()}
        />
      </div>
      <div className="modal-foot">
        <CancelButton />
        <button className="btn" onClick={go}>
          Buscar
        </button>
      </div>
    </>
  );
}

export const openMobileSearch = () => openModal(<MobileSearchModal />);

function ConfirmBanModal({ userId }: { userId: number }) {
  const info = getState().admin?.users.find((u) => u.id === userId);
  const user = info ?? userById(userId);
  const ips = info ? [...new Set([info.registerIp, info.lastIp].filter((ip): ip is string => !!ip))] : [];
  return (
    <>
      <ModalHead
        title={`Banear a ${user.displayName}`}
        close={false}
        sub={
          <>
            Se cerrará su sesión y no podrá volver a entrar{' '}
            {ips.length ? (
              <>
                desde{' '}
                {ips.map((ip, i) => (
                  <span key={ip}>
                    {i > 0 && ' ni '}
                    <code>{ip}</code>
                  </span>
                ))}
              </>
            ) : (
              'desde sus IP conocidas'
            )}
            . Nadie podrá registrarse ni entrar desde esa conexión hasta que la desbloquees.
          </>
        }
      />
      <div className="modal-foot">
        <CancelButton />
        <button className="btn danger" onClick={() => banUser(userId, user.displayName)}>
          <Icon name="ban" size={16} /> Banear
        </button>
      </div>
    </>
  );
}

export const openConfirmBan = (userId: number) => openModal(<ConfirmBanModal userId={userId} />);
