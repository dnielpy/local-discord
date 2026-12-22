import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { loadOlder, markRead } from '../../controllers/chat';
import { dayFmt, sameDay } from '../../lib/format';
import { takeScrollIntent } from '../../lib/scrollIntent';
import { getState, useApp } from '../../store/appStore';
import { isUnreadIn } from '../../store/selectors';
import type { View } from '../../types';
import { MessageItem } from './MessageItem';
import { Welcome } from './Welcome';

const SKELETON = Array.from({ length: 8 }, (_, i) => i);

function Skeleton() {
  return (
    <div style={{ padding: 16 }}>
      {SKELETON.map((i) => (
        <div key={i} style={{ display: 'flex', gap: 16, margin: '22px 0', opacity: 0.5 - i * 0.05 }}>
          <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'var(--bg-accent)', flexShrink: 0 }} />
          <div style={{ flex: 1 }}>
            <div style={{ width: 80 + ((i * 37) % 90), height: 14, borderRadius: 7, background: 'var(--bg-accent)', marginBottom: 10 }} />
            <div style={{ width: `${40 + ((i * 23) % 50)}%`, height: 12, borderRadius: 6, background: 'var(--bg-mod-selected)' }} />
          </div>
        </div>
      ))}
    </div>
  );
}

const distanceFromBottom = (el: HTMLElement) => el.scrollHeight - el.scrollTop - el.clientHeight;

export function MessageList({ conversationKey, view }: { conversationKey: string; view: View }) {
  const box = useApp((s) => s.boxes[conversationKey]);
  const meId = useApp((s) => s.me!.id);
  const dividerId = useApp((s) => s.newDividerId);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const fromBottom = useRef(0);
  const listHeight = useRef(0);
  const [showJump, setShowJump] = useState(false);

  const remember = () => {
    const el = scroller.current;
    if (!el) return;
    atBottom.current = distanceFromBottom(el) < 40;
    fromBottom.current = el.scrollHeight - el.scrollTop;
    listHeight.current = el.clientHeight;
    setShowJump(!atBottom.current && distanceFromBottom(el) > 1200);
  };

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const intent = takeScrollIntent();
    if (intent === 'stick' || atBottom.current) el.scrollTop = el.scrollHeight;
    else if (intent === 'preserve') el.scrollTop = el.scrollHeight - fromBottom.current;
    remember();
  });

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onLoad = (e: Event) => {
      if ((e.target as HTMLElement).tagName === 'IMG' && atBottom.current) el.scrollTop = el.scrollHeight;
    };
    el.addEventListener('load', onLoad, true);
    return () => el.removeEventListener('load', onLoad, true);
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (el.clientHeight === listHeight.current) return;
      const hiddenBelow = fromBottom.current - listHeight.current;
      el.scrollTop = atBottom.current ? el.scrollHeight : el.scrollHeight - el.clientHeight - hiddenBelow;
      remember();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const onScroll = () => {
    const el = scroller.current!;
    if (el.clientHeight !== listHeight.current) return;
    if (el.scrollTop < 300) void loadOlder();
    remember();
    if (atBottom.current && isUnreadIn(getState(), conversationKey) && !document.hidden) markRead(conversationKey);
  };

  let content;
  if (!box || (box.loading && !box.list.length)) content = <Skeleton />;
  else {
    let dividerPlaced = false;
    content = (
      <>
        {box.hasMore ? <div className="load-more">Cargando mensajes…</div> : <Welcome view={view} />}
        {box.list.map((message, i) => {
          const prev = i > 0 ? box.list[i - 1] : null;
          const date = new Date(message.createdAt);
          let forceStart = false;
          const newDay = !prev || !sameDay(new Date(prev.createdAt), date);
          if (newDay) forceStart = true;
          const showDivider =
            !dividerPlaced && dividerId != null && !message.pending && Number(message.id) > dividerId && message.authorId !== meId;
          if (showDivider) {
            dividerPlaced = true;
            forceStart = true;
          }
          return (
            <Fragment key={message.nonce ?? message.id}>
              {newDay && (
                <div className="date-divider">
                  <span>{dayFmt.format(date)}</span>
                </div>
              )}
              {showDivider && (
                <div className="new-divider">
                  <span>Nuevos</span>
                </div>
              )}
              <MessageItem message={message} prev={prev} forceStart={forceStart} />
            </Fragment>
          );
        })}
      </>
    );
  }

  return (
    <>
      <div className="messages" id="messages" ref={scroller} onScroll={onScroll}>
        <div className="messages-inner" id="messages-inner">
          {content}
        </div>
      </div>
      {showJump && (
        <div
          id="jump-bar"
          className="new-bar"
          style={{ top: 'auto', bottom: 76, borderRadius: 8 }}
          onClick={() => {
            const el = scroller.current!;
            el.scrollTop = el.scrollHeight;
          }}
        >
          <span>Estás viendo mensajes antiguos</span>
          <span>Ir al presente</span>
        </div>
      )}
    </>
  );
}
