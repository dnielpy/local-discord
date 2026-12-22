import { memo, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { isOnlyEmoji, QUICK_REACTIONS } from '../../assets/emoji';
import { Avatar } from '../../components/Avatar';
import { ICON_PATHS } from '../../assets/iconPaths';
import { Icon } from '../../components/Icon';
import { useMarkdown } from '../../components/Markdown';
import { escapeHtml } from '../../lib/markdown';
import { cancelEdit, closePanel, jumpTo, mentionsMe, saveEdit, startEdit, startReply, toggleReaction } from '../../controllers/chat';
import { openLightbox } from '../../controllers/ui';
import { fmtSize, fullStamp, plainPreview, stamp, timeFmt } from '../../lib/format';
import { setState, useApp } from '../../store/appStore';
import { GHOST, userIn } from '../../store/selectors';
import type { Message } from '../../types';
import { openEmojiPicker } from '../menus/EmojiPicker';
import { messageMenu } from '../menus/menus';
import { openProfile } from '../profile/Profile';
import { autosize } from './composerBridge';
import { confirmDelete } from './messageActions';

interface MessageItemProps {
  message: Message;
  prev: Message | null;
  forceStart?: boolean;
  preview?: boolean;
}

const GROUP_WINDOW = 7 * 60 * 1000;
const IMAGE_URL = /\.(png|jpe?g|gif|webp|avif)$/i;

function isImageAttachment(url: string) {
  return IMAGE_URL.test(url);
}

function EditBox({ message }: { message: Message }) {
  const [value, setValue] = useState(message.content);
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const textarea = ref.current!;
    autosize(textarea);
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    document.getElementById(`m-${message.id}`)?.scrollIntoView({ block: 'nearest' });
  }, [message.id]);
  const id = Number(message.id);
  const save = async () => {
    if ((await saveEdit(id, value)) === 'empty') confirmDelete(id);
  };
  return (
    <div className="msg-edit">
      <div className="box">
        <textarea
          id={`edit-${message.id}`}
          rows={1}
          ref={ref}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            autosize(e.target);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              cancelEdit();
            } else if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void save();
            }
          }}
        />
      </div>
      <div className="help">
        escape para{' '}
        <button type="button" onClick={cancelEdit}>
          cancelar
        </button>{' '}
        • intro para{' '}
        <button type="button" onClick={save}>
          guardar
        </button>
      </div>
    </div>
  );
}

function MessageContent({ message, jumbo, seenLabel }: { message: Message; jumbo: boolean; seenLabel: string }) {
  const html = useMarkdown(jumbo ? '' : message.content);
  const edited = message.editedAt
    ? `<span class="edited" title="${escapeHtml(fullStamp(message.editedAt))}">(editado)</span>`
    : '';
  const body = jumbo ? `<span class="emoji-char">${escapeHtml(message.content.trim())}</span>` : html;
  return <div className={`msg-content ${jumbo ? 'jumbo' : ''}`} dangerouslySetInnerHTML={{ __html: body + edited + seenMarkHtml(seenLabel) }} />;
}

const NO_READS: Record<number, number> = {};

function useSeenLabel(message: Message, meId: number, enabled: boolean): string {
  const reads = useApp((s) => s.reads[message.channel] ?? NO_READS);
  const users = useApp((s) => s.users);
  if (!enabled) return '';
  const id = Number(message.id);
  const names = Object.entries(reads)
    .filter(([userId, readId]) => Number(userId) !== meId && readId >= id)
    .map(([userId]) => users[Number(userId)]?.displayName)
    .filter(Boolean);
  return names.length ? `Visto por ${names.join(', ')}` : '';
}

const seenMarkHtml = (label: string) =>
  label ? `<span class="msg-seen" data-tip="${escapeHtml(label)}">${eyeSvg}</span>` : '';

const eyeSvg = `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS.eye}</svg>`;

