import { useState } from 'react';
import { Icon } from '../../components/Icon';

const TIPS = [
  'Escribe @ para mencionar a alguien de la red.',
  'Pega una imagen con Ctrl+V para enviarla al instante.',
  'Pulsa la flecha arriba en un mensaje vacío para editar el último tuyo.',
  'Rodea un texto con || para ocultarlo como spoiler.',
  'Haz clic derecho en un mensaje para ver más opciones.',
];

export function LoadingScreen() {
  const [tip] = useState(() => TIPS[Math.floor(Math.random() * TIPS.length)]);
  return (
    <div className="loading-screen">
      <img src="/logo.svg" alt="" />
      <div className="tip-title">¿Sabías que…?</div>
      <div className="tip">{tip}</div>
    </div>
  );
}

export function BannedScreen() {
  return (
    <div className="banned-screen">
      <div className="card">
        <Icon name="ban" size={56} />
        <h1>Acceso bloqueado</h1>
        <p>Un administrador de Charla ha bloqueado esta cuenta o esta conexión. Si crees que es un error, habla con él.</p>
      </div>
    </div>
  );
}
