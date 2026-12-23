import { useCallback, useEffect, useMemo, useState } from 'react';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Markdown } from '../../components/Markdown';
import { toast } from '../../controllers/ui';
import { api, errorMessage } from '../../lib/api';
import { fmtSize, fullStamp, sinceText } from '../../lib/format';
import { useApp } from '../../store/appStore';
import { userIn } from '../../store/selectors';
import type { Message } from '../../types';
import { MobileMenuButton } from '../chat/ChatHeader';

type ChatKind = 'channel' | 'group' | 'direct';

interface ChatSummary {
  conversation: string;
  kind: ChatKind;
  title: string;
  participants: number[];
  color: string | null;
  messageCount: number;
  lastAt: number;
}

interface ChatPage {
  messages: Message[];
  hasMore: boolean;
}

const FILTERS: { id: ChatKind | 'all'; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'direct', label: 'Directos' },
  { id: 'group', label: 'Grupos' },
  { id: 'channel', label: 'Canales' },
];

const KIND_ICON: Record<ChatKind, string> = { channel: 'hash', group: 'group', direct: 'chat' };

function ChatRow({ chat, active, onOpen }: { chat: ChatSummary; active: boolean; onOpen: () => void }) {
  const users = useApp((s) => s.users);
  const names = chat.participants.map((id) => users[id]?.displayName).filter(Boolean);
  return (
    <button className={`oversight-row ${active ? 'active' : ''}`} onClick={onOpen} data-conversation={chat.conversation}>
      <span className={`oversight-kind k-${chat.kind}`} style={chat.color ? { background: chat.color } : undefined}>
        <Icon name={KIND_ICON[chat.kind]} size={16} />
      </span>
      <span className="oversight-meta">
        <span className="oversight-title">{chat.title}</span>
        <span className="oversight-sub">
          {chat.kind === 'group' && names.length ? `${names.join(', ')} · ` : ''}
          {chat.messageCount} {chat.messageCount === 1 ? 'mensaje' : 'mensajes'} · {sinceText(chat.lastAt)}
        </span>
      </span>
    </button>
  );
}

function ReadOnlyMessage({ message }: { message: Message }) {
  const author = useApp((s) => userIn(s, message.authorId));
  const attachment = message.attachment;
  return (
    <div className="oversight-msg">
      <Avatar user={author} size={36} />
      <div className="oversight-msg-body">
        <div className="oversight-msg-head">
          <span className="oversight-author">{author.displayName}</span>
          <span className="oversight-time">{fullStamp(message.createdAt)}</span>
          {message.editedAt ? <span className="oversight-time">(editado)</span> : null}
        </div>
        {message.content && <Markdown text={message.content} className="oversight-text" block />}
        {attachment && (
          <a className="oversight-file" href={attachment.url} target="_blank" rel="noopener">
            <Icon name="upload" size={16} />
            {attachment.name}{attachment.size ? ` · ${fmtSize(attachment.size)}` : ''}
          </a>
        )}
      </div>
    </div>
  );
}

function Conversation({ chat }: { chat: ChatSummary }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(
    async (before?: number) => {
      setLoading(true);
      try {
        const query = before ? `?before=${before}` : '';
        const page = await api.get<ChatPage>(`/api/admin/chats/${encodeURIComponent(chat.conversation)}/messages${query}`);
        setMessages((current) => (before ? [...page.messages, ...current] : page.messages));
        setHasMore(page.hasMore);
      } catch (err) {
        toast(errorMessage(err), 'error');
      } finally {
        setLoading(false);
      }
    },
    [chat.conversation],
  );

  useEffect(() => {
    setMessages([]);
    void load();
  }, [load]);

  const oldest = messages[0]?.id;
  return (
    <section className="oversight-thread">
      <header className="oversight-thread-head">
        <Icon name={KIND_ICON[chat.kind]} size={20} />
        <h2>{chat.title}</h2>
        <span className="oversight-readonly">
          <Icon name="eye" size={14} /> Solo lectura
        </span>
      </header>
      <div className="oversight-messages thin-scroll" id="oversight-messages">
        {hasMore && (
          <button className="btn secondary oversight-more" disabled={loading} onClick={() => void load(Number(oldest))}>
            Cargar mensajes anteriores
          </button>
        )}
        {messages.map((message) => (
          <ReadOnlyMessage key={message.id} message={message} />
        ))}
        {!loading && !messages.length && <div className="oversight-empty">No hay mensajes.</div>}
      </div>
    </section>
  );
}

export function AllChatsView() {
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  const [filter, setFilter] = useState<ChatKind | 'all'>('all');
  const [query, setQuery] = useState('');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const users = useApp((s) => s.users);

  const refresh = useCallback(async () => {
    try {
      setChats((await api.get<{ chats: ChatSummary[] }>('/api/admin/chats')).chats);
    } catch (err) {
      toast(errorMessage(err), 'error');
      setChats([]);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (chats ?? []).filter((chat) => {
      if (filter !== 'all' && chat.kind !== filter) return false;
      if (!needle) return true;
      const people = chat.participants.map((id) => `${users[id]?.displayName ?? ''} ${users[id]?.username ?? ''}`).join(' ');
      return `${chat.title} ${people}`.toLowerCase().includes(needle);
    });
  }, [chats, filter, query, users]);

  const open = chats?.find((chat) => chat.conversation === openKey) ?? null;
  return (
    <>
      <header className="chat-header">
        <MobileMenuButton />
        <div className="title">
          <Icon name="eye" />
          <h1>Todos los chats</h1>
        </div>
        <div className="divider hide-mobile" />
        <div className="topic hide-mobile">Mensajes directos, grupos y canales de todos los usuarios</div>
        <div className="tools">
          <button className="tool" data-tip="Actualizar" data-tip-pos="bottom" onClick={() => void refresh()}>
            <Icon name="refresh" />
          </button>
        </div>
      </header>
      <div className={`oversight ${open ? 'has-open' : ''}`} id="all-chats">
        <aside className="oversight-list">
          <div className="oversight-search">
            <input className="input" placeholder="Buscar por nombre" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div className="oversight-filters">
            {FILTERS.map((item) => (
              <button key={item.id} className={`oversight-filter ${filter === item.id ? 'active' : ''}`} onClick={() => setFilter(item.id)}>
                {item.label}
              </button>
            ))}
          </div>
          <div className="oversight-rows thin-scroll">
            {chats === null && <div className="oversight-empty">Cargando…</div>}
            {chats !== null && !visible.length && <div className="oversight-empty">No hay conversaciones.</div>}
            {visible.map((chat) => (
              <ChatRow key={chat.conversation} chat={chat} active={chat.conversation === openKey} onOpen={() => setOpenKey(chat.conversation)} />
            ))}
          </div>
        </aside>
        {open ? (
          <div className="oversight-pane">
            <button className="oversight-back mobile-only" onClick={() => setOpenKey(null)}>
              <Icon name="back" size={16} /> Conversaciones
            </button>
            <Conversation key={open.conversation} chat={open} />
          </div>
        ) : (
          <div className="oversight-placeholder hide-mobile">
            <Icon name="eye" size={40} />
            <p>Elige una conversación para leerla.</p>
          </div>
        )}
      </div>
    </>
  );
}
