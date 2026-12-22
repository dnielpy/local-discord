import { useState } from 'react';
import { Icon } from '../../components/Icon';
import { createChannel, deleteChannel, updateChannel } from '../../controllers/directory';
import { openModal, toast } from '../../controllers/ui';
import { errorMessage } from '../../lib/api';
import { channelById } from '../../store/selectors';
import { CancelButton, ModalHead } from './ModalParts';

function CreateChannelModal({ initialKind }: { initialKind: 'text' | 'voice' }) {
  const [kind, setKind] = useState(initialKind);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await createChannel(name.trim(), kind);
    } catch (err) {
      setBusy(false);
      toast(errorMessage(err), 'error');
    }
  };
  const onName = (value: string) => setName(kind === 'text' ? value.toLowerCase().replace(/\s/g, '-') : value);
  const card = (type: 'text' | 'voice', title: string, text: string) => (
    <button type="button" className={`type-card ${kind === type ? 'sel' : ''}`} onClick={() => setKind(type)}>
      <Icon name={type === 'text' ? 'hash' : 'speaker'} size={24} />
      <span>
        <b>{title}</b>
        <small>{text}</small>
      </span>
      <i className="radio" />
    </button>
  );
  return (
    <>
      <ModalHead title="Crear canal" sub={kind === 'text' ? 'en Canales de texto' : 'en Canales de voz'} />
      <div className="modal-body">
        <div className="field">
          <label>Tipo de canal</label>
          <div className="type-cards">
            {card('text', 'Texto', 'Envía mensajes, imágenes, emojis, opiniones y chistes.')}
            {card('voice', 'Voz', 'Pasad el rato juntos con voz y vídeo.')}
          </div>
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="cc-name">Nombre del canal</label>
          <div className="prefixed">
            <span id="cc-prefix">
              <Icon name={kind === 'text' ? 'hash' : 'speaker'} size={18} />
            </span>
            <input
              className="input"
              id="cc-name"
              maxLength={50}
              autoFocus
              autoComplete="off"
              placeholder={kind === 'text' ? 'nuevo-canal' : 'Nuevo canal'}
              value={name}
              onChange={(e) => onName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && go()}
            />
          </div>
        </div>
      </div>
      <div className="modal-foot">
        <CancelButton />
        <button className="btn" disabled={!name.trim() || busy} onClick={go}>
          Crear canal
        </button>
      </div>
    </>
  );
}

export const openCreateChannel = (kind: 'text' | 'voice' = 'text') => openModal(<CreateChannelModal initialKind={kind} />);

function DeleteChannelModal({ id }: { id: number }) {
  const channel = channelById(id);
  if (!channel) return null;
  const run = async () => {
    try {
      await deleteChannel(id);
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };
  return (
    <>
      <ModalHead
        title="Eliminar canal"
        close={false}
        sub={
          <>
            ¿Seguro que quieres eliminar{' '}
            <b>
              {channel.kind === 'text' ? '#' : ''}
              {channel.name}
            </b>
            ? {channel.kind === 'text' ? 'Se borrarán todos sus mensajes. ' : ''}No se puede deshacer.
          </>
        }
      />
      <div className="modal-foot">
        <CancelButton />
        <button className="btn danger" onClick={run}>
          Eliminar canal
        </button>
      </div>
    </>
  );
}

export const openDeleteChannel = (id: number) => openModal(<DeleteChannelModal id={id} />);

function EditChannelModal({ id }: { id: number }) {
  const channel = channelById(id);
  const [name, setName] = useState(channel?.name ?? '');
  const [topic, setTopic] = useState(channel?.topic ?? '');
  if (!channel) return null;
  const save = async () => {
    try {
      await updateChannel(id, channel.kind === 'text' ? { name, topic } : { name });
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };
  return (
    <>
      <ModalHead title="Editar canal" sub={`${channel.kind === 'text' ? '#' : ''}${channel.name}`} />
      <div className="modal-body">
        <div className="field">
          <label htmlFor="ec-name">Nombre del canal</label>
          <div className="prefixed">
            <span>
              <Icon name={channel.kind === 'text' ? 'hash' : 'speaker'} size={18} />
            </span>
            <input className="input" id="ec-name" maxLength={50} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        </div>
        {channel.kind === 'text' && (
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="ec-topic">Tema del canal</label>
            <textarea
              className="input"
              id="ec-topic"
              maxLength={1024}
              rows={3}
              placeholder="Cuéntale a la gente de qué va este canal"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            />
          </div>
        )}
      </div>
      <div className="modal-foot spread">
        <button className="btn danger" onClick={() => openDeleteChannel(id)}>
          <Icon name="trash" size={16} /> Eliminar canal
        </button>
        <div className="right">
          <CancelButton />
          <button className="btn" onClick={save}>
            Guardar
          </button>
        </div>
      </div>
    </>
  );
}

export function openEditChannel(id: number) {
  if (channelById(id)) openModal(<EditChannelModal id={id} />);
}
