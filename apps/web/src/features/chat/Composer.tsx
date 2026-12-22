import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { addUploads, removeUpload, sendMessage, startEdit } from '../../controllers/chat';
import { isTouch } from '../../lib/media';
import { socket } from '../../services/socket';
import { getState, setState, useApp } from '../../store/appStore';
import { channelById, groupNameIn, statusIn, userIn } from '../../store/selectors';
import type { User, View } from '../../types';
import { openEmojiPicker } from '../menus/EmojiPicker';
import { autosize, insertIntoComposer, setDraft } from './composerBridge';

interface Suggestion {
  user?: User;
  label: string;
  hint: string;
  insert: string;
}

interface AutocompleteState {
  items: Suggestion[];
  selected: number;
  start: number;
}

let lastTypingSent = 0;

function useTypingNames(conversationKey: string) {
  return useApp((s) => (s.typing[conversationKey] ?? []).map((id) => userIn(s, id).displayName).join('\u0000'));
}

function Typing({ conversationKey }: { conversationKey: string }) {
  const joined = useTypingNames(conversationKey);
  const names = joined ? joined.split('\u0000') : [];
  if (!names.length) return <div className="typing" id="typing" />;
  const b = (name: string) => <b key={name}>{name}</b>;
  let text;
  if (names.length === 1) text = <>{b(names[0])} está escribiendo…</>;
  else if (names.length === 2) text = <>{b(names[0])} y {b(names[1])} están escribiendo…</>;
  else if (names.length === 3) text = <>{b(names[0])}, {b(names[1])} y {b(names[2])} están escribiendo…</>;
  else text = 'Varias personas están escribiendo…';
  return (
    <div className="typing" id="typing">
      <span className="typing-dots">
        <i />
        <i />
        <i />
      </span>
      <span>{text}</span>
    </div>
  );
}

function placeholderFor(view: View): string {
  const state = getState();
  if (view.kind === 'channel') return `Enviar mensaje a #${channelById(view.id)?.name || ''}`;
  if (view.kind === 'dm') return `Enviar mensaje a @${userIn(state, view.userId).displayName}`;
  if (view.kind === 'group') return `Enviar mensaje a ${groupNameIn(state, state.groups[view.id])}`;
  return '';
}