function MessageItemView({ message, prev, forceStart, preview }: MessageItemProps) {
  const author = useApp((s) => userIn(s, message.authorId));
  const meId = useApp((s) => s.me!.id);
  const editing = useApp((s) => !preview && s.editing === message.id);
  const menuOpen = useApp((s) => !preview && s.menuOpenFor === message.id);
  const users = useApp((s) => s.users);
  const start =
    forceStart || !prev || prev.authorId !== message.authorId || message.createdAt - prev.createdAt > GROUP_WINDOW || !!message.replyTo;
  const mine = message.authorId === meId;
  const seenLabel = useSeenLabel(message, meId, mine && !message.pending && !preview);
  const id = Number(message.id);
  const cls = [
    'msg',
    start ? 'start' : '',
    mentionsMe(message) ? 'mentioned' : '',
    message.pending ? 'pending' : '',
    message.failed ? 'failed' : '',
    message.replyTo ? 'has-reply' : '',
    menuOpen ? 'menu-open' : '',
  ].join(' ');
  const profile = (userId: number) => (e: MouseEvent) => {
    e.stopPropagation();
    openProfile(userId, e.currentTarget);
  };
  const reply = message.replyTo;
  const lookup = (uid: number) => users[uid] ?? { ...GHOST, id: uid };
  const replyAuthor = reply && !reply.deleted ? lookup(reply.authorId ?? 0) : null;
  let attachment = null;
  if (message.attachment && !isImageAttachment(message.attachment.url)) {
    const a = message.attachment;
    attachment = (
      <a className="msg-file" href={a.url} download={a.name}>
        <Icon name="upload" className="msg-file-icon" />
        <span className="msg-file-info">
          <span className="msg-file-name">{a.name}</span>
          {!!a.size && <span className="msg-file-size">{fmtSize(a.size)}</span>}
        </span>
      </a>
    );
  } else if (message.attachment) {
    const a = message.attachment;
    const scale = Math.min(1, 400 / (a.width || 400), 350 / (a.height || 300));
    const width = Math.round((a.width || 400) * scale);
    const height = Math.round((a.height || 300) * scale);
    attachment = (
      <a
        className="msg-attachment"
        href={a.url}
        style={{ width, maxWidth: '100%' }}
        onClick={(e) => {
          e.preventDefault();
          openLightbox(a.url, a.name);
        }}
      >
        <img src={a.url} alt={a.name} width={width} height={height} data-fix="" />
      </a>
    );
  }
  const pickReaction = (e: MouseEvent) => {
    if (preview) return;
    setState({ menuOpenFor: message.id });
    openEmojiPicker(e.currentTarget, (emoji) => toggleReaction(id, emoji), 'left');
  };
  const jumbo = !!message.content && isOnlyEmoji(message.content);
  return (
    <div className={cls} data-id={message.id} id={preview ? undefined : `m-${message.id}`}>
      {reply &&
        (reply.deleted || !replyAuthor ? (
          <div className="msg-reply">
            <span className="rtext">
              <i>El mensaje original fue eliminado</i>
            </span>
          </div>
        ) : (
          <div className="msg-reply">
            <Avatar user={replyAuthor} size={16} />
            <span className="rname" onClick={profile(replyAuthor.id)}>
              @{replyAuthor.displayName}
            </span>
            <span
              className="rtext"
              onClick={(e) => {
                e.stopPropagation();
                closePanel();
                jumpTo(reply.id);
              }}
            >
              {reply.content ? (
                plainPreview(reply.content).slice(0, 120)
              ) : reply.hasAttachment ? (
                <>
                  <i>Haz clic para ver el archivo adjunto</i> <Icon name="image" size={14} style={{ verticalAlign: '-2px' }} />
                </>
              ) : null}
            </span>
          </div>
        ))}
      {start ? (
        <>
          <div className="msg-avatar" onClick={profile(author.id)}>
            <Avatar user={author} size={40} />
          </div>
          <h3 className="msg-header">
            <span className="msg-name" onClick={profile(author.id)}>
              {author.displayName}
            </span>
            <time className="msg-time" title={fullStamp(message.createdAt)}>
              {stamp(message.createdAt)}
            </time>
            {message.pinned && (
              <span className="pinned-mark" data-tip="Fijado">
                <Icon name="pin" size={14} />
              </span>
            )}
          </h3>
        </>
      ) : (
        <time className="msg-side-time" title={fullStamp(message.createdAt)}>
          {timeFmt.format(new Date(message.createdAt))}
        </time>
      )}
      {editing ? (
        <EditBox message={message} />
      ) : (
        message.content && <MessageContent message={message} jumbo={jumbo} seenLabel={seenLabel} />
      )}
      {attachment}
      {seenLabel && !message.content && <span className="msg-seen-row" dangerouslySetInnerHTML={{ __html: seenMarkHtml(seenLabel) }} />}
      {message.reactions.length > 0 && (
        <div className="msg-reactions">
          {message.reactions.map((r) => (
            <button
              key={r.emoji}
              className={`reaction ${r.users.includes(meId) ? 'me' : ''}`}
              data-tip={`${r.users.map((uid) => lookup(uid).displayName).join(', ')} reaccionó con ${r.emoji}`}
              onClick={() => !preview && toggleReaction(id, r.emoji)}
            >
              <span>{r.emoji}</span>
              <span className="count">{r.users.length}</span>
            </button>
          ))}
          <button className="reaction add" data-tip="Añadir reacción" onClick={pickReaction}>
            <Icon name="reactAdd" size={18} />
          </button>
        </div>
      )}
      {!message.pending && !preview && (
        <div className="msg-toolbar">
          {QUICK_REACTIONS.map((emoji) => (
            <button key={emoji} className="quick" data-tip={`Reaccionar con ${emoji}`} onClick={() => toggleReaction(id, emoji)}>
              {emoji}
            </button>
          ))}
          <button data-tip="Añadir reacción" onClick={pickReaction}>
            <Icon name="reactAdd" size={20} />
          </button>
          {mine && (
            <button data-tip="Editar" onClick={() => startEdit(id)}>
              <Icon name="pencil" size={20} />
            </button>
          )}
          <button data-tip="Responder" onClick={() => startReply(id)}>
            <Icon name="reply" size={20} />
          </button>
          <button data-tip="Más" onClick={(e) => messageMenu(message.id, e.currentTarget, 'left')}>
            <Icon name="more" size={20} />
          </button>
        </div>
      )}
    </div>
  );
}

export const MessageItem = memo(MessageItemView);
