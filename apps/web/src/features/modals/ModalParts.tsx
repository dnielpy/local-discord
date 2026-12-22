import type { ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { closeLayer } from '../../controllers/ui';

export function ModalHead({ title, sub, close = true, center }: { title: ReactNode; sub?: ReactNode; close?: boolean; center?: boolean }) {
  return (
    <div className="modal-head" style={center ? { textAlign: 'center' } : undefined}>
      <h2>{title}</h2>
      {sub !== undefined && <p>{sub}</p>}
      {close && (
        <button className="x" onClick={closeLayer}>
          <Icon name="x" />
        </button>
      )}
    </div>
  );
}

export function CancelButton() {
  return (
    <button className="btn ghost" onClick={closeLayer}>
      Cancelar
    </button>
  );
}
