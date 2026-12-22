import { useState } from 'react';
import { Icon } from '../../components/Icon';
import { createChannel, deleteChannel, updateChannel } from '../../controllers/directory';
import { openModal, toast } from '../../controllers/ui';
import { errorMessage } from '../../lib/api';
import { CHANNEL_ICON } from '../../lib/channelKinds';
import { channelById } from '../../store/selectors';
import type { ChannelKind } from '../../types';
import { CancelButton, ModalHead } from './ModalParts';

const CATEGORY_LABEL: Record<ChannelKind, string> = { text: 'en Canales de texto', voice: 'en Canales de voz', video: 'en Canales de video' };

function CreateChannelModal({ initialKind }: { initialKind: ChannelKind }) {
  const [kind, setKind] = useState<ChannelKind>(initialKind);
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
  const card = (type: ChannelKind, title: string, text: string) => (
    <button type="button" className={`type-card ${kind === type ? 'sel' : ''}`} onClick={() => setKind(type)}>
      <Icon name={CHANNEL_ICON[type]} size={24} />
      <span>
        <b>{title}</b>
        <small>{text}</small>
      </span>
      <i className="radio" />
    </button>
  );
  return (
    <>
      <ModalHead title="Crear canal" sub={CATEGORY_LABEL[kind]} />
      <div className="modal-body">
        <div className="field">
          <label>Tipo de canal</label>
          <div className="type-cards">
            {card('text', 'Texto', 'Envía mensajes, imágenes, emojis, opiniones y chistes.')}
            {card('voice', 'Voz', 'Hablad juntos; la cámara es opcional.')}
            {card('video', 'Video', 'Entrad con la cámara encendida, como una videollamada.')}
          </div>
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label htmlFor="cc-name">Nombre del canal</label>
          <div className="prefixed">
            <span id="cc-prefix">
              <Icon name={CHANNEL_ICON[kind]} size={18} />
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

export const openCreateChannel = (kind: ChannelKind = 'text') => openModal(<CreateChannelModal initialKind={kind} />);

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
              <Icon name={CHANNEL_ICON[channel.kind]} size={18} />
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
