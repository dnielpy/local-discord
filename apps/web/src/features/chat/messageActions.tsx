import { deleteMessage, findMessage } from '../../controllers/chat';
import { closeLayer, openModal } from '../../controllers/ui';
import { CancelButton, ModalHead } from '../modals/ModalParts';
import { MessageItem } from './MessageItem';

export function confirmDelete(id: number, skip = false) {
  const message = findMessage(id);
  if (!message) return;
  const run = () => {
    closeLayer();
    void deleteMessage(id);
  };
  if (skip) return run();
  openModal(
    <>
      <ModalHead title="Eliminar mensaje" sub="¿Seguro que quieres eliminar este mensaje?" close={false} />
      <div className="modal-body">
        <div className="preview-msg">
          <MessageItem message={message} prev={null} forceStart preview />
        </div>
        <p style={{ margin: '16px 0 0', fontSize: 12, color: 'var(--green)', fontWeight: 700, textTransform: 'uppercase' }}>
          Consejo:{' '}
          <span style={{ textTransform: 'none', fontWeight: 400, color: 'var(--text-normal)' }}>
            mantén pulsado Mayús al hacer clic en eliminar para saltarte esta confirmación.
          </span>
        </p>
      </div>
      <div className="modal-foot">
        <CancelButton />
        <button className="btn danger" autoFocus onClick={run}>
          Eliminar
        </button>
      </div>
    </>,
  );
}
