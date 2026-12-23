import { api, errorMessage } from '../lib/api';
import { channelKey, dmKey, isPrivateKey, otherInDm, viewForKey } from '../lib/conversations';
import { fmtSize, plainPreview } from '../lib/format';
import { isAtBottom, requestScroll } from '../lib/scrollIntent';
import { load, save } from '../lib/storage';
import { socket } from '../services/socket';
import { sounds } from '../services/voice/sounds';
import { getState, setState, type MessageBox, type PendingUpload } from '../store/appStore';
import { channelById, currentKey, groupName, userById } from '../store/selectors';
import type { Inbox, Message } from '../types';
import { focusComposer, navigate, toast } from './ui';

const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
let uploadSeq = 0;
let nonceSeq = 0;
const uploadResults = new Map<number, { file: string }>();

function updateBox(key: string, update: (box: MessageBox) => MessageBox) {
  setState((s) => {
    const box = s.boxes[key];
    return box ? { boxes: { ...s.boxes, [key]: update(box) } } : {};
  });
}

function sortMessages(list: Message[]): Message[] {
  return [...list].sort(
    (a, b) =>
      (a.pending ? 1 : 0) - (b.pending ? 1 : 0) || (a.pending && b.pending ? 0 : Number(a.id) - Number(b.id)),
  );
}

function upsert(list: Message[], message: Message, nonce?: string | null): Message[] {
  const existing = list.findIndex((m) => m.id === message.id);
  if (existing >= 0) {
    const next = [...list];
    next[existing] = message;
    return nonce ? next.filter((m) => m.nonce !== nonce) : next;
  }
  if (nonce) {
    const temp = list.findIndex((m) => m.nonce === nonce);
    if (temp >= 0) {
      const next = [...list];
      next[temp] = message;
      return next;
    }
  }
  return sortMessages([...list, message]);
}

export function mentionsMe(message: Message): boolean {
  const me = getState().me;
  if (!me || message.authorId === me.id) return false;
  const pattern = new RegExp(`@(${me.username.replace(/[.]/g, '\\.')}|everyone|here|todos)(?![a-z0-9_.])`, 'i');
  return pattern.test(message.content) || message.replyTo?.authorId === me.id;
}

export function updateTitle() {
  const { dmUnread, mentions, view, groups } = getState();
  const total = [...Object.values(dmUnread), ...Object.values(mentions)].reduce((a, b) => a + b, 0);
  let place: string;
  if (view.kind === 'channel') place = `#${channelById(view.id)?.name || ''} | Charla`;
  else if (view.kind === 'dm') place = `@${userById(view.userId).displayName} | Charla`;
  else if (view.kind === 'voice') place = `${channelById(view.id)?.name || ''} | Charla`;
  else if (view.kind === 'group') place = `${groupName(groups[view.id])} | Charla`;
  else if (view.kind === 'admin') place = 'Administración | Charla';
  else if (view.kind === 'chats') place = 'Todos los chats | Charla';
  else place = 'Amigos | Charla';
  document.title = total ? `(${total}) ${place}` : place;
}

const reportedReads: Record<string, number> = {};

function reportRead(key: string) {
  const box = getState().boxes[key];
  const lastId = box?.list.filter((m) => !m.pending && typeof m.id === 'number').at(-1)?.id as number | undefined;
  if (!lastId || document.hidden || (reportedReads[key] ?? 0) >= lastId) return;
  reportedReads[key] = lastId;
  socket.send({ type: 'read', channel: key, messageId: lastId });
}

export function onReadReceipt(key: string, userId: number, messageId: number) {
  setState((s) => {
    const current = s.reads[key] ?? {};
    if ((current[userId] ?? 0) >= messageId) return {};
    return { reads: { ...s.reads, [key]: { ...current, [userId]: messageId } } };
  });
}

