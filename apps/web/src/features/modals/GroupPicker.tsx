import { useState } from 'react';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { addToGroup, createGroup } from '../../controllers/directory';
import { closeLayer, navigate, openModal, toast } from '../../controllers/ui';
import { errorMessage } from '../../lib/api';
import { isTouch } from '../../lib/media';
import { getState, useApp } from '../../store/appStore';
import { statusIn, userIn } from '../../store/selectors';
import { ModalHead } from './ModalParts';

const MAX_GROUP = 25;

function GroupPicker({ groupId, preselect }: { groupId: number | null; preselect: number[] }) {
  const state = useApp();
  const group = groupId ? state.groups[groupId] : null;
  const exclude = new Set(group ? group.members : [state.me!.id]);
  const limit = group ? MAX_GROUP - group.members.length : MAX_GROUP - 1;
  const [selected, setSelected] = useState<number[]>(() => preselect.filter((id) => !exclude.has(id)));
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const q = query.trim().toLowerCase();
  const offline = (id: number) => (statusIn(state, id) === 'offline' ? 1 : 0);
  const people = Object.values(state.users)
    .filter((u) => !exclude.has(u.id))
    .filter((u) => !q || u.displayName.toLowerCase().includes(q) || u.username.toLowerCase().includes(q))
    .sort((a, b) => offline(a.id) - offline(b.id) || a.displayName.localeCompare(b.displayName, 'es'));
  const left = limit - selected.length;
  const toggle = (id: number) => {
    if (selected.includes(id)) setSelected(selected.filter((x) => x !== id));
    else if (selected.length < limit) setSelected([...selected, id]);
    else toast('No caben más personas en el grupo.', 'error');
  };
  const go = async () => {
    if (!selected.length) return;
    setBusy(true);
    try {
      if (group) await addToGroup(group.id, selected);
      else if (selected.length === 1) {
        closeLayer();
        navigate({ kind: 'dm', userId: selected[0] });
      } else await createGroup(selected, name);
    } catch (err) {
      setBusy(false);
      toast(errorMessage(err), 'error');
    }
  };
  return (
    <>
      <ModalHead
        title={group ? 'Añadir amigos al grupo' : 'Seleccionar amigos'}
        sub={left > 0 ? `Puedes añadir ${left} ${left === 1 ? 'amigo' : 'amigos'} más.` : 'El grupo está completo.'}
      />
      <div className="modal-body picker">
        <div className="picker-search" id="gp-box">
          <div className="chips" id="gp-chips">
            {selected.map((id) => (
              <span className="chip" key={id} onClick={() => setSelected(selected.filter((x) => x !== id))}>
                {userIn(state, id).displayName}
                <Icon name="x" size={12} />
              </span>
            ))}
          </div>
          <input
            id="gp-q"
            placeholder="Escribe el nombre de un amigo"
            autoComplete="off"
            autoFocus={!isTouch()}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Backspace' && !query && selected.length) setSelected(selected.slice(0, -1));
            }}
          />
        </div>
        <div className="picker-list thin-scroll" id="gp-list">
          {people.length ? (
            people.map((u) => (
              <label
                key={u.id}
                className={`pick-row ${selected.includes(u.id) ? 'sel' : ''}`}
                onClick={(e) => {
                  e.preventDefault();
                  toggle(u.id);
                }}
              >
                <Avatar user={u} size={32} status ring="var(--bg-primary)" />
                <span className="names">
                  <span className="n">{u.displayName}</span>
                  <span className="u">{u.username}</span>
                </span>
                <span className="check">
                  <Icon name="check" size={16} />
                </span>
              </label>
            ))
          ) : (
            <div className="picker-empty">
              {Object.keys(state.users).length <= 1 ? 'Todavía no hay nadie más registrado.' : 'No hay nadie con ese nombre.'}
            </div>
          )}
        </div>
        {!group && (
          <div className="field" id="gp-name-field" hidden={selected.length < 2}>
            <label htmlFor="gp-name">Nombre del grupo (opcional)</label>
            <input
              className="input"
              id="gp-name"
              maxLength={100}
              placeholder="Por ejemplo: Los de la LAN"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
        )}
      </div>
      <div className="modal-foot">
        <button className="btn block" id="gp-go" disabled={!selected.length || busy} onClick={go}>
          {group ? 'Añadir' : selected.length > 1 ? 'Crear grupo' : 'Crear MD'}
        </button>
      </div>
    </>
  );
}

export function openGroupPicker(options: { groupId?: number | null; preselect?: number[] } = {}) {
  if (options.groupId && !getState().groups[options.groupId]) return;
  openModal(<GroupPicker groupId={options.groupId ?? null} preselect={options.preselect ?? []} />, {
    width: 460,
    cls: 'picker-modal',
  });
}