export function Composer({ conversationKey, view }: { conversationKey: string; view: View }) {
  const draft = useApp((s) => s.drafts[conversationKey] ?? '');
  const replyTo = useApp((s) => s.replyTo);
  const replyAuthor = useApp((s) => {
    const message = s.replyTo ? s.boxes[conversationKey]?.list.find((m) => m.id === s.replyTo) : undefined;
    return message ? userIn(s, message.authorId).displayName : null;
  });
  const uploads = useApp((s) => s.uploads);
  useApp((s) => s.users);
  const [autocomplete, setAutocomplete] = useState<AutocompleteState | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const hasUploads = uploads.some((u) => u.key === conversationKey);

  useLayoutEffect(() => {
    if (textarea.current) autosize(textarea.current);
  }, [draft]);

  const refreshAutocomplete = (el: HTMLTextAreaElement) => {
    const before = el.value.slice(0, el.selectionStart);
    const match = before.match(/(^|\s)@([a-z0-9_.]{0,32})$/i);
    if (!match) {
      setAutocomplete(null);
      return;
    }
    const q = match[2].toLowerCase();
    const state = getState();
    const offline = (id: number) => (statusIn(state, id) === 'offline' ? 1 : 0);
    const items: Suggestion[] = Object.values(state.users)
      .filter((u) => u.username.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q))
      .sort((a, b) => offline(a.id) - offline(b.id) || a.displayName.localeCompare(b.displayName, 'es'))
      .slice(0, 8)
      .map((u) => ({ user: u, label: u.displayName, hint: u.username, insert: `@${u.username}` }));
    if (view.kind === 'channel' && 'everyone'.startsWith(q)) items.push({ label: '@everyone', hint: 'Notificar a todos', insert: '@everyone' });
    setAutocomplete({ items, selected: 0, start: before.length - match[2].length - 1 });
  };

  const applyAutocomplete = (index: number) => {
    const el = textarea.current;
    const item = autocomplete?.items[index];
    if (!el || !autocomplete || !item) return;
    const caret = el.selectionStart;
    const next = `${draft.slice(0, autocomplete.start)}${item.insert} ${draft.slice(caret)}`;
    const position = autocomplete.start + item.insert.length + 1;
    setDraft(conversationKey, next);
    setAutocomplete(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(position, position);
    });
  };

  const send = () => {
    void sendMessage(draft);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (autocomplete && autocomplete.items.length) {
      const count = autocomplete.items.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setAutocomplete({ ...autocomplete, selected: (autocomplete.selected + (e.key === 'ArrowDown' ? 1 : -1) + count) % count });
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        applyAutocomplete(autocomplete.selected);
        return;
      }
      if (e.key === 'Escape') {
        setAutocomplete(null);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !isTouch()) {
      e.preventDefault();
      send();
    } else if (e.key === 'Escape' && replyTo) {
      setState({ replyTo: null });
    } else if (e.key === 'ArrowUp' && !draft) {
      const state = getState();
      const last = state.boxes[conversationKey]?.list.filter((m) => m.authorId === state.me!.id && !m.pending).at(-1);
      if (last) {
        e.preventDefault();
        startEdit(Number(last.id));
      }
    }
  };

  return (
    <form
      className="composer-wrap"
      id="composer-form"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        send();
        if (isTouch()) textarea.current?.focus();
      }}
    >
      <div id="composer-extra">
        {replyTo && replyAuthor && (
          <div className="composer-bar">
            <span>
              Respondiendo a <b>{replyAuthor}</b>
            </span>
            <button type="button" className="close" onClick={() => setState({ replyTo: null })}>
              <Icon name="x" size={12} />
            </button>
          </div>
        )}
        {autocomplete && autocomplete.items.length > 0 && (
          <div className="autocomplete">
            <h5>Miembros</h5>
            {autocomplete.items.map((item, i) => (
              <div
                key={item.insert}
                className={`opt ${i === autocomplete.selected ? 'sel' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  applyAutocomplete(i);
                }}
              >
                {item.user ? <Avatar user={item.user} size={24} status /> : <span style={{ width: 24, textAlign: 'center' }}>@</span>}
                <span className="n">{item.label}</span>
                <span className="u">{item.hint}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className={`composer ${replyTo ? 'with-bar' : ''}`} id="composer">
        <div id="composer-uploads">
          {uploads.length > 0 && (
            <div className="composer-uploads">
              {uploads.map((upload) => (
                <div className="upload-card" key={upload.id}>
                  <div className="thumb">
                    <img src={upload.preview} alt="" />
                  </div>
                  <div className="fname">{upload.file.name}</div>
                  {!upload.done && (
                    <div className="progress">
                      <i style={{ width: `${Math.round(upload.progress * 100)}%` }} />
                    </div>
                  )}
                  <div className="tools">
                    <button type="button" data-tip="Quitar archivo" onClick={() => removeUpload(upload.id)}>
                      <Icon name="trash" size={20} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="composer-row">
          <button type="button" className="composer-attach" data-tip="Subir imagen" onClick={() => fileInput.current?.click()}>
            <Icon name="plusCircle" />
          </button>
          <div className="composer-input">
            <textarea
              id="composer-input"
              rows={1}
              maxLength={4000}
              ref={textarea}
              placeholder={placeholderFor(view)}
              value={draft}
              onChange={(e) => {
                setDraft(conversationKey, e.target.value);
                refreshAutocomplete(e.target);
                if (e.target.value.trim() && Date.now() - lastTypingSent > 3500) {
                  lastTypingSent = Date.now();
                  socket.send({ type: 'typing', channel: conversationKey });
                }
              }}
              onKeyDown={onKeyDown}
              onPaste={(e) => {
                const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
                if (files.length) {
                  e.preventDefault();
                  void addUploads(files);
                }
              }}
              onBlur={() => setTimeout(() => setAutocomplete(null), 150)}
            />
          </div>
          <div className="composer-buttons">
            <button
              type="button"
              className="emoji-btn"
              data-tip="Seleccionar emoji"
              onClick={(e) => openEmojiPicker(e.currentTarget, (emoji) => insertIntoComposer(emoji))}
            >
              <span className="emoji-face">😀</span>
            </button>
            <button
              type="submit"
              className={`send-btn ${draft.trim() || hasUploads ? 'ready' : ''}`}
              id="send-btn"
              data-tip="Enviar"
              aria-label="Enviar mensaje"
              onMouseDown={(e) => e.preventDefault()}
            >
              <Icon name="send" size={20} />
            </button>
          </div>
        </div>
      </div>
      <Typing conversationKey={conversationKey} />
      <input
        type="file"
        id="file-input"
        accept="image/*"
        multiple
        hidden
        ref={fileInput}
        onChange={(e) => {
          void addUploads([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
    </form>
  );
}