export function markRead(key: string, id?: number) {
  reportRead(key);
  const state = getState();
  const last = id || state.lastIds[key] || 0;
  const lastRead = { ...(state.lastRead ?? {}) };
  const mentions = { ...state.mentions };
  const dmUnread = { ...state.dmUnread };
  let changed = false;
  if ((lastRead[key] || 0) < last) {
    lastRead[key] = last;
    changed = true;
  }
  if (mentions[key]) {
    delete mentions[key];
    save('mentions', mentions);
    changed = true;
  }
  if (dmUnread[key]) {
    delete dmUnread[key];
    save('dmUnread', dmUnread);
    changed = true;
  }
  if (!changed) return;
  save('lastRead', lastRead);
  setState({ lastRead, mentions, dmUnread });
  updateTitle();
}

export async function loadInbox() {
  try {
    const data = await api.get<Inbox>('/api/dms');
    const { me, groups } = getState();
    if (!me) return;
    const local = load<string[]>('openDms', []);
    const entries = [
      ...data.dms.map((d) => ({ key: d.channel, at: d.lastAt })),
      ...Object.entries(data.groupActivity || {}).map(([key, at]) => ({ key, at })),
    ].sort((a, b) => b.at - a.at);
    const order = entries.map((e) => e.key);
    for (const key of local) if (!order.includes(key) && key.startsWith('d:')) order.push(key);
    const dmOrder = order.filter((key) => {
      if (key.startsWith('g:')) return !!groups[Number(key.slice(2))];
      const [, a, b] = key.split(':').map(Number);
      return a === me.id || b === me.id;
    });
    const lastIds = { ...data.lastIds };
    for (const d of data.dms) lastIds[d.channel] = d.lastId;
    let lastRead = getState().lastRead;
    if (!lastRead) {
      lastRead = { ...lastIds };
      save('lastRead', lastRead);
    }
    setState({ dmOrder, lastIds, lastRead });
  } catch {
    return;
  }
}

