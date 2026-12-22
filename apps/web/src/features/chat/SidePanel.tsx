import { Icon } from '../../components/Icon';
import { closePanel, jumpTo } from '../../controllers/chat';
import { useApp } from '../../store/appStore';
import type { Message } from '../../types';
import { MessageItem } from './MessageItem';

function Results({ messages, empty }: { messages: Message[]; empty: string }) {
  if (!messages.length) return <div className="empty">{empty}</div>;
  return (
    <>
      {messages.map((message) => (
        <div
          className="result"
          key={message.id}
          onClick={() => {
            closePanel();
            jumpTo(message.id);
          }}
        >
          <MessageItem message={message} prev={null} forceStart preview />
        </div>
      ))}
    </>
  );
}

export function SidePanel() {
  const panel = useApp((s) => s.panel);
  if (!panel) return null;
  let title: string;
  let body;
  if (panel.kind === 'pins') {
    title = 'Mensajes fijados';
    body = panel.messages ? (
      <Results
        messages={panel.messages}
        empty="Este canal no tiene mensajes fijados. Pasa el ratón por un mensaje, pulsa los tres puntos y elige «Fijar mensaje»."
      />
    ) : (
      <div className="empty">Cargando…</div>
    );
  } else {
    title = panel.messages ? `${panel.messages.length} resultado${panel.messages.length === 1 ? '' : 's'}` : `Resultados para «${panel.q}»`;
    body = panel.messages ? (
      <Results messages={panel.messages} empty="No encontramos nada. Prueba con otras palabras." />
    ) : (
      <div className="empty">Buscando…</div>
    );
  }
  return (
    <div className="side-panel" id="side-panel">
      <div className="head">
        <Icon name={panel.kind === 'pins' ? 'pin' : 'search'} size={20} />
        <span style={{ flex: 1 }}>{title}</span>
        <button className="icon-btn" onClick={closePanel}>
          <Icon name="x" size={20} />
        </button>
      </div>
      <div className="list thin-scroll">{body}</div>
    </div>
  );
}