function notifyDesktop(message: Message) {
  const { settings, groups } = getState();
  if (!settings.desktop || !('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
  const author = userById(message.authorId);
  const key = message.channel;
  const where = key.startsWith('c:')
    ? ` (#${channelById(Number(key.slice(2)))?.name})`
    : key.startsWith('g:')
      ? ` (${groupName(groups[Number(key.slice(2))])})`
      : '';
  const notification = new Notification(`${author.displayName}${where}`, {
    body:
      message.attachment && !message.content
        ? /\.(png|jpe?g|gif|webp|avif)$/i.test(message.attachment.url)
          ? 'Envió una imagen'
          : `Envió ${message.attachment.name}`
        : plainPreview(message.content).slice(0, 140),
    icon: author.avatar || '/logo.svg',
    tag: key,
  });
  notification.onclick = () => {
    window.focus();
    navigate(viewForKey(key, getState().me!.id));
    notification.close();
  };
}

export function onMessage(message: Message, nonce: string | null) {
  const key = message.channel;
  const state = getState();
  const me = state.me!;
  clearTyping(key, message.authorId);
  const lastIds = { ...state.lastIds, [key]: Math.max(state.lastIds[key] || 0, Number(message.id)) };
  const patch: Partial<typeof state> = { lastIds };
  if (state.boxes[key]) patch.boxes = { ...state.boxes, [key]: { ...state.boxes[key], list: upsert(state.boxes[key].list, message, nonce) } };
  if (isPrivateKey(key)) patch.dmOrder = [key, ...state.dmOrder.filter((k) => k !== key)];
  const isCurrent = key === currentKey();
  const viewing = isCurrent && !document.hidden && isAtBottom();
  const mine = message.authorId === me.id;
  if (mine) requestScroll('stick');
  setState(patch);
  if (mine || viewing) {
    markRead(key, Number(message.id));
  } else {
    if (isPrivateKey(key)) {
      const dmUnread = { ...getState().dmUnread, [key]: (getState().dmUnread[key] || 0) + 1 };
      save('dmUnread', dmUnread);
      setState({ dmUnread });
    } else if (mentionsMe(message)) {
      const mentions = { ...getState().mentions, [key]: (getState().mentions[key] || 0) + 1 };
      save('mentions', mentions);
      setState({ mentions });
    }
    if (isCurrent && getState().newDividerId == null) setState({ newDividerId: getState().lastRead?.[key] || 0 });
    if ((isPrivateKey(key) || mentionsMe(message)) && me.status !== 'dnd') {
      sounds.play('message');
      notifyDesktop(message);
    }
  }
  updateTitle();
}

export function onMessageUpdate(message: Message) {
  updateBox(message.channel, (box) => ({
    ...box,
    list: box.list.map((m) => {
      if (m.id === message.id) return message;
      if (m.replyTo && m.replyTo.id === message.id) {
        return {
          ...m,
          replyTo: { id: Number(message.id), authorId: message.authorId, content: message.content, hasAttachment: !!message.attachment },
        };
      }
      return m;
    }),
  }));
  const panel = getState().panel;
  if (panel?.kind === 'pins' && message.channel === currentKey()) void openPins();
}

export function onMessageDelete(key: string, id: number) {
  updateBox(key, (box) => ({
    ...box,
    list: box.list
      .filter((m) => m.id !== id)
      .map((m) => (m.replyTo && m.replyTo.id === id ? { ...m, replyTo: { id, deleted: true } } : m)),
  }));
}

export function onTyping(key: string, userId: number) {
  if (userId === getState().me?.id) return;
  const timerKey = `${key}|${userId}`;
  clearTimeout(typingTimers.get(timerKey));
  typingTimers.set(timerKey, setTimeout(() => clearTyping(key, userId), 9000));
  setState((s) => {
    const current = s.typing[key] ?? [];
    return current.includes(userId) ? {} : { typing: { ...s.typing, [key]: [...current, userId] } };
  });
}

export function clearTyping(key: string, userId: number) {
  const timerKey = `${key}|${userId}`;
  clearTimeout(typingTimers.get(timerKey));
  typingTimers.delete(timerKey);
  setState((s) => {
    const current = s.typing[key];
    if (!current || !current.includes(userId)) return {};
    return { typing: { ...s.typing, [key]: current.filter((id) => id !== userId) } };
  });
}

export async function ensureMessages(key: string, refetch = false) {
  const existing = getState().boxes[key];
  requestScroll('stick');
  if (existing && existing.loaded && !refetch) {
    setState({ boxes: { ...getState().boxes } });
    afterOpen(key);
    return;
  }
  setState((s) => ({ boxes: { ...s.boxes, [key]: { list: [], hasMore: false, loading: true, loaded: false } } }));
  let next: MessageBox = { list: [], hasMore: false, loading: false, loaded: false };
  try {
    const data = await api.get<{ messages: Message[]; hasMore: boolean; reads?: Record<number, number> }>(
      `/api/messages?channel=${encodeURIComponent(key)}`,
    );
    next = { list: data.messages, hasMore: data.hasMore, loading: false, loaded: true };
    if (data.reads) setState((s) => ({ reads: { ...s.reads, [key]: { ...data.reads, ...s.reads[key] } } }));
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
  requestScroll('stick');
  setState((s) => ({ boxes: { ...s.boxes, [key]: next } }));
  if (key === currentKey()) afterOpen(key);
}

function afterOpen(key: string) {
  const box = getState().boxes[key];
  const last = box?.list.filter((m) => !m.pending).at(-1);
  if (last) markRead(key, Number(last.id));
  else markRead(key);
  if (!window.matchMedia('(hover: none), (pointer: coarse)').matches) setTimeout(focusComposer, 0);
}

export async function loadOlder() {
  const key = currentKey();
  const box = key ? getState().boxes[key] : null;
  if (!key || !box || box.loading || !box.hasMore) return;
  updateBox(key, (b) => ({ ...b, loading: true }));
  const first = box.list.find((m) => !m.pending);
  try {
    const data = await api.get<{ messages: Message[]; hasMore: boolean }>(
      `/api/messages?channel=${encodeURIComponent(key)}&before=${first ? first.id : ''}`,
    );
    requestScroll('preserve');
    updateBox(key, (b) => ({ ...b, list: [...data.messages, ...b.list], hasMore: data.hasMore, loading: false }));
  } catch {
    updateBox(key, (b) => ({ ...b, loading: false }));
  }
}

export async function addUploads(files: File[]) {
  const images = files.filter((f) => f.type.startsWith('image/'));
  if (images.length < files.length) toast('Solo se pueden enviar imágenes por ahora.', 'error');
  for (const file of images.slice(0, 10)) {
    if (file.size > 25 * 1024 * 1024) {
      toast(`${file.name} pesa ${fmtSize(file.size)}. El máximo es 25 MB.`, 'error');
      continue;
    }
    const id = ++uploadSeq;
    let width: number | null = null;
    let height: number | null = null;
    try {
      const bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
      bitmap.close();
    } catch {
      width = null;
    }
    const patchUpload = (patch: Partial<PendingUpload>) =>
      setState((s) => ({ uploads: s.uploads.map((u) => (u.id === id ? { ...u, ...patch } : u)) }));
    const promise = api
      .upload(file, (progress) => patchUpload({ progress }))
      .then((result) => {
        uploadResults.set(id, result);
        patchUpload({ result, done: true });
      })
      .catch((err) => {
        toast(errorMessage(err), 'error');
        setState((s) => ({ uploads: s.uploads.filter((u) => u.id !== id) }));
      });
    const item: PendingUpload = {
      id,
      key: currentKey()!,
      file,
      preview: URL.createObjectURL(file),
      progress: 0,
      done: false,
      result: null,
      width,
      height,
      promise,
    };
    setState((s) => ({ uploads: [...s.uploads, item] }));
  }
  focusComposer();
}

export function removeUpload(id: number) {
  setState((s) => ({ uploads: s.uploads.filter((u) => u.id !== id) }));
}

export async function sendMessage(text: string) {
  const key = currentKey();
  const state = getState();
  if (!key || !state.me) return false;
  const content = text.replace(/\s+$/, '');
  const uploads = state.uploads.filter((u) => u.key === key);
  if (!content.trim() && !uploads.length) return false;
  const replyTo = state.replyTo;
  const box = state.boxes[key];
  const replied = replyTo ? box?.list.find((m) => m.id === replyTo) : undefined;
  setState((s) => ({ drafts: { ...s.drafts, [key]: '' }, replyTo: null, uploads: [], newDividerId: null }));
  const jobs = uploads.length
    ? uploads.map((upload, i) => ({ content: i === 0 ? content : '', upload }))
    : [{ content, upload: null as PendingUpload | null }];
  for (const job of jobs) {
    const nonce = `${Date.now()}-${++nonceSeq}`;
    const temp: Message = {
      id: `tmp-${nonce}`,
      nonce,
      pending: true,
      channel: key,
      authorId: state.me.id,
      content: job.content,
      attachment: job.upload
        ? { url: job.upload.preview, name: job.upload.file.name, width: job.upload.width, height: job.upload.height }
        : null,
      replyTo: replied
        ? { id: Number(replied.id), authorId: replied.authorId, content: replied.content, hasAttachment: !!replied.attachment }
        : null,
      reactions: [],
      createdAt: Date.now(),
    };
    requestScroll('stick');
    updateBox(key, (b) => ({ ...b, list: [...b.list, temp] }));
    try {
      let attachment = null;
      if (job.upload) {
        await job.upload.promise;
        const finished = uploadResults.get(job.upload.id);
        if (!finished) throw new Error('No se pudo subir la imagen');
        attachment = {
          file: finished.file,
          name: job.upload.file.name,
          size: job.upload.file.size,
          width: job.upload.width,
          height: job.upload.height,
        };
      }
      const { message } = await api.post<{ message: Message }>('/api/messages', {
        channel: key,
        content: job.content,
        attachment,
        replyTo,
        nonce,
      });
      requestScroll('stick');
      updateBox(key, (b) => ({ ...b, list: upsert(b.list, message, nonce) }));
    } catch (err) {
      updateBox(key, (b) => ({
        ...b,
        list: b.list.map((m) => (m.nonce === nonce && m.pending ? { ...m, failed: true, pending: false } : m)),
      }));
      toast(errorMessage(err) || 'No se pudo enviar el mensaje', 'error');
    }
  }
  return true;
}

export function startEdit(id: number) {
  setState({ editing: id });
}

export function cancelEdit() {
  setState({ editing: null });
  focusComposer();
}

export async function saveEdit(id: number, value: string): Promise<'saved' | 'empty'> {
  const content = value.trim();
  const key = currentKey();
  const message = key ? getState().boxes[key]?.list.find((m) => m.id === id) : undefined;
  setState({ editing: null });
  if (!content && !message?.attachment) return 'empty';
  if (message && message.content === content) return 'saved';
  try {
    const result = await api.patch<{ message: Message }>(`/api/messages/${id}`, { content });
    onMessageUpdate(result.message);
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
  focusComposer();
  return 'saved';
}

export async function toggleReaction(id: number, emoji: string) {
  try {
    const { message } = await api.post<{ message: Message }>(`/api/messages/${id}/reactions`, { emoji });
    onMessageUpdate(message);
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}

export function findMessage(id: number | string): Message | undefined {
  const key = currentKey();
  return key ? getState().boxes[key]?.list.find((m) => String(m.id) === String(id)) : undefined;
}

export async function deleteMessage(id: number) {
  try {
    await api.delete(`/api/messages/${id}`);
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}

export async function togglePin(id: number) {
  const message = findMessage(id);
  if (!message) return;
  try {
    const result = await api.patch<{ message: Message }>(`/api/messages/${id}`, { pinned: !message.pinned });
    onMessageUpdate(result.message);
    toast(result.message.pinned ? 'Mensaje fijado.' : 'Mensaje desfijado.', 'ok');
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}

export function startReply(id: number) {
  setState({ replyTo: id });
  focusComposer();
}

export function jumpTo(id: number | string) {
  const el = document.getElementById(`m-${id}`);
  if (!el) {
    toast('Ese mensaje es antiguo. Desplázate hacia arriba para cargarlo.');
    return;
  }
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.remove('highlight');
  void el.offsetWidth;
  el.classList.add('highlight');
}

export function closePanel() {
  setState({ panel: null });
}

export async function openPins() {
  const key = currentKey();
  if (!key) return;
  setState({ panel: { kind: 'pins', messages: getState().panel?.kind === 'pins' ? getState().panel!.messages : null } });
  try {
    const { messages } = await api.get<{ messages: Message[] }>(`/api/pins?channel=${encodeURIComponent(key)}`);
    if (getState().panel?.kind === 'pins') setState({ panel: { kind: 'pins', messages } });
  } catch {
    return;
  }
}

export async function openSearch(raw: string) {
  const q = raw.trim();
  const key = currentKey();
  if (!q || !key) return closePanel();
  setState({ panel: { kind: 'search', q, messages: null } });
  try {
    const { messages } = await api.get<{ messages: Message[] }>(
      `/api/search?channel=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}`,
    );
    const panel = getState().panel;
    if (panel?.kind === 'search' && panel.q === q) setState({ panel: { kind: 'search', q, messages } });
  } catch {
    return;
  }
}

export async function sendDirectMessage(userId: number, content: string) {
  const me = getState().me!;
  try {
    await api.post('/api/messages', { channel: dmKey(me.id, userId), content });
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}

export function markServerRead() {
  for (const channel of getState().channels) if (channel.kind === 'text') markRead(channelKey(channel.id));
}

export function rememberOpenDm(key: string) {
  const local = load<string[]>('openDms', []);
  if (!local.includes(key)) save('openDms', [key, ...local]);
}

export const dmPartner = (key: string) => otherInDm(key, getState().me!.id);
