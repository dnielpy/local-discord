import { icon } from './icons.js';
import { EMOJI, QUICK_REACTIONS, ALL_EMOJI, isOnlyEmoji } from './emoji.js';
import { Voice, Sounds } from './voice.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC_MAP[c]);
const load = (key, fallback) => {
  try {
    const v = JSON.parse(localStorage.getItem('charla.' + key));
    return v ?? fallback;
  } catch {
    return fallback;
  }
};
const save = (key, value) => localStorage.setItem('charla.' + key, JSON.stringify(value));

const DEFAULT_SETTINGS = {
  sounds: true,
  desktop: false,
  inputDevice: '',
  outputDevice: '',
  outputVolume: 1,
  sensitivity: 0.02,
  echoCancellation: true,
  noiseSuppression: true,
  videoDevice: '',
};

const narrowMq = window.matchMedia('(max-width: 900px)');
const mobileMq = window.matchMedia('(max-width: 700px)');
const touchMq = window.matchMedia('(hover: none), (pointer: coarse)');
const isNarrow = () => narrowMq.matches;
const isMobile = () => mobileMq.matches;
const isTouch = () => touchMq.matches;

const S = {
  me: null,
  users: new Map(),
  channels: [],
  groups: new Map(),
  membersDrawer: false,
  focusTile: null,
  admin: null,
  online: new Set(),
  voice: {},
  view: { kind: 'home' },
  msgs: new Map(),
  typing: new Map(),
  dmOrder: [],
  lastIds: {},
  lastRead: load('lastRead', null),
  mentions: load('mentions', {}),
  dmUnread: load('dmUnread', {}),
  collapsed: load('collapsed', {}),
  showMembers: load('showMembers', true),
  drafts: {},
  replyTo: null,
  editing: null,
  uploads: [],
  homeTab: 'online',
  homeQuery: '',
  ws: null,
  connected: false,
  mounted: false,
  settings: { ...DEFAULT_SETTINGS, ...load('settings', {}) },
  ring: null,
  outgoing: null,
  newDividerId: null,
  speaking: new Set(),
  ac: null,
  lastTypingSent: 0,
  panel: null,
  callStartedAt: {},
};

const sounds = new Sounds();
sounds.enabled = S.settings.sounds;

const voice = new Voice({
  send: (m) => wsSend(m),
  sendBinary: (buf) => {
    if (ws && ws.readyState === 1 && ws.bufferedAmount < 512 * 1024) ws.send(buf);
  },
  getBuffered: () => (ws ? ws.bufferedAmount : 0),
  onVideoFrame: (userId, url, fresh) => {
    for (const img of $$(`img[data-relay-video="${userId}"]`)) img.src = url;
    if (fresh) attachVideos();
  },
  getMembers: () => (S.voice[voice.room] || []).map((m) => m.userId).filter((id) => id !== S.me?.id),
  onChange: () => {
    renderSidebar();
    renderCallStage();
    renderVoiceView();
    renderMembers();
    attachVideos();
  },
  onSpeaking: (set) => {
    S.speaking = set;
    applySpeaking();
  },
  onError: (msg) => toast(msg, 'error'),
  getSettings: () => S.settings,
});

async function api(method, url, body, opts = {}) {
  const init = { method, headers: {}, credentials: 'same-origin' };
  if (body instanceof Blob) {
    init.body = body;
    init.headers['Content-Type'] = body.type;
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (res.status === 403 && data.banned) {
    showBanned();
    throw new Error(data.error);
  }
  if (res.status === 401 && !opts.allow401) {
    showAuth('login');
    throw new Error('No autenticado');
  }
  if (!res.ok) throw Object.assign(new Error(data.error || 'Error'), { data, status: res.status });
  return data;
}

function uploadFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');
    xhr.setRequestHeader('Content-Type', file.type);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data.error || 'Error al subir'));
    };
    xhr.onerror = () => reject(new Error('Error de red al subir'));
    xhr.send(file);
  });
}

const timeFmt = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'long', year: 'numeric' });
const shortDateFmt = new Intl.DateTimeFormat('es', { day: '2-digit', month: '2-digit', year: 'numeric' });
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

function stamp(ts) {
  const d = new Date(ts);
  const now = new Date();
  const t = timeFmt.format(d);
  if (sameDay(d, now)) return `hoy a las ${t}`;
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (sameDay(d, y)) return `ayer a las ${t}`;
  return `${shortDateFmt.format(d)} ${t}`;
}

function fullStamp(ts) {
  const d = new Date(ts);
  return `${d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} ${timeFmt.format(d)}`;
}

function sinceText(ts) {
  if (!ts) return '';
  const diff = Date.now() - ts;
  const min = Math.round(diff / 60000);
  if (min < 1) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const days = Math.round(h / 24);
  return days === 1 ? 'hace 1 día' : `hace ${days} días`;
}

function fmtGB(bytes) {
  const gb = bytes / 1024 ** 3;
  if (!bytes) return '0 GB';
  if (gb < 0.01) return `${gb.toFixed(4)} GB`;
  return `${gb.toFixed(2)} GB`;
}

function fmtSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

const GHOST = { id: 0, username: 'desconocido', displayName: 'Usuario eliminado', avatarColor: '#5865F2', avatar: null, bannerColor: '#5865F2', about: '', status: 'online', customStatus: '' };
const user = (id) => S.users.get(Number(id)) || { ...GHOST, id };
const byUsername = (name) => [...S.users.values()].find((u) => u.username.toLowerCase() === name.toLowerCase());
const dmKey = (a, b) => `d:${Math.min(a, b)}:${Math.max(a, b)}`;
const isPrivateKey = (key) => key.startsWith('d:') || key.startsWith('g:');
const groupById = (id) => S.groups.get(Number(id));
const groupOfKey = (key) => (key && key.startsWith('g:') ? groupById(key.slice(2)) : null);

function groupName(g) {
  if (!g) return 'Grupo';
  if (g.name) return g.name;
  const others = g.members.filter((id) => id !== S.me?.id).map((id) => user(id).displayName);
  if (!others.length) return 'Grupo sin nadie más';
  if (others.length <= 3) return others.join(', ');
  return `${others.slice(0, 3).join(', ')} y ${others.length - 3} más`;
}

function groupAvatar(g, size = 32, extraCls = '') {
  return `<div class="avatar group-avatar ${extraCls}" style="width:${size}px;height:${size}px"><div class="img" style="background:${esc(g?.color || '#5865F2')}">${icon('group', Math.round(size * 0.58))}</div></div>`;
}

function canManageChannel(c) {
  return !!c && (S.me?.isAdmin || c.createdBy === S.me?.id);
}
const otherInDm = (key) => {
  const [, a, b] = key.split(':').map(Number);
  return a === S.me.id ? b : a;
};

function statusOf(id) {
  id = Number(id);
  if (!S.online.has(id)) return 'offline';
  const u = user(id);
  if (u.status === 'invisible') return 'offline';
  return u.status || 'online';
}

const STATUS_LABEL = { online: 'En línea', idle: 'Ausente', dnd: 'No molestar', offline: 'Desconectado', invisible: 'Invisible' };

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0] || '?').slice(0, 2).toUpperCase();
}

function avatar(u, opts = {}) {
  const size = opts.size || 40;
  const inner = u.avatar ? `<img src="${esc(u.avatar)}" alt="" loading="lazy">` : esc(initials(u.displayName));
  const status = opts.status ? `<span class="status ${statusOf(u.id)}"></span>` : '';
  const speak = opts.speak ? ` data-speak="${u.id}"` : '';
  const ring = opts.ring ? `--ring:${opts.ring};` : '';
  return `<div class="avatar ${opts.cls || ''}"${speak} style="width:${size}px;height:${size}px;font-size:${Math.max(8, Math.round(size * 0.38))}px;${ring}"><div class="img" style="background:${u.avatar ? 'transparent' : esc(u.avatarColor)}">${inner}</div>${status}</div>`;
}

function currentKey() {
  if (S.view.kind === 'channel') return `c:${S.view.id}`;
  if (S.view.kind === 'dm') return dmKey(S.me.id, S.view.userId);
  if (S.view.kind === 'group') return `g:${S.view.id}`;
  return null;
}

function currentRoom() {
  if (S.view.kind === 'dm' || S.view.kind === 'group') return currentKey();
  if (S.view.kind === 'voice') return `v:${S.view.id}`;
  return null;
}

function channelById(id) {
  return S.channels.find((c) => c.id === Number(id));
}

function voiceRoomOf(userId) {
  for (const [room, members] of Object.entries(S.voice)) if (members.some((m) => m.userId === userId)) return room;
  return null;
}

function roomLabel(room) {
  if (!room) return '';
  if (room.startsWith('v:')) return channelById(room.slice(2))?.name || 'Voz';
  if (room.startsWith('g:')) return groupName(groupById(room.slice(2)));
  return user(otherInDm(room)).displayName;
}

function viewForKey(key) {
  if (key.startsWith('c:')) return { kind: 'channel', id: Number(key.slice(2)) };
  if (key.startsWith('g:')) return { kind: 'group', id: Number(key.slice(2)) };
  if (key.startsWith('v:')) return { kind: 'voice', id: Number(key.slice(2)) };
  return { kind: 'dm', userId: otherInDm(key) };
}

function md(text) {
  const tokens = [];
  const keep = (html) => `\u0000${tokens.push(html) - 1}\u0000`;
  let s = String(text);
  s = s.replace(/```(?:[a-z0-9+#-]*\n)?([\s\S]*?)```/gi, (_, code) => keep(`<pre>${esc(code.replace(/^\n+|\n+$/g, ''))}</pre>`));
  s = s.replace(/`([^`\n]+)`/g, (_, c) => keep(`<code>${esc(c)}</code>`));
  s = s.replace(/https?:\/\/[^\s<>"]+[^\s<>".,:;!?'")\]]/g, (url) => keep(`<a href="${esc(url)}" target="_blank" rel="noreferrer noopener">${esc(url)}</a>`));
  s = s.replace(/@(everyone|here|todos|[a-z0-9_.]{2,32})/gi, (m, name) => {
    if (/^(everyone|here|todos)$/i.test(name)) return keep(`<span class="mention">@${esc(name)}</span>`);
    const u = byUsername(name);
    return u ? keep(`<span class="mention" data-user="${u.id}">@${esc(u.displayName)}</span>`) : m;
  });
  s = esc(s);
  s = s
    .replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__([\s\S]+?)__/g, '<u>$1</u>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_([^_\n]+)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~([\s\S]+?)~~/g, '<s>$1</s>')
    .replace(/\|\|([\s\S]+?)\|\|/g, '<span class="spoiler">$1</span>')
    .replace(/^&gt; (.*)$/gm, '<blockquote>$1</blockquote>')
    .replace(/<\/blockquote>\n/g, '</blockquote>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => tokens[Number(i)]);
}

function plainPreview(text) {
  return String(text || '').replace(/```[\s\S]*?```/g, '[código]').replace(/[*_~|`>]/g, '').replace(/\s+/g, ' ').trim();
}

function mentionsMe(m) {
  if (!S.me || m.authorId === S.me.id) return false;
  const re = new RegExp(`@(${S.me.username.replace(/[.]/g, '\\.')}|everyone|here|todos)(?![a-z0-9_.])`, 'i');
  return re.test(m.content) || (m.replyTo && m.replyTo.authorId === S.me.id);
}

let ws = null;
let wsRetry = 0;
let wsQueue = [];

function wsSend(payload) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(payload));
  else wsQueue.push(payload);
}

function connect() {
  if (ws) {
    ws.onclose = null;
    ws.close();
  }
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => {
    wsRetry = 0;
    S.connected = true;
    const queued = wsQueue.filter((m) => m.type !== 'voice_join' && m.type !== 'rtc');
    wsQueue = [];
    for (const m of queued) wsSend(m);
  };
  ws.onmessage = (e) => {
    if (typeof e.data !== 'string') {
      voice.onBinary(e.data);
      return;
    }
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    handleEvent(msg);
  };
  ws.onclose = (e) => {
    S.connected = false;
    if (e.code === 4003) {
      showBanned();
      return;
    }
    if (voice.active) {
      voice.cleanup();
      toast('Se perdió la conexión con la llamada.', 'error');
    }
    if (!S.me) return;
    const delay = Math.min(5000, 600 * 2 ** wsRetry++);
    setTimeout(async () => {
      try {
        await api('GET', '/api/me');
        connect();
      } catch {}
    }, delay);
    renderConnBanner();
  };
}

setInterval(() => wsSend({ type: 'ping' }), 30000);

function handleEvent(msg) {
  switch (msg.type) {
    case 'hello': {
      const first = !S.mounted;
      S.me = msg.me;
      S.users = new Map(msg.users.map((u) => [u.id, u]));
      S.channels = msg.channels;
      S.groups = new Map((msg.groups || []).map((g) => [g.id, g]));
      S.online = new Set(msg.online);
      S.voice = msg.voice;
      for (const [room, members] of Object.entries(S.voice)) if (members.length) S.callStartedAt[room] = Math.min(...members.map((m) => m.joinedAt));
      loadDms().then(() => {
        if (first) {
          mountApp();
          setViewFromHash();
        } else {
          for (const key of S.msgs.keys()) S.msgs.delete(key);
          renderAll();
          openCurrent(true);
        }
        renderConnBanner();
      });
      break;
    }
    case 'presence':
      if (msg.online) S.online.add(msg.userId);
      else {
        S.online.delete(msg.userId);
        const u = S.users.get(msg.userId);
        if (u) u.lastSeen = msg.lastSeen;
      }
      renderPresence();
      break;
    case 'user_new':
      S.users.set(msg.user.id, msg.user);
      renderPresence();
      break;
    case 'user_update':
      S.users.set(msg.user.id, msg.user);
      if (msg.user.id === S.me.id) S.me = msg.user;
      renderPresence();
      renderMessages();
      renderHeader();
      break;
    case 'message':
      onMessage(msg.message, msg.nonce);
      break;
    case 'channels':
      onChannels(msg.channels);
      break;
    case 'group':
      onGroup(msg.id, msg.group);
      break;
    case 'banned':
      showBanned();
      break;
    case 'message_update':
      onMessageUpdate(msg.message);
      break;
    case 'message_delete': {
      const box = S.msgs.get(msg.channel);
      if (box) {
        box.list = box.list.filter((m) => m.id !== msg.id);
        for (const m of box.list) if (m.replyTo && m.replyTo.id === msg.id) m.replyTo = { id: msg.id, deleted: true };
        if (msg.channel === currentKey()) renderMessages();
      }
      break;
    }
    case 'typing':
      onTyping(msg.channel, msg.userId);
      break;
    case 'voice_room':
      onVoiceRoom(msg.room, msg.members);
      break;
    case 'voice_joined':
      voice.onJoined(msg);
      voice.syncState();
      break;
    case 'voice_peer_left':
      voice.onPeerLeft(msg);
      break;
    case 'voice_kicked':
      voice.cleanup();
      toast(msg.reason === 'deleted' ? 'El canal de voz se eliminó.' : 'Te uniste a la voz desde otra pestaña o dispositivo.');
      break;
    case 'rtc':
      voice.onSignal(msg).catch((err) => console.error(err));
      break;
    case 'ring':
      onRing(msg);
      break;
    case 'ring_cancel':
    case 'ring_handled':
      if (S.ring && S.ring.from === msg.from) dismissRing();
      break;
    case 'ring_decline':
      if (S.outgoing && S.outgoing.to === msg.from) {
        clearTimeout(S.outgoing.timer);
        S.outgoing = null;
        toast(`${user(msg.from).displayName} rechazó la llamada.`);
        const members = S.voice[voice.room] || [];
        if (voice.room && voice.room.startsWith('d:') && members.length <= 1) hangUp();
        renderCallStage();
      }
      break;
  }
}

function onChannels(channels) {
  S.channels = channels;
  const v = S.view;
  if ((v.kind === 'channel' && channelById(v.id)?.kind !== 'text') || (v.kind === 'voice' && channelById(v.id)?.kind !== 'voice')) {
    const first = S.channels.find((c) => c.kind === 'text');
    navigate(first ? { kind: 'channel', id: first.id } : { kind: 'home' });
    return;
  }
  renderSidebar();
  renderRail();
  renderHeader();
  if (S.view.kind === 'voice') renderVoiceView();
}

function onGroup(id, group) {
  const key = `g:${id}`;
  if (group) {
    const isNew = !S.groups.has(id);
    S.groups.set(id, group);
    if (!S.dmOrder.includes(key)) S.dmOrder.unshift(key);
    if (isNew && group.ownerId !== S.me.id) toast(`Te añadieron al grupo ${groupName(group)}.`);
  } else {
    S.groups.delete(id);
    S.dmOrder = S.dmOrder.filter((k) => k !== key);
    S.msgs.delete(key);
    if (voice.room === key) voice.cleanup();
    if (S.view.kind === 'group' && S.view.id === id) navigate({ kind: 'home' });
  }
  renderSidebar();
  renderRail();
  if (S.view.kind === 'group' && S.view.id === id) {
    renderHeader();
    renderMembers();
    renderCallStage();
    const ta = $('#composer-input');
    if (ta) ta.placeholder = composerPlaceholder();
  }
}

async function loadDms() {
  try {
    const data = await api('GET', '/api/dms');
    const local = load('openDms', []);
    const entries = [
      ...data.dms.map((d) => ({ key: d.channel, at: d.lastAt })),
      ...Object.entries(data.groupActivity || {}).map(([key, at]) => ({ key, at })),
    ].sort((a, b) => b.at - a.at);
    const order = entries.map((e) => e.key);
    for (const k of local) if (!order.includes(k) && k.startsWith('d:')) order.push(k);
    S.dmOrder = order.filter((k) => {
      if (k.startsWith('g:')) return S.groups.has(Number(k.slice(2)));
      const [, a, b] = k.split(':').map(Number);
      return a === S.me.id || b === S.me.id;
    });
    S.lastIds = { ...data.lastIds };
    for (const d of data.dms) S.lastIds[d.channel] = d.lastId;
    if (!S.lastRead) {
      S.lastRead = { ...S.lastIds };
      save('lastRead', S.lastRead);
    }
  } catch {}
}

function onMessage(m, nonce) {
  const key = m.channel;
  S.lastIds[key] = Math.max(S.lastIds[key] || 0, m.id);
  const box = S.msgs.get(key);
  if (box) upsert(box, m, nonce);
  clearTyping(key, m.authorId);
  if (isPrivateKey(key)) {
    S.dmOrder = [key, ...S.dmOrder.filter((k) => k !== key)];
  }
  const viewing = key === currentKey() && !document.hidden && isAtBottom();
  const mine = m.authorId === S.me.id;
  if (mine || viewing) {
    markRead(key, m.id);
  } else {
    if (isPrivateKey(key)) {
      S.dmUnread[key] = (S.dmUnread[key] || 0) + 1;
      save('dmUnread', S.dmUnread);
    } else if (mentionsMe(m)) {
      S.mentions[key] = (S.mentions[key] || 0) + 1;
      save('mentions', S.mentions);
    }
    if (key === currentKey() && S.newDividerId == null) S.newDividerId = (S.lastRead[key] || 0);
    if ((isPrivateKey(key) || mentionsMe(m)) && S.me.status !== 'dnd') {
      sounds.play('message');
      notifyDesktop(m);
    }
  }
  if (key === currentKey()) renderMessages({ stick: mine });
  renderSidebar();
  renderRail();
  updateTitle();
}

function onMessageUpdate(m) {
  const box = S.msgs.get(m.channel);
  if (!box) return;
  const idx = box.list.findIndex((x) => x.id === m.id);
  if (idx >= 0) box.list[idx] = m;
  for (const x of box.list) if (x.replyTo && x.replyTo.id === m.id) x.replyTo = { id: m.id, authorId: m.authorId, content: m.content, hasAttachment: !!m.attachment };
  if (m.channel === currentKey()) renderMessages();
  if (S.panel && S.panel.kind === 'pins' && m.channel === currentKey()) openPins();
}

function upsert(box, m, nonce) {
  const existing = box.list.findIndex((x) => x.id === m.id);
  if (existing >= 0) {
    box.list[existing] = m;
    if (nonce) box.list = box.list.filter((x) => x.nonce !== nonce);
    return;
  }
  if (nonce) {
    const tmp = box.list.findIndex((x) => x.nonce === nonce);
    if (tmp >= 0) {
      box.list[tmp] = m;
      return;
    }
  }
  box.list.push(m);
  box.list.sort((a, b) => (a.pending ? 1 : 0) - (b.pending ? 1 : 0) || (a.pending && b.pending ? 0 : a.id - b.id));
}

function markRead(key, id) {
  const last = id || S.lastIds[key] || 0;
  let changed = false;
  if ((S.lastRead[key] || 0) < last) {
    S.lastRead[key] = last;
    changed = true;
  }
  if (S.mentions[key]) {
    delete S.mentions[key];
    save('mentions', S.mentions);
    changed = true;
  }
  if (S.dmUnread[key]) {
    delete S.dmUnread[key];
    save('dmUnread', S.dmUnread);
    changed = true;
  }
  if (changed) {
    save('lastRead', S.lastRead);
    renderSidebar();
    renderRail();
    updateTitle();
  }
}

function isUnread(key) {
  return (S.lastIds[key] || 0) > (S.lastRead?.[key] || 0);
}

function updateTitle() {
  const dms = Object.values(S.dmUnread).reduce((a, b) => a + b, 0);
  const mentions = Object.values(S.mentions).reduce((a, b) => a + b, 0);
  const total = dms + mentions;
  let place = 'Charla';
  if (S.view.kind === 'channel') place = `#${channelById(S.view.id)?.name || ''} | Charla`;
  else if (S.view.kind === 'dm') place = `@${user(S.view.userId).displayName} | Charla`;
  else if (S.view.kind === 'voice') place = `${channelById(S.view.id)?.name || ''} | Charla`;
  else if (S.view.kind === 'group') place = `${groupName(groupById(S.view.id))} | Charla`;
  else if (S.view.kind === 'admin') place = 'Administración | Charla';
  else place = 'Amigos | Charla';
  document.title = total ? `(${total}) ${place}` : place;
}

function notifyDesktop(m) {
  if (!S.settings.desktop || !('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
  const u = user(m.authorId);
  const where = m.channel.startsWith('c:') ? ` (#${channelById(m.channel.slice(2))?.name})` : m.channel.startsWith('g:') ? ` (${groupName(groupOfKey(m.channel))})` : '';
  const n = new Notification(`${u.displayName}${where}`, { body: m.attachment && !m.content ? 'Envió una imagen' : plainPreview(m.content).slice(0, 140), icon: u.avatar || '/logo.svg', tag: m.channel });
  n.onclick = () => {
    window.focus();
    navigate(viewForKey(m.channel));
    n.close();
  };
}

function onTyping(key, userId) {
  if (userId === S.me.id) return;
  if (!S.typing.has(key)) S.typing.set(key, new Map());
  const map = S.typing.get(key);
  clearTimeout(map.get(userId));
  map.set(userId, setTimeout(() => clearTyping(key, userId), 9000));
  if (key === currentKey()) renderTyping();
}

function clearTyping(key, userId) {
  const map = S.typing.get(key);
  if (!map || !map.has(userId)) return;
  clearTimeout(map.get(userId));
  map.delete(userId);
  if (key === currentKey()) renderTyping();
}

function onVoiceRoom(room, members) {
  const before = S.voice[room] || [];
  if (members.length) S.voice[room] = members;
  else delete S.voice[room];
  if (members.length && !before.length) S.callStartedAt[room] = Math.min(...members.map((m) => m.joinedAt));
  if (!members.length) delete S.callStartedAt[room];
  if (S.focusTile && !members.some((m) => m.userId === S.focusTile) && room === currentRoom()) S.focusTile = null;
  if (room === voice.room) {
    const beforeIds = new Set(before.map((m) => m.userId));
    const afterIds = new Set(members.map((m) => m.userId));
    const joined = [...afterIds].some((id) => !beforeIds.has(id) && id !== S.me.id);
    const left = [...beforeIds].some((id) => !afterIds.has(id) && id !== S.me.id);
    if (joined) sounds.play('join');
    if (left) sounds.play('leave');
    if (S.outgoing && afterIds.has(S.outgoing.to)) {
      clearTimeout(S.outgoing.timer);
      S.outgoing = null;
    }
  }
  if (S.ring && S.ring.room === room && !members.some((m) => m.userId === S.ring.from)) dismissRing();
  renderSidebar();
  renderMembers();
  renderCallStage();
  renderVoiceView();
  if (S.view.kind === 'home') renderHome();
}

function onRing(msg) {
  if (voice.room === msg.room) return;
  if (S.me.status === 'dnd') return;
  if (S.ring) clearTimeout(S.ring.timer);
  S.ring = { from: msg.from, room: msg.room, video: !!msg.video, group: msg.group || null, timer: setTimeout(() => dismissRing(), 30000) };
  sounds.startRing();
  renderIncoming();
  if (S.settings.desktop && 'Notification' in window && Notification.permission === 'granted' && document.hidden) {
    const what = msg.video ? 'una videollamada' : 'una llamada';
    const title = msg.group ? `${user(msg.from).displayName} empezó ${what} en ${groupName(groupById(msg.group))}` : `${user(msg.from).displayName} te está llamando`;
    new Notification(title, { icon: user(msg.from).avatar || '/logo.svg', tag: 'ring' });
  }
}

function dismissRing() {
  if (!S.ring) return;
  clearTimeout(S.ring.timer);
  S.ring = null;
  sounds.stopRing();
  $('#incoming')?.remove();
}

function renderIncoming() {
  $('#incoming')?.remove();
  if (!S.ring) return;
  const u = user(S.ring.from);
  const g = S.ring.group ? groupById(S.ring.group) : null;
  const what = S.ring.video ? 'Videollamada entrante…' : 'Llamada entrante…';
  const el = document.createElement('div');
  el.id = 'incoming';
  el.className = 'incoming';
  el.innerHTML = `${g ? groupAvatar(g, 80) : avatar(u, { size: 80 })}<h3>${esc(g ? groupName(g) : u.displayName)}</h3><p>${g ? `${esc(u.displayName)} te invita · ` : ''}${what}</p><div class="row"><button class="decline" data-act="ring-decline" data-tip="Rechazar">${icon('hangup')}</button>${S.ring.video ? `<button class="accept" data-act="ring-accept" data-audio="1" data-tip="Aceptar sin cámara">${icon('phone')}</button>` : ''}<button class="accept" data-act="ring-accept" data-tip="${S.ring.video ? 'Aceptar con cámara' : 'Aceptar'}">${icon(S.ring.video ? 'video' : 'phone')}</button></div>`;
  document.body.appendChild(el);
}

async function acceptRing(audioOnly) {
  if (!S.ring) return;
  const { from, room, video } = S.ring;
  dismissRing();
  wsSend({ type: 'ring_cancel', to: from });
  navigate(viewForKey(room));
  const ok = await voice.join(room, { video: video && !audioOnly });
  if (ok) sounds.play('join');
}

function declineRing() {
  if (!S.ring) return;
  wsSend({ type: 'ring_decline', to: S.ring.from });
  dismissRing();
}

async function startGroupCall(groupId, video = false) {
  const room = `g:${groupId}`;
  if (S.view.kind !== 'group' || S.view.id !== groupId) navigate({ kind: 'group', id: groupId });
  const wasEmpty = !(S.voice[room] || []).length;
  const ok = await voice.join(room, { video });
  if (!ok) return;
  sounds.play('join');
  if (wasEmpty) wsSend({ type: 'ring', group: groupId, video });
  renderCallStage();
}

async function startCall(userId, video = false) {
  const room = dmKey(S.me.id, userId);
  if (S.view.kind !== 'dm' || S.view.userId !== userId) navigate({ kind: 'dm', userId });
  const ok = await voice.join(room, { video });
  if (!ok) return;
  sounds.play('join');
  const already = (S.voice[room] || []).some((m) => m.userId === userId);
  if (!already && userId !== S.me.id) {
    wsSend({ type: 'ring', to: userId, video });
    clearTimeout(S.outgoing?.timer);
    S.outgoing = {
      to: userId,
      timer: setTimeout(() => {
        if (S.outgoing && S.outgoing.to === userId) {
          wsSend({ type: 'ring_cancel', to: userId });
          S.outgoing = null;
          toast(`${user(userId).displayName} no respondió.`);
          renderCallStage();
        }
      }, 30000),
    };
  }
  renderCallStage();
}

function hangUp() {
  if (!voice.active) return;
  if (S.outgoing) {
    wsSend({ type: 'ring_cancel', to: S.outgoing.to });
    clearTimeout(S.outgoing.timer);
    S.outgoing = null;
  }
  voice.leave();
  sounds.play('leave');
}

async function joinVoiceChannel(id, video = false) {
  const ok = await voice.join(`v:${id}`, { video });
  if (ok) sounds.play('join');
}

function applySpeaking() {
  for (const el of $$('[data-speak]')) {
    const id = Number(el.dataset.speak);
    const speaking = id === S.me?.id ? S.speaking.has('me') : S.speaking.has(id);
    el.classList.toggle('speaking', speaking);
  }
}

function setViewFromHash() {
  const h = location.hash;
  let m;
  if (h === '#/admin' && S.me?.isAdmin) S.view = { kind: 'admin' };
  else if ((m = h.match(/^#\/g\/(\d+)/)) && S.groups.has(Number(m[1]))) S.view = { kind: 'group', id: Number(m[1]) };
  else if ((m = h.match(/^#\/c\/(\d+)/)) && channelById(m[1])?.kind === 'text') S.view = { kind: 'channel', id: Number(m[1]) };
  else if ((m = h.match(/^#\/v\/(\d+)/)) && channelById(m[1])?.kind === 'voice') S.view = { kind: 'voice', id: Number(m[1]) };
  else if ((m = h.match(/^#\/d\/(\d+)/)) && S.users.has(Number(m[1]))) S.view = { kind: 'dm', userId: Number(m[1]) };
  else if (h === '#/home' || h === '#/') S.view = { kind: 'home' };
  else {
    const last = load('lastView', null);
    const firstText = S.channels.find((c) => c.kind === 'text');
    if (last && last.kind === 'channel' && channelById(last.id)) S.view = last;
    else if (last && last.kind === 'dm' && S.users.has(last.userId)) S.view = last;
    else if (last && last.kind === 'group' && S.groups.has(last.id)) S.view = last;
    else S.view = firstText ? { kind: 'channel', id: firstText.id } : { kind: 'home' };
    history.replaceState(null, '', hashFor(S.view));
  }
  openCurrent();
}

function hashFor(v) {
  if (v.kind === 'channel') return `#/c/${v.id}`;
  if (v.kind === 'voice') return `#/v/${v.id}`;
  if (v.kind === 'dm') return `#/d/${v.userId}`;
  if (v.kind === 'group') return `#/g/${v.id}`;
  if (v.kind === 'admin') return '#/admin';
  return '#/home';
}

function navigate(view) {
  const target = hashFor(view);
  if (location.hash === target) {
    S.view = view;
    openCurrent();
  } else location.hash = target;
  $('.app')?.classList.remove('nav-open');
}

window.addEventListener('hashchange', () => {
  if (S.mounted) setViewFromHash();
});

function openCurrent(refetch) {
  const prevKey = S.openKey;
  const textarea = $('#composer-input');
  if (prevKey && textarea) S.drafts[prevKey] = textarea.value;
  S.replyTo = null;
  S.editing = null;
  S.uploads = [];
  S.panel = null;
  S.ac = null;
  S.membersDrawer = false;
  S.focusTile = null;
  closeLayer();
  if (S.view.kind === 'channel' || S.view.kind === 'dm' || S.view.kind === 'group') save('lastView', S.view);
  if (S.view.kind === 'group') {
    const key = currentKey();
    if (!S.dmOrder.includes(key)) S.dmOrder.unshift(key);
  }
  if (S.view.kind === 'dm') {
    const key = currentKey();
    if (!S.dmOrder.includes(key)) {
      S.dmOrder.unshift(key);
      const local = load('openDms', []);
      if (!local.includes(key)) save('openDms', [key, ...local]);
    }
  }
  const key = currentKey();
  S.openKey = key;
  S.newDividerId = key && isUnread(key) ? S.lastRead[key] || 0 : null;
  renderAll();
  if (key) ensureMessages(key, refetch);
  updateTitle();
}

async function ensureMessages(key, refetch) {
  let box = S.msgs.get(key);
  if (box && box.loaded && !refetch) {
    renderMessages({ stick: true });
    afterOpen(key);
    return;
  }
  box = { list: [], hasMore: false, loading: true, loaded: false };
  S.msgs.set(key, box);
  renderMessages({ stick: true });
  try {
    const data = await api('GET', `/api/messages?channel=${encodeURIComponent(key)}`);
    box.list = data.messages;
    box.hasMore = data.hasMore;
    box.loaded = true;
  } catch (err) {
    toast(err.message, 'error');
  }
  box.loading = false;
  if (key === currentKey()) {
    renderMessages({ stick: true });
    afterOpen(key);
  }
}

function afterOpen(key) {
  const box = S.msgs.get(key);
  const last = box?.list.filter((m) => !m.pending).at(-1);
  if (last) markRead(key, last.id);
  else markRead(key);
  const textarea = $('#composer-input');
  if (textarea && !isTouch()) textarea.focus();
}

async function loadOlder() {
  const key = currentKey();
  const box = key && S.msgs.get(key);
  if (!box || box.loading || !box.hasMore) return;
  box.loading = true;
  const first = box.list.find((m) => !m.pending);
  try {
    const data = await api('GET', `/api/messages?channel=${encodeURIComponent(key)}&before=${first ? first.id : ''}`);
    box.list = [...data.messages, ...box.list];
    box.hasMore = data.hasMore;
  } catch {}
  box.loading = false;
  if (key === currentKey()) renderMessages({ preserve: true });
}

function showLoading() {
  const tips = [
    'Escribe @ para mencionar a alguien de la red.',
    'Pega una imagen con Ctrl+V para enviarla al instante.',
    'Pulsa la flecha arriba en un mensaje vacío para editar el último tuyo.',
    'Rodea un texto con || para ocultarlo como spoiler.',
    'Haz clic derecho en un mensaje para ver más opciones.',
  ];
  $('#root').innerHTML = `<div class="loading-screen"><img src="/logo.svg" alt=""><div class="tip-title">¿Sabías que…?</div><div class="tip">${esc(tips[Math.floor(Math.random() * tips.length)])}</div></div>`;
}

const AUTH_ART = `<svg class="auth-art" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="ga" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7983f5"/><stop offset="1" stop-color="#404eed"/></linearGradient></defs><rect width="1440" height="900" fill="#5865f2"/><path d="M0 620C220 540 380 700 620 640s360-260 560-220 260 120 260 120v380H0z" fill="#4752c4" opacity=".55"/><path d="M0 760c180-60 360 40 560 0s420-180 620-120 260 100 260 100v160H0z" fill="#3c45a5" opacity=".7"/><circle cx="1180" cy="170" r="140" fill="url(#ga)" opacity=".5"/><circle cx="210" cy="230" r="90" fill="#7983f5" opacity=".35"/><g fill="#fff" opacity=".18"><circle cx="320" cy="120" r="3"/><circle cx="900" cy="80" r="2"/><circle cx="1320" cy="420" r="3"/><circle cx="640" cy="260" r="2"/><circle cx="120" cy="480" r="2"/><circle cx="1040" cy="340" r="2"/></g><g fill="none" stroke="#fff" stroke-width="2" opacity=".12"><rect x="980" y="560" width="120" height="84" rx="20"/><rect x="280" y="380" width="90" height="64" rx="16"/><path d="M1200 640l40-24 40 24"/></g></svg>`;

function showAuth(mode) {
  S.me = null;
  S.mounted = false;
  if (ws) {
    ws.onclose = null;
    ws.close();
    ws = null;
  }
  const login = mode === 'login';
  $('#root').innerHTML = `
  <div class="auth">
    ${AUTH_ART}
    <div class="auth-brand"><img src="/logo.svg" alt="">Charla</div>
    <div class="auth-card ${login ? 'wide' : ''}">
      <form class="auth-form" id="auth-form" novalidate>
        <h1>${login ? '¡Hola de nuevo!' : 'Crear una cuenta'}</h1>
        ${login ? '<p class="sub">¡Qué alegría volver a verte por aquí!</p>' : '<p class="sub">Únete a la charla de tu red local.</p>'}
        <div id="auth-error"></div>
        ${login ? '' : `<div class="field"><label for="f-display">Nombre visible</label><input class="input" id="f-display" name="displayName" maxlength="32" autocomplete="nickname"></div>`}
        <div class="field"><label for="f-user" data-for="username">Nombre de usuario <span class="req">*</span></label><input class="input" id="f-user" name="username" required maxlength="32" autocomplete="username" autocapitalize="none" spellcheck="false"></div>
        <div class="field"><label for="f-pass" data-for="password">Contraseña <span class="req">*</span></label><input class="input" id="f-pass" name="password" type="password" required autocomplete="${login ? 'current-password' : 'new-password'}">${login ? '' : '<div class="hint">Mínimo 6 caracteres.</div>'}</div>
        <button class="btn block" type="submit" id="auth-submit">${login ? 'Iniciar sesión' : 'Continuar'}</button>
        <div class="auth-foot">${login ? '¿Necesitas una cuenta? <button type="button" class="link-btn" data-auth="register">Registrarse</button>' : '<button type="button" class="link-btn" data-auth="login">¿Ya tienes una cuenta?</button>'}</div>
      </form>
      ${login ? `<div class="auth-side"><div class="qr"><img src="/logo.svg" alt="" style="width:140px;height:140px"></div><h2>Charla en tu red</h2><p>Chatea, comparte fotos y habla por voz con todos los de la red local, sin internet.</p></div>` : ''}
    </div>
  </div>`;
  $('#f-user').focus();
  $$('[data-auth]').forEach((b) => b.addEventListener('click', () => showAuth(b.dataset.auth)));
  $('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const body = Object.fromEntries(new FormData(form));
    $$('.field label', form).forEach((l) => {
      l.classList.remove('has-error');
      l.querySelector('.err')?.remove();
    });
    $('#auth-error').innerHTML = '';
    const btn = $('#auth-submit');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"><i></i><i></i><i></i></span>';
    try {
      await api('POST', login ? '/api/login' : '/api/register', body, { allow401: true });
      start();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = login ? 'Iniciar sesión' : 'Continuar';
      const field = err.data?.field || (login ? null : null);
      if (login) {
        for (const name of ['username', 'password']) {
          const l = $(`label[data-for="${name}"]`, form);
          l.classList.add('has-error');
          l.insertAdjacentHTML('beforeend', ` <span class="err">- ${esc(err.message)}</span>`);
        }
      } else if (field) {
        const l = $(`label[data-for="${field}"]`, form);
        l.classList.add('has-error');
        l.insertAdjacentHTML('beforeend', ` <span class="err">- ${esc(err.message)}</span>`);
      } else {
        $('#auth-error').innerHTML = `<div class="form-error">${esc(err.message)}</div>`;
      }
    }
  });
}

function showBanned() {
  S.me = null;
  S.mounted = false;
  if (ws) {
    ws.onclose = null;
    ws.close();
    ws = null;
  }
  if (voice.active) voice.cleanup();
  dismissRing();
  $('#settings')?.remove();
  closeLayer();
  $('#root').innerHTML = `<div class="banned-screen"><div class="card">${icon('ban', 56)}<h1>Acceso bloqueado</h1><p>Un administrador de Charla ha bloqueado esta cuenta o esta conexión. Si crees que es un error, habla con él.</p></div></div>`;
}

async function start() {
  showLoading();
  try {
    const { user: me } = await api('GET', '/api/me', undefined, { allow401: true });
    S.me = me;
  } catch (err) {
    if (err.data?.banned) return;
    if (err.status === 401 || err.message === 'No autenticado') return showAuth('login');
    setTimeout(start, 2000);
    return;
  }
  connect();
}

function mountApp() {
  S.mounted = true;
  $('#root').innerHTML = `
  <div class="app ${isMobile() ? 'nav-open' : ''}" id="app">
    <div class="nav" id="nav">
      <nav class="rail none-scroll" id="rail"></nav>
      <aside class="sidebar">
        <div id="sb-header"></div>
        <div class="sidebar-scroll thin-scroll" id="sb-scroll"></div>
        <div id="voice-panel"></div>
        <section class="user-panel" id="user-panel"></section>
      </aside>
    </div>
    <div class="nav-backdrop" data-act="close-nav"></div>
    <main class="main" id="main"></main>
  </div>
  <div class="toasts" id="toasts"></div>`;
  bindSwipe($('#app'));
}

function setNav(open) {
  const app = $('#app');
  if (!app) return;
  app.classList.toggle('nav-open', open);
  if (open) $('#composer-input')?.blur();
}

function bindSwipe(app) {
  let start = null;
  app.addEventListener('touchstart', (e) => {
    if (!isMobile() || e.touches.length !== 1) return;
    const t = e.touches[0];
    const open = app.classList.contains('nav-open');
    if (e.target.closest('.call-tiles, .composer-uploads, input[type="range"]')) return;
    start = { x: t.clientX, y: t.clientY, open, time: Date.now() };
  }, { passive: true });
  app.addEventListener('touchend', (e) => {
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    const quick = Date.now() - start.time < 600;
    if (quick && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      if (dx > 0 && !start.open && start.x < window.innerWidth * 0.6) setNav(true);
      else if (dx < 0 && start.open) setNav(false);
    }
    start = null;
  }, { passive: true });
}

function renderAll() {
  if (!S.mounted) return;
  renderRail();
  renderSidebar();
  renderMain();
}

function renderPresence() {
  renderRail();
  renderSidebar();
  renderMembers();
  renderHeader();
  if (S.view.kind === 'home') renderHome();
  renderVoiceView();
  renderCallStage();
  attachVideos();
}

function renderConnBanner() {
  const main = $('#main');
  if (!main) return;
  let banner = $('#conn-banner');
  if (S.connected) {
    banner?.remove();
    return;
  }
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'conn-banner';
    banner.className = 'new-bar';
    banner.style.cssText = 'position:fixed;top:0;left:50%;right:auto;transform:translateX(-50%);width:auto;gap:12px;background:var(--red-button);border-radius:0 0 8px 8px;z-index:150';
    banner.textContent = 'Sin conexión con el servidor. Reconectando…';
    document.body.appendChild(banner);
  }
}

function renderRail() {
  const el = $('#rail');
  if (!el) return;
  const home = S.view.kind === 'home' || S.view.kind === 'dm' || S.view.kind === 'group';
  const admin = S.view.kind === 'admin';
  const unreadDms = S.dmOrder.filter((k) => S.dmUnread[k]).slice(0, 5);
  const serverUnread = S.channels.some((c) => c.kind === 'text' && isUnread(`c:${c.id}`));
  const serverMentions = S.channels.reduce((n, c) => n + (S.mentions[`c:${c.id}`] || 0), 0);
  el.innerHTML = `
    <div class="rail-item ${home ? 'active' : ''}" data-act="go-home" data-tip="Mensajes directos" data-tip-pos="right">
      <span class="rail-pill"></span>
      <div class="rail-icon"><img src="/logo.svg" alt="" style="width:30px;height:30px;border-radius:0"></div>
    </div>
    ${unreadDms.map((k) => {
      if (k.startsWith('g:')) {
        const g = groupOfKey(k);
        if (!g) return '';
        return `<div class="rail-item rail-dm unread" data-act="open-group" data-id="${g.id}" data-tip="${esc(groupName(g))}" data-tip-pos="right"><span class="rail-pill"></span><div class="rail-icon" style="background:${esc(g.color)};color:#fff">${icon('group', 26)}</div><span class="rail-badge">${S.dmUnread[k]}</span></div>`;
      }
      const u = user(otherInDm(k));
      return `<div class="rail-item rail-dm unread" data-act="open-dm" data-user="${u.id}" data-tip="${esc(u.displayName)}" data-tip-pos="right"><span class="rail-pill"></span><div class="rail-icon">${u.avatar ? `<img src="${esc(u.avatar)}" alt="">` : `<span style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:${esc(u.avatarColor)};color:#fff">${esc(initials(u.displayName))}</span>`}</div><span class="rail-badge">${S.dmUnread[k]}</span></div>`;
    }).join('')}
    <div class="rail-sep"></div>
    <div class="rail-item ${!home && !admin ? 'active' : ''} ${serverUnread ? 'unread' : ''}" data-act="go-server" data-tip="Charla LAN" data-tip-pos="right">
      <span class="rail-pill"></span>
      <div class="rail-icon" style="font-size:16px;font-weight:600">CL</div>
      ${serverMentions ? `<span class="rail-badge">${serverMentions}</span>` : ''}
    </div>
    <div class="rail-item green" data-act="invite" data-tip="Invitar a alguien" data-tip-pos="right">
      <span class="rail-pill"></span>
      <div class="rail-icon">${icon('plus')}</div>
    </div>
    ${S.me?.isAdmin ? `<div class="rail-item green ${admin ? 'active' : ''}" data-act="go-admin" data-tip="Panel de administración" data-tip-pos="right"><span class="rail-pill"></span><div class="rail-icon">${icon('shield')}</div></div>` : ''}`;
}

function renderSidebar() {
  if (!$('#sb-scroll')) return;
  const scroll = $('#sb-scroll');
  const top = scroll.scrollTop;
  const home = S.view.kind === 'home' || S.view.kind === 'dm' || S.view.kind === 'group' || S.view.kind === 'admin';
  $('#sb-header').innerHTML = home
    ? `<div class="sidebar-header dm"><button class="search-fake" data-act="quick-switch">Busca o inicia una conversación</button></div>`
    : `<header class="sidebar-header" data-act="server-menu"><span class="name">Charla LAN</span>${icon('chevron', 18)}</header>`;
  scroll.innerHTML = home ? dmListHTML() : channelListHTML();
  scroll.scrollTop = top;
  renderVoicePanel();
  renderUserPanel();
  applySpeaking();
}

function channelListHTML() {
  const text = S.channels.filter((c) => c.kind === 'text');
  const voiceCh = S.channels.filter((c) => c.kind === 'voice');
  const cat = (id, name, items) => {
    const collapsed = !!S.collapsed[id];
    return `<div class="category ${collapsed ? 'collapsed' : ''}" data-act="toggle-cat" data-cat="${id}">${icon('chevron', 12, 'class="chev"')}<span class="name">${name}</span><button class="add" data-act="create-channel" data-kind="${id}" data-tip="Crear canal">${icon('plus', 18)}</button></div>${items(collapsed)}`;
  };
  const gear = (c) => (canManageChannel(c) ? `<span class="actions"><button data-act="edit-channel" data-id="${c.id}" data-tip="Editar canal">${icon('gear', 16)}</button></span>` : '');
  return `<div class="server-banner"></div>
  ${cat('text', 'Canales de texto', (collapsed) => text.map((c) => {
    const key = `c:${c.id}`;
    const active = S.view.kind === 'channel' && S.view.id === c.id;
    const unread = isUnread(key);
    if (collapsed && !active && !unread) return '';
    const mentions = S.mentions[key] || 0;
    return `<div class="channel ${active ? 'active' : ''} ${unread && !active ? 'unread' : ''}" data-act="open-channel" data-id="${c.id}" data-ctx="channel">${icon('hash', 20, 'class="icon"')}<span class="label">${esc(c.name)}</span>${mentions ? `<span class="badge">${mentions}</span>` : ''}${gear(c)}</div>`;
  }).join('') || (collapsed ? '' : '<div class="empty-cat">No hay canales de texto.</div>'))}
  ${cat('voice', 'Canales de voz', (collapsed) => voiceCh.map((c) => {
    const room = `v:${c.id}`;
    const members = S.voice[room] || [];
    const active = S.view.kind === 'voice' && S.view.id === c.id;
    const connected = voice.room === room;
    if (collapsed && !connected && !members.length) return '';
    return `<div class="channel ${active || connected ? 'active' : ''}" data-act="open-voice" data-id="${c.id}" data-ctx="channel">${icon('speaker', 20, 'class="icon"')}<span class="label">${esc(c.name)}</span>${members.length ? `<span class="count">${members.length}</span>` : ''}${gear(c)}</div>
    ${members.length ? `<div class="voice-users">${members.map((m) => voiceUserHTML(m)).join('')}</div>` : ''}`;
  }).join('') || (collapsed ? '' : '<div class="empty-cat">No hay canales de voz.</div>'))}`;
}

function voiceUserHTML(m) {
  const u = user(m.userId);
  const flags = `${m.video ? icon('video', 16, 'class="cam"') : ''}${m.deafened ? icon('headphonesOff', 16) : m.muted ? icon('micOff', 16) : ''}`;
  return `<div class="voice-user" data-act="profile" data-user="${u.id}">${avatar(u, { size: 24, speak: true })}<span class="name">${esc(u.displayName)}</span><span class="flags">${flags}</span></div>`;
}

function dmListHTML() {
  const friendsActive = S.view.kind === 'home';
  const items = S.dmOrder.map((k) => {
    if (k.startsWith('g:')) {
      const g = groupOfKey(k);
      if (!g) return '';
      const active = S.view.kind === 'group' && S.view.id === g.id;
      const unread = S.dmUnread[k] || 0;
      const inCall = (S.voice[k] || []).length > 0;
      const sub = inCall ? '<span style="color:var(--green)">Llamada en curso</span>' : `${g.members.length} miembros`;
      return `<div class="dm-item ${active ? 'active' : ''} ${unread ? 'unread' : ''}" data-act="open-group" data-id="${g.id}" data-ctx="group">${groupAvatar(g, 32)}<div class="meta"><div class="name">${esc(groupName(g))}</div><div class="subtext">${sub}</div></div>${unread ? `<span class="pill-badge">${unread}</span>` : ''}<button class="dm-close" data-act="group-menu" data-id="${g.id}" data-tip="Opciones">${icon('more', 16)}</button></div>`;
    }
    const u = user(otherInDm(k));
    const active = S.view.kind === 'dm' && S.view.userId === u.id;
    const unread = S.dmUnread[k] || 0;
    const inCall = (S.voice[k] || []).length > 0;
    const sub = inCall ? '<span style="color:var(--green)">En llamada</span>' : esc(u.customStatus || '');
    return `<div class="dm-item ${active ? 'active' : ''} ${unread ? 'unread' : ''}" data-act="open-dm" data-user="${u.id}" data-ctx="user">${avatar(u, { size: 32, status: true, speak: true, ring: active ? 'var(--channel-selected)' : 'var(--bg-secondary)' })}<div class="meta"><div class="name">${esc(u.displayName)}${u.id === S.me.id ? ' <span style="font-size:12px;color:var(--text-muted)">(tú)</span>' : ''}</div>${sub ? `<div class="subtext">${sub}</div>` : ''}</div>${unread ? `<span class="pill-badge">${unread}</span>` : ''}</div>`;
  }).join('');
  return `<div class="dm-item friends ${friendsActive ? 'active' : ''}" data-act="go-home"><span class="ficon">${icon('people')}</span><div class="meta"><div class="name">Amigos</div></div></div>
  ${S.me?.isAdmin ? `<div class="dm-item friends ${S.view.kind === 'admin' ? 'active' : ''}" data-act="go-admin"><span class="ficon">${icon('shield')}</span><div class="meta"><div class="name">Administración</div></div></div>` : ''}
  <div class="dm-heading"><span>Mensajes directos</span><button data-act="new-group" data-tip="Crear MD o grupo">${icon('plus', 16)}</button></div>
  ${items || '<div style="padding:8px 18px;color:var(--text-muted);font-size:14px">Aún no tienes conversaciones. Abre una desde Amigos o crea un grupo con el botón +.</div>'}`;
}

function renderVoicePanel() {
  const el = $('#voice-panel');
  if (!el) return;
  if (!voice.active) {
    el.innerHTML = '';
    return;
  }
  const q = voice.connectionQuality();
  const label = q === 'connecting' ? 'Conectando…' : q === 'bad' ? 'Conexión inestable' : 'Voz conectada';
  const color = q === 'connecting' ? 'var(--yellow)' : q === 'bad' ? 'var(--red)' : 'var(--green)';
  el.innerHTML = `<div class="voice-panel"><div class="row"><div class="state"><div class="connected" style="color:${color}">${icon('signal', 20, 'class="signal"')}${label}</div><div class="where" data-act="open-voice-room">${esc(roomLabel(voice.room))}${voice.room.startsWith('v:') ? ' / Charla LAN' : ''}</div></div><button class="icon-btn" data-act="hangup" data-tip="Desconectar">${icon('hangup')}</button></div><div class="buttons"><button class="${voice.videoOn ? 'on' : ''}" data-act="toggle-video" data-tip="${voice.videoOn ? 'Apagar cámara' : 'Encender cámara'}">${icon(voice.videoOn ? 'video' : 'videoOff', 20)}<span>Vídeo</span></button></div></div>`;
}

function renderUserPanel() {
  const el = $('#user-panel');
  if (!el || !S.me) return;
  const me = S.me;
  const muted = voice.muted || voice.deafened;
  const st = me.status === 'invisible' ? 'Invisible' : STATUS_LABEL[me.status] || 'En línea';
  el.innerHTML = `<div class="me" data-act="status-menu" data-tip="${esc('Cambiar estado')}">${avatar(me, { size: 32, status: true, speak: true, ring: 'var(--bg-secondary-alt)' })}<div class="names"><div class="display">${esc(me.displayName)}</div><div class="tag">${esc(me.customStatus || st)}</div></div></div>
  <button class="icon-btn ${muted ? 'on' : ''}" data-act="toggle-mute" data-tip="${muted ? 'Activar micrófono' : 'Silenciar'}">${icon(muted ? 'micOff' : 'mic')}</button>
  <button class="icon-btn ${voice.deafened ? 'on' : ''}" data-act="toggle-deafen" data-tip="${voice.deafened ? 'Activar sonido' : 'Ensordecer'}">${icon(voice.deafened ? 'headphonesOff' : 'headphones')}</button>
  <button class="icon-btn" data-act="settings" data-tip="Ajustes de usuario">${icon('gear')}</button>`;
}

function renderMain() {
  const main = $('#main');
  if (!main) return;
  const v = S.view;
  if (v.kind === 'home') {
    main.innerHTML = `<header class="chat-header">${mobileMenuBtn()}<div class="title">${icon('people')}<h1>Amigos</h1></div><div class="divider"></div><div class="home-tabs">${['online', 'all'].map((t) => `<button class="tab ${S.homeTab === t ? 'active' : ''}" data-act="home-tab" data-tab="${t}">${t === 'online' ? 'En línea' : 'Todos'}</button>`).join('')}</div></header><div class="chat-body"><div class="home-main" id="home-main"></div><aside class="active-now" id="active-now"></aside></div>`;
    renderHome();
    return;
  }
  if (v.kind === 'voice') {
    main.innerHTML = `<header class="chat-header" id="chat-header"></header><div class="voice-channel-view" id="voice-view"></div>`;
    renderHeader();
    renderVoiceView();
    return;
  }
  if (v.kind === 'admin') {
    main.innerHTML = `<header class="chat-header">${mobileMenuBtn()}<div class="title">${icon('shield')}<h1>Administración</h1></div><div class="divider hide-mobile"></div><div class="topic hide-mobile">Usuarios, actividad y bloqueos de Charla</div><div class="tools"><button class="tool" data-act="admin-refresh" data-tip="Actualizar" data-tip-pos="bottom">${icon('refresh')}</button></div></header><div class="admin-view thin-scroll" id="admin-view"><div class="admin-loading">Cargando…</div></div>`;
    loadAdmin();
    return;
  }
  const key = currentKey();
  main.innerHTML = `<header class="chat-header" id="chat-header"></header>
  <div id="call-stage-slot"></div>
  <div class="chat-body">
    <div class="chat-column" id="chat-column">
      <div class="messages" id="messages"><div class="messages-inner" id="messages-inner"></div></div>
      <form class="composer-wrap" id="composer-form" autocomplete="off">
        <div id="composer-extra"></div>
        <div class="composer" id="composer">
          <div id="composer-uploads"></div>
          <div class="composer-row">
            <button type="button" class="composer-attach" data-act="attach" data-tip="Subir imagen">${icon('plusCircle')}</button>
            <div class="composer-input"><textarea id="composer-input" rows="1" maxlength="4000" placeholder="${esc(composerPlaceholder())}"></textarea></div>
            <div class="composer-buttons"><button type="button" class="emoji-btn" data-act="emoji-composer" data-tip="Seleccionar emoji"><span class="emoji-face">😀</span></button><button type="submit" class="send-btn" id="send-btn" data-tip="Enviar" aria-label="Enviar mensaje">${icon('send', 20)}</button></div>
          </div>
        </div>
        <div class="typing" id="typing"></div>
        <input type="file" id="file-input" accept="image/*" multiple hidden>
      </form>
    </div>
    <aside class="members thin-scroll" id="members" ${S.showMembers ? '' : 'hidden'}></aside>
    <div class="drawer-backdrop" data-act="close-drawer"></div>
  </div>`;
  const ta = $('#composer-input');
  ta.value = S.drafts[key] || '';
  autosize(ta);
  bindComposer();
  bindMessagesScroll();
  renderHeader();
  renderCallStage();
  renderMembers();
  renderComposerExtra();
  renderTyping();
  updateSendButton();
  attachVideos();
}

function updateSendButton() {
  const btn = $('#send-btn');
  const ta = $('#composer-input');
  if (!btn || !ta) return;
  const key = currentKey();
  btn.classList.toggle('ready', !!ta.value.trim() || S.uploads.some((u) => u.key === key));
}

function mobileMenuBtn() {
  return `<button class="icon-btn mobile-only nav-btn" data-act="toggle-nav" aria-label="Abrir menú">${icon('menu')}</button>`;
}

function composerPlaceholder() {
  if (S.view.kind === 'channel') return `Enviar mensaje a #${channelById(S.view.id)?.name || ''}`;
  if (S.view.kind === 'dm') return `Enviar mensaje a @${user(S.view.userId).displayName}`;
  if (S.view.kind === 'group') return `Enviar mensaje a ${groupName(groupById(S.view.id))}`;
  return '';
}

function callToolsHTML(kind, id) {
  const attr = kind === 'group' ? `data-group="${id}"` : `data-user="${id}"`;
  return `<button class="tool" data-act="call" ${attr} data-tip="Iniciar llamada de voz" data-tip-pos="bottom">${icon('phone')}</button><button class="tool" data-act="video-call" ${attr} data-tip="Iniciar videollamada" data-tip-pos="bottom">${icon('video')}</button>`;
}

function commonToolsHTML(membersLabel) {
  const membersOn = isNarrow() ? S.membersDrawer : S.showMembers;
  return `<button class="tool hide-mobile ${S.panel?.kind === 'pins' ? 'active' : ''}" data-act="pins" data-tip="Mensajes fijados" data-tip-pos="bottom">${icon('pin')}</button><button class="tool ${membersOn ? 'active' : ''}" data-act="toggle-members" data-tip="${membersOn ? 'Ocultar' : 'Mostrar'} ${membersLabel}" data-tip-pos="bottom">${icon('people')}</button>${searchBoxHTML()}<button class="tool mobile-only" data-act="mobile-more" data-tip="Más" data-tip-pos="bottom">${icon('more')}</button>`;
}

function renderHeader() {
  const el = $('#chat-header');
  if (!el) return;
  const v = S.view;
  if (v.kind === 'channel') {
    const c = channelById(v.id);
    el.innerHTML = `${mobileMenuBtn()}<div class="title" ${canManageChannel(c) ? `data-act="edit-channel" data-id="${c.id}" style="cursor:pointer"` : ''}>${icon('hash')}<h1>${esc(c?.name)}</h1></div>${c?.topic ? `<div class="divider hide-mobile"></div><div class="topic hide-mobile" title="${esc(c.topic)}">${esc(c.topic)}</div>` : '<div class="topic"></div>'}
    <div class="tools">${commonToolsHTML('lista de miembros')}</div>`;
  } else if (v.kind === 'dm') {
    const u = user(v.userId);
    const st = statusOf(u.id);
    el.innerHTML = `${mobileMenuBtn()}<div class="title" data-act="profile" data-user="${u.id}" style="cursor:pointer">${avatar(u, { size: 24, status: true, ring: 'var(--bg-primary)' })}<h1>${esc(u.displayName)}</h1></div><div class="topic hide-mobile" style="font-size:12px">${st === 'offline' && u.lastSeen ? `Visto ${esc(sinceText(u.lastSeen))}` : esc(STATUS_LABEL[st])}</div>
    <div class="tools">${u.id !== S.me.id ? callToolsHTML('dm', u.id) : ''}${commonToolsHTML('perfil de usuario')}</div>`;
  } else if (v.kind === 'group') {
    const g = groupById(v.id);
    el.innerHTML = `${mobileMenuBtn()}<div class="title" data-act="rename-group" data-id="${v.id}" style="cursor:pointer" data-tip="Cambiar el nombre del grupo" data-tip-pos="bottom">${groupAvatar(g, 24)}<h1>${esc(groupName(g))}</h1></div><div class="topic hide-mobile" style="font-size:12px">${g ? `${g.members.length} miembros` : ''}</div>
    <div class="tools">${callToolsHTML('group', v.id)}<button class="tool hide-mobile" data-act="group-add" data-id="${v.id}" data-tip="Añadir amigos al grupo" data-tip-pos="bottom">${icon('groupAdd')}</button>${commonToolsHTML('lista de miembros')}</div>`;
  } else if (v.kind === 'voice') {
    const c = channelById(v.id);
    el.innerHTML = `${mobileMenuBtn()}<div class="title" ${canManageChannel(c) ? `data-act="edit-channel" data-id="${c.id}" style="cursor:pointer"` : ''}>${icon('speaker')}<h1>${esc(c?.name)}</h1></div><div class="topic"></div>`;
  }
  const search = $('#header-search-input');
  if (search) search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') openSearch(search.value);
    if (e.key === 'Escape') {
      search.value = '';
      search.blur();
      closePanel();
    }
  });
}

function searchBoxHTML() {
  return `<label class="header-search">${''}<input id="header-search-input" placeholder="Buscar" value="${esc(S.panel?.kind === 'search' ? S.panel.q : '')}">${icon('search', 16)}</label>`;
}

function renderMembers() {
  const el = $('#members');
  if (!el) return;
  const narrow = isNarrow();
  el.classList.toggle('force', narrow && S.membersDrawer);
  el.parentElement?.classList.toggle('drawer-open', narrow && S.membersDrawer);
  el.hidden = narrow ? !S.membersDrawer : !S.showMembers;
  if (el.hidden) return;
  if (S.view.kind === 'group') {
    const g = groupById(S.view.id);
    if (!g) return;
    el.style.padding = '';
    const members = g.members.map((id) => user(id)).sort((a, b) => (statusOf(a.id) === 'offline') - (statusOf(b.id) === 'offline') || a.displayName.localeCompare(b.displayName, 'es'));
    el.innerHTML = `<h3>Miembros — ${members.length}</h3>${members.map((u) => {
      const on = statusOf(u.id) !== 'offline';
      const inCall = (S.voice[`g:${g.id}`] || []).some((m) => m.userId === u.id);
      const activity = inCall ? `${icon('speaker', 12, 'style="vertical-align:-1px"')} En la llamada` : u.customStatus ? esc(u.customStatus) : '';
      return `<div class="member ${on ? 'online' : 'offline'}" data-act="profile" data-user="${u.id}" data-ctx="user">${avatar(u, { size: 32, status: true, speak: true })}<div class="meta"><div class="name">${esc(u.displayName)}${u.id === g.ownerId ? icon('crown', 14, 'class="crown" data-tip="Propietario del grupo"') : ''}</div>${activity ? `<div class="activity">${activity}</div>` : ''}</div>${(g.ownerId === S.me.id || S.me.isAdmin) && u.id !== g.ownerId ? `<button class="member-x" data-act="group-kick" data-id="${g.id}" data-user="${u.id}" data-tip="Quitar del grupo">${icon('x', 16)}</button>` : ''}</div>`;
    }).join('')}<div class="member-add"><button class="btn secondary small" data-act="group-add" data-id="${g.id}">${icon('groupAdd', 16)} Añadir amigos</button></div>`;
    applySpeaking();
    return;
  }
  if (S.view.kind === 'dm') {
    const u = user(S.view.userId);
    el.style.padding = '0';
    el.innerHTML = profileHTML(u, { panel: true });
    return;
  }
  el.style.padding = '';
  const all = [...S.users.values()];
  const online = all.filter((u) => statusOf(u.id) !== 'offline').sort((a, b) => a.displayName.localeCompare(b.displayName, 'es'));
  const offline = all.filter((u) => statusOf(u.id) === 'offline').sort((a, b) => a.displayName.localeCompare(b.displayName, 'es'));
  const row = (u, on) => {
    const room = voiceRoomOf(u.id);
    let activity = '';
    if (on && room && room.startsWith('v:')) activity = `${icon('speaker', 12, 'style="vertical-align:-1px"')} En voz: <b>${esc(roomLabel(room))}</b>`;
    else if (on && room) activity = 'En una llamada';
    else if (u.customStatus) activity = esc(u.customStatus);
    return `<div class="member ${on ? 'online' : 'offline'}" data-act="profile" data-user="${u.id}" data-ctx="user">${avatar(u, { size: 32, status: true, speak: true })}<div class="meta"><div class="name">${esc(u.displayName)}${u.isAdmin ? icon('crown', 14, 'class="crown" data-tip="Administrador"') : ''}</div>${activity ? `<div class="activity">${activity}</div>` : ''}</div></div>`;
  };
  el.innerHTML = `<h3>En línea — ${online.length}</h3>${online.map((u) => row(u, true)).join('')}${offline.length ? `<h3>Desconectado — ${offline.length}</h3>${offline.map((u) => row(u, false)).join('')}` : ''}`;
  applySpeaking();
}

function renderHome() {
  const el = $('#home-main');
  if (!el) return;
  const q = S.homeQuery.toLowerCase();
  const list = [...S.users.values()]
    .filter((u) => u.id !== S.me.id)
    .filter((u) => S.homeTab === 'all' || statusOf(u.id) !== 'offline')
    .filter((u) => !q || u.displayName.toLowerCase().includes(q) || u.username.toLowerCase().includes(q))
    .sort((a, b) => (statusOf(a.id) === 'offline') - (statusOf(b.id) === 'offline') || a.displayName.localeCompare(b.displayName, 'es'));
  const focused = document.activeElement?.id === 'people-search';
  el.innerHTML = `<div class="people thin-scroll"><label class="people-search"><input id="people-search" placeholder="Buscar" value="${esc(S.homeQuery)}">${icon('search', 20)}</label>
  <h2>${S.homeTab === 'online' ? 'En línea' : 'Todos los usuarios'} — ${list.length}</h2>
  ${list.map((u) => {
    const st = statusOf(u.id);
    const sub = u.customStatus || (st === 'offline' && u.lastSeen ? `Visto ${sinceText(u.lastSeen)}` : STATUS_LABEL[st]);
    return `<div class="person" data-act="open-dm" data-user="${u.id}" data-ctx="user">${avatar(u, { size: 32, status: true })}<div class="meta"><div class="name">${esc(u.displayName)}<span>${esc(u.username)}</span></div><div class="sub">${esc(sub)}</div></div><div class="actions"><button class="round-btn hide-mobile" data-act="open-dm" data-user="${u.id}" data-tip="Mensaje">${icon('chat', 20)}</button><button class="round-btn" data-act="call" data-user="${u.id}" data-tip="Llamar">${icon('phone', 20)}</button><button class="round-btn" data-act="video-call" data-user="${u.id}" data-tip="Videollamada">${icon('video', 20)}</button><button class="round-btn" data-act="user-menu" data-user="${u.id}" data-tip="Más">${icon('more', 20)}</button></div></div>`;
  }).join('') || `<div class="active-empty" style="margin-top:80px"><h3>${S.homeTab === 'online' ? 'No hay nadie más en línea ahora mismo.' : 'Todavía no hay nadie más registrado.'}</h3><p>Comparte el enlace de Charla para que se unan.</p></div>`}</div>`;
  const input = $('#people-search');
  input.addEventListener('input', () => {
    S.homeQuery = input.value;
    renderHome();
  });
  if (focused) {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  const act = $('#active-now');
  if (act) {
    const rooms = Object.entries(S.voice).filter(([room, m]) => m.length && (room.startsWith('v:') || room.startsWith('g:') || m.some((x) => x.userId === S.me.id)));
    act.innerHTML = `<h2>Activo ahora</h2>${rooms.length ? rooms.map(([room, members]) => {
      const first = user(members[0].userId);
      return `<div class="active-card" data-act="${room.startsWith('v:') ? 'open-voice' : room.startsWith('g:') ? 'open-group' : 'open-dm'}" data-id="${room.split(':')[1]}" data-user="${room.startsWith('d:') ? otherInDm(room) : ''}"><div class="head">${avatar(first, { size: 32, status: true })}<div><div class="who">${esc(first.displayName)}${members.length > 1 ? ` y ${members.length - 1} más` : ''}</div><div class="what">${icon('speaker', 12, 'style="vertical-align:-1px"')} ${esc(roomLabel(room))}</div></div></div><div class="faces">${members.map((m) => avatar(user(m.userId), { size: 24, speak: true })).join('')}</div></div>`;
    }).join('') : `<div class="active-empty"><h3>Por ahora está tranquilo…</h3><p>Cuando alguien entre en un canal de voz, lo verás aquí.</p></div>`}`;
  }
  applySpeaking();
}

function callTimer(room) {
  const t = S.callStartedAt[room];
  if (!t) return '';
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h ? h + ':' : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(sec).padStart(2, '0')}`;
}

setInterval(() => {
  for (const el of $$('[data-timer]')) el.textContent = callTimer(el.dataset.timer);
}, 1000);

function memberHasVideo(member) {
  if (!member) return false;
  if (member.userId === S.me.id) return voice.videoOn;
  return !!member.video;
}

function tileHTML(userId, member, extra = '') {
  const u = user(userId);
  const flags = member && (member.deafened ? icon('headphonesOff', 14) : member.muted ? icon('micOff', 14) : '');
  const video = memberHasVideo(member);
  const focused = S.focusTile === u.id;
  const cls = `call-tile ${extra} ${video ? 'has-video' : ''} ${focused ? 'focused' : ''}`;
  const inner = video ? `<div class="tile-video" data-video-for="${u.id}"></div>` : avatar(u, { size: 80 });
  return `<div class="${cls}" data-speak="${u.id}" data-act="${video ? 'tile-focus' : 'profile'}" data-user="${u.id}">${inner}<div class="label">${flags || ''}${esc(u.displayName)}${u.id === S.me.id ? ' (tú)' : ''}</div></div>`;
}

function tilesHTML(members, extraHTML = '') {
  const focusOn = S.focusTile && members.some((m) => m.userId === S.focusTile && memberHasVideo(m));
  return `<div class="call-tiles ${focusOn ? 'has-focus' : ''} count-${Math.min(members.length + (extraHTML ? 1 : 0), 9)}">${members.map((m) => tileHTML(m.userId, m)).join('')}${extraHTML}</div>`;
}

function controlsHTML() {
  const muted = voice.muted || voice.deafened;
  const canFlip = voice.videoOn && isTouch();
  return `<div class="call-controls"><button class="${voice.videoOn ? 'cam-on' : ''}" data-act="toggle-video" data-tip="${voice.videoOn ? 'Apagar cámara' : 'Encender cámara'}">${icon(voice.videoOn ? 'video' : 'videoOff')}</button>${canFlip ? `<button data-act="flip-camera" data-tip="Cambiar de cámara">${icon('flip')}</button>` : ''}<button class="${muted ? 'on' : ''}" data-act="toggle-mute" data-tip="${muted ? 'Activar micrófono' : 'Silenciar'}">${icon(muted ? 'micOff' : 'mic')}</button><button class="${voice.deafened ? 'on' : ''}" data-act="toggle-deafen" data-tip="${voice.deafened ? 'Activar sonido' : 'Ensordecer'}">${icon(voice.deafened ? 'headphonesOff' : 'headphones')}</button><button class="hide-mobile" data-act="call-fullscreen" data-tip="Pantalla completa">${icon('fullscreen')}</button><button class="hang" data-act="hangup" data-tip="Desconectar">${icon('hangup')}</button></div>`;
}

function renderCallStage() {
  const slot = $('#call-stage-slot');
  if (!slot) return;
  if (S.view.kind !== 'dm' && S.view.kind !== 'group') {
    slot.innerHTML = '';
    return;
  }
  const room = currentKey();
  const members = S.voice[room] || [];
  const inRoom = voice.room === room;
  if (!members.length && !inRoom) {
    slot.innerHTML = '';
    return;
  }
  const isGroup = S.view.kind === 'group';
  const other = isGroup ? null : S.view.userId;
  const waiting = !isGroup && inRoom && S.outgoing && S.outgoing.to === other && !members.some((m) => m.userId === other) ? tileHTML(other, null, 'waiting') : '';
  const joinAttr = isGroup ? `data-group="${S.view.id}"` : `data-user="${other}"`;
  const joinBtn = !inRoom ? `<div class="call-controls"><button class="join" data-act="call" ${joinAttr} data-tip="Unirse con voz">${icon('phone')}</button><button class="join" data-act="video-call" ${joinAttr} data-tip="Unirse con vídeo">${icon('video')}</button></div>` : controlsHTML();
  const anyVideo = members.some((m) => memberHasVideo(m));
  const title = inRoom ? (waiting ? 'Llamando…' : 'En llamada') : isGroup ? 'Hay una llamada en curso' : `${esc(user(other).displayName)} está en una llamada`;
  slot.innerHTML = `<div class="call-stage ${anyVideo ? 'video' : ''}" id="call-stage"><div class="call-top">${icon(anyVideo ? 'video' : 'phone', 22)}<span>${title}</span><span class="timer" data-timer="${room}">${callTimer(room)}</span></div>${tilesHTML(members, waiting)}${joinBtn}</div>`;
  applySpeaking();
  attachVideos();
}

function renderVoiceView() {
  const el = $('#voice-view');
  if (!el || S.view.kind !== 'voice') return;
  const room = `v:${S.view.id}`;
  const c = channelById(S.view.id);
  const members = S.voice[room] || [];
  const inRoom = voice.room === room;
  if (!members.length && !inRoom) {
    el.innerHTML = `<div class="voice-empty"><div class="voice-empty-icon">${icon('speaker', 40)}</div><h2>${esc(c?.name)}</h2><p>Nadie está aquí todavía.</p><div class="voice-empty-actions"><button class="btn success" data-act="join-voice" data-id="${c?.id}">${icon('phone', 18)} Unirse a la voz</button><button class="btn secondary" data-act="join-voice" data-video="1" data-id="${c?.id}">${icon('video', 18)} Con cámara</button></div></div>`;
    return;
  }
  el.innerHTML = `${tilesHTML(members)}${inRoom ? controlsHTML() : `<div class="call-controls"><button class="btn success pill" data-act="join-voice" data-id="${c?.id}">${icon('phone', 18)} Unirse a la voz</button></div>`}`;
  applySpeaking();
  attachVideos();
}

const videoEls = new Map();

function videoElementFor(key, make) {
  let el = videoEls.get(key);
  if (!el) {
    el = make();
    videoEls.set(key, el);
  }
  return el;
}

function attachVideos() {
  const containers = $$('[data-video-for]');
  const used = new Set();
  for (const box of containers) {
    const id = Number(box.dataset.videoFor);
    if (id === S.me?.id) {
      if (!voice.camStream) {
        box.innerHTML = `<div class="video-wait">${icon('videoOff', 28)}</div>`;
        continue;
      }
      const el = videoElementFor('me', () => {
        const v = document.createElement('video');
        v.muted = true;
        v.playsInline = true;
        v.autoplay = true;
        return v;
      });
      if (el.srcObject !== voice.camStream) el.srcObject = voice.camStream;
      el.classList.toggle('mirror', voice.facing === 'user');
      if (el.parentElement !== box) box.replaceChildren(el);
      el.play().catch(() => {});
      used.add('me');
      continue;
    }
    const src = voice.remoteVideo(id);
    if (src && src.kind === 'stream') {
      const key = `p:${id}`;
      const el = videoElementFor(key, () => {
        const v = document.createElement('video');
        v.muted = true;
        v.playsInline = true;
        v.autoplay = true;
        return v;
      });
      if (el.srcObject !== src.stream) el.srcObject = src.stream;
      if (el.parentElement !== box) box.replaceChildren(el);
      el.play().catch(() => {});
      used.add(key);
    } else if (src && src.kind === 'img') {
      const key = `r:${id}`;
      const el = videoElementFor(key, () => {
        const img = document.createElement('img');
        img.alt = '';
        img.dataset.relayVideo = String(id);
        return img;
      });
      if (el.src !== src.url) el.src = src.url;
      if (el.parentElement !== box) box.replaceChildren(el);
      used.add(key);
    } else if (!box.querySelector('.video-wait')) {
      box.innerHTML = `<div class="video-wait">${avatar(user(id), { size: 64 })}<span>Conectando vídeo…</span></div>`;
    }
  }
  for (const [key, el] of videoEls) {
    if (used.has(key)) continue;
    if (el.isConnected) el.remove();
    if (!voice.active || (key === 'me' && !voice.camStream)) {
      if (el.tagName === 'VIDEO') el.srcObject = null;
      videoEls.delete(key);
    }
  }
}

function isAtBottom() {
  const el = $('#messages');
  if (!el) return false;
  return el.scrollHeight - el.scrollTop - el.clientHeight < 40;
}

function bindMessagesScroll() {
  const el = $('#messages');
  el.addEventListener('scroll', () => {
    if (el.scrollTop < 300) loadOlder();
    const key = currentKey();
    if (isAtBottom() && key && isUnread(key) && !document.hidden) {
      markRead(key);
      S.newDividerId = S.newDividerId;
    }
    renderJumpBar();
  }, { passive: true });
}

function renderJumpBar() {
  const col = $('#chat-column');
  if (!col) return;
  let bar = $('#jump-bar');
  const show = !isAtBottom() && $('#messages').scrollHeight - $('#messages').scrollTop - $('#messages').clientHeight > 1200;
  if (show && !bar) {
    bar = document.createElement('div');
    bar.id = 'jump-bar';
    bar.className = 'new-bar';
    bar.style.cssText = 'top:auto;bottom:76px;border-radius:8px;';
    bar.innerHTML = '<span>Estás viendo mensajes antiguos</span><span>Ir al presente</span>';
    bar.addEventListener('click', () => {
      const m = $('#messages');
      m.scrollTop = m.scrollHeight;
    });
    col.appendChild(bar);
  } else if (!show && bar) bar.remove();
}

function renderMessages(opts = {}) {
  const inner = $('#messages-inner');
  const scroller = $('#messages');
  if (!inner || !scroller) return;
  const key = currentKey();
  const box = S.msgs.get(key);
  const atBottom = isAtBottom();
  const fromBottom = scroller.scrollHeight - scroller.scrollTop;
  if (!box || (box.loading && !box.list.length)) {
    inner.innerHTML = `<div style="padding:16px">${Array.from({ length: 8 }, (_, i) => `<div style="display:flex;gap:16px;margin:22px 0;opacity:${0.5 - i * 0.05}"><div style="width:40px;height:40px;border-radius:50%;background:var(--bg-accent);flex-shrink:0"></div><div style="flex:1"><div style="width:${80 + (i * 37) % 90}px;height:14px;border-radius:7px;background:var(--bg-accent);margin-bottom:10px"></div><div style="width:${40 + (i * 23) % 50}%;height:12px;border-radius:6px;background:var(--bg-mod-selected)"></div></div></div>`).join('')}</div>`;
    return;
  }
  let html = '';
  if (!box.hasMore) html += welcomeHTML();
  else html += '<div class="load-more">Cargando mensajes…</div>';
  let prev = null;
  let dividerPlaced = false;
  for (const m of box.list) {
    const d = new Date(m.createdAt);
    let forceStart = false;
    if (!prev || !sameDay(new Date(prev.createdAt), d)) {
      html += `<div class="date-divider"><span>${esc(dayFmt.format(d))}</span></div>`;
      forceStart = true;
    }
    if (!dividerPlaced && S.newDividerId != null && !m.pending && m.id > S.newDividerId && m.authorId !== S.me.id) {
      html += '<div class="new-divider"><span>Nuevos</span></div>';
      dividerPlaced = true;
      forceStart = true;
    }
    html += messageHTML(m, prev, { forceStart });
    prev = m;
  }
  inner.innerHTML = html;
  if (S.editing) {
    const ta = $(`#edit-${S.editing}`);
    if (ta) {
      autosize(ta);
      bindEdit(ta, S.editing);
    }
  }
  if (opts.stick || atBottom) scroller.scrollTop = scroller.scrollHeight;
  else if (opts.preserve) scroller.scrollTop = scroller.scrollHeight - fromBottom;
  for (const img of $$('img[data-fix]', inner)) img.addEventListener('load', () => { if (isAtBottom() || opts.stick) scroller.scrollTop = scroller.scrollHeight; }, { once: true });
  applySpeaking();
  renderJumpBar();
}

function welcomeHTML() {
  if (S.view.kind === 'channel') {
    const c = channelById(S.view.id);
    return `<div class="welcome"><div class="big-icon">${icon('hash', 42)}</div><h2>¡Te damos la bienvenida a #${esc(c?.name)}!</h2><p>Este es el comienzo del canal #${esc(c?.name)}.</p>${canManageChannel(c) ? `<div class="actions"><button class="btn secondary small" data-act="edit-channel" data-id="${c.id}">${icon('pencil', 16)} Editar canal</button></div>` : ''}</div>`;
  }
  if (S.view.kind === 'group') {
    const g = groupById(S.view.id);
    return `<div class="welcome">${groupAvatar(g, 80)}<h2>${esc(groupName(g))}</h2><p>Te damos la bienvenida al principio del grupo <b>${esc(groupName(g))}</b>.</p><div class="actions"><button class="btn secondary small" data-act="group-add" data-id="${g?.id}">${icon('groupAdd', 16)} Añadir amigos</button><button class="btn secondary small" data-act="call" data-group="${g?.id}">${icon('phone', 16)} Llamar</button><button class="btn secondary small" data-act="video-call" data-group="${g?.id}">${icon('video', 16)} Videollamada</button></div></div>`;
  }
  const u = user(S.view.userId);
  return `<div class="welcome">${avatar(u, { size: 80 })}<h2>${esc(u.displayName)}</h2><div class="uname">${esc(u.username)}</div><p>${u.id === S.me.id ? 'Este es tu espacio personal. Úsalo para guardar notas, enlaces o fotos.' : `Este es el principio de tu historial de mensajes directos con <b>${esc(u.displayName)}</b>.`}</p>${u.id !== S.me.id ? `<div class="actions"><button class="btn secondary small" data-act="call" data-user="${u.id}">${icon('phone', 16)} Llamar</button><button class="btn secondary small" data-act="video-call" data-user="${u.id}">${icon('video', 16)} Videollamada</button></div>` : ''}</div>`;
}

function messageHTML(m, prev, opts = {}) {
  const u = user(m.authorId);
  const start = opts.forceStart || !prev || prev.authorId !== m.authorId || m.createdAt - prev.createdAt > 7 * 60 * 1000 || !!m.replyTo || prev.pending !== m.pending && false;
  const mine = m.authorId === S.me.id;
  const mentioned = mentionsMe(m);
  const cls = ['msg', start ? 'start' : '', mentioned ? 'mentioned' : '', m.pending ? 'pending' : '', m.failed ? 'failed' : '', m.replyTo ? 'has-reply' : ''].join(' ');
  let reply = '';
  if (m.replyTo) {
    if (m.replyTo.deleted) reply = `<div class="msg-reply"><span class="rtext"><i>El mensaje original fue eliminado</i></span></div>`;
    else {
      const ru = user(m.replyTo.authorId);
      const text = m.replyTo.content ? esc(plainPreview(m.replyTo.content).slice(0, 120)) : m.replyTo.hasAttachment ? `<i>Haz clic para ver el archivo adjunto</i> ${icon('image', 14, 'style="vertical-align:-2px"')}` : '';
      reply = `<div class="msg-reply">${avatar(ru, { size: 16 })}<span class="rname" data-act="profile" data-user="${ru.id}">@${esc(ru.displayName)}</span><span class="rtext" data-act="jump" data-id="${m.replyTo.id}">${text}</span></div>`;
    }
  }
  const head = start
    ? `<div class="msg-avatar" data-act="profile" data-user="${u.id}">${avatar(u, { size: 40 })}</div><h3 class="msg-header"><span class="msg-name" data-act="profile" data-user="${u.id}">${esc(u.displayName)}</span><time class="msg-time" title="${esc(fullStamp(m.createdAt))}">${esc(stamp(m.createdAt))}</time>${m.pinned ? `<span class="pinned-mark" data-tip="Fijado">${icon('pin', 14)}</span>` : ''}</h3>`
    : `<time class="msg-side-time" title="${esc(fullStamp(m.createdAt))}">${esc(timeFmt.format(new Date(m.createdAt)))}</time>`;
  let body = '';
  if (S.editing === m.id) {
    body = `<div class="msg-edit"><div class="box"><textarea id="edit-${m.id}" rows="1">${esc(m.content)}</textarea></div><div class="help">escape para <button type="button" data-act="edit-cancel">cancelar</button> • intro para <button type="button" data-act="edit-save" data-id="${m.id}">guardar</button></div></div>`;
  } else if (m.content) {
    const jumbo = isOnlyEmoji(m.content);
    body = `<div class="msg-content ${jumbo ? 'jumbo' : ''}">${jumbo ? `<span class="emoji-char">${esc(m.content.trim())}</span>` : md(m.content)}${m.editedAt ? `<span class="edited" title="${esc(fullStamp(m.editedAt))}">(editado)</span>` : ''}</div>`;
  }
  let attach = '';
  if (m.attachment) {
    const a = m.attachment;
    let w = a.width || 400;
    let h = a.height || 300;
    const scale = Math.min(1, 400 / w, 350 / h);
    w = Math.round(w * scale);
    h = Math.round(h * scale);
    attach = `<a class="msg-attachment" href="${esc(a.url)}" data-act="lightbox" data-src="${esc(a.url)}" data-name="${esc(a.name)}" style="width:${w}px;max-width:100%"><img src="${esc(a.url)}" alt="${esc(a.name)}" width="${w}" height="${h}" data-fix></a>`;
  }
  const reactions = m.reactions && m.reactions.length
    ? `<div class="msg-reactions">${m.reactions.map((r) => `<button class="reaction ${r.users.includes(S.me.id) ? 'me' : ''}" data-act="react" data-emoji="${esc(r.emoji)}" data-tip="${esc(r.users.map((id) => user(id).displayName).join(', '))} reaccionó con ${esc(r.emoji)}"><span>${esc(r.emoji)}</span><span class="count">${r.users.length}</span></button>`).join('')}<button class="reaction add" data-act="react-pick" data-tip="Añadir reacción">${icon('reactAdd', 18)}</button></div>`
    : '';
  const toolbar = m.pending || opts.preview ? '' : `<div class="msg-toolbar">${QUICK_REACTIONS.map((e) => `<button class="quick" data-act="react" data-emoji="${e}" data-tip="Reaccionar con ${e}">${e}</button>`).join('')}<button data-act="react-pick" data-tip="Añadir reacción">${icon('reactAdd', 20)}</button>${mine ? `<button data-act="edit" data-tip="Editar">${icon('pencil', 20)}</button>` : ''}<button data-act="reply" data-tip="Responder">${icon('reply', 20)}</button><button data-act="more" data-tip="Más">${icon('more', 20)}</button></div>`;
  return `<div class="${cls}" data-id="${m.id}" id="m-${m.id}">${reply}${head}${body}${attach}${reactions}${toolbar}</div>`;
}

function renderTyping() {
  const el = $('#typing');
  if (!el) return;
  const map = S.typing.get(currentKey());
  const ids = map ? [...map.keys()] : [];
  if (!ids.length) {
    el.innerHTML = '';
    return;
  }
  const names = ids.map((id) => `<b>${esc(user(id).displayName)}</b>`);
  let text;
  if (names.length === 1) text = `${names[0]} está escribiendo…`;
  else if (names.length === 2) text = `${names[0]} y ${names[1]} están escribiendo…`;
  else if (names.length === 3) text = `${names[0]}, ${names[1]} y ${names[2]} están escribiendo…`;
  else text = 'Varias personas están escribiendo…';
  el.innerHTML = `<span class="typing-dots"><i></i><i></i><i></i></span><span>${text}</span>`;
}

function renderComposerExtra() {
  const extra = $('#composer-extra');
  const composer = $('#composer');
  if (!extra || !composer) return;
  let html = '';
  if (S.replyTo) {
    const m = S.msgs.get(currentKey())?.list.find((x) => x.id === S.replyTo);
    if (m) html = `<div class="composer-bar"><span>Respondiendo a <b>${esc(user(m.authorId).displayName)}</b></span><button type="button" class="close" data-act="cancel-reply">${icon('x', 12)}</button></div>`;
  }
  if (S.ac && S.ac.items.length) {
    html += `<div class="autocomplete"><h5>Miembros</h5>${S.ac.items.map((it, i) => `<div class="opt ${i === S.ac.sel ? 'sel' : ''}" data-ac="${i}">${it.user ? avatar(it.user, { size: 24, status: true }) : `<span style="width:24px;text-align:center">@</span>`}<span class="n">${esc(it.label)}</span><span class="u">${esc(it.hint)}</span></div>`).join('')}</div>`;
  }
  extra.innerHTML = html;
  composer.classList.toggle('with-bar', !!S.replyTo);
  for (const opt of $$('[data-ac]', extra)) opt.addEventListener('mousedown', (e) => {
    e.preventDefault();
    S.ac.sel = Number(opt.dataset.ac);
    applyAutocomplete();
  });
  const up = $('#composer-uploads');
  if (up) {
    up.innerHTML = S.uploads.length
      ? `<div class="composer-uploads">${S.uploads.map((u) => `<div class="upload-card" data-upload="${u.id}"><div class="thumb"><img src="${u.preview}" alt=""></div><div class="fname">${esc(u.file.name)}</div>${u.done ? '' : `<div class="progress"><i style="width:${Math.round(u.progress * 100)}%"></i></div>`}<div class="tools"><button type="button" data-act="remove-upload" data-id="${u.id}" data-tip="Quitar archivo">${icon('trash', 20)}</button></div></div>`).join('')}</div>`
      : '';
  }
}

function autosize(ta) {
  ta.style.height = 'auto';
  ta.style.height = Math.min(ta.scrollHeight, window.innerHeight * 0.5) + 'px';
}

function bindComposer() {
  const form = $('#composer-form');
  const ta = $('#composer-input');
  const fileInput = $('#file-input');
  const sendBtn = $('#send-btn');
  sendBtn.addEventListener('mousedown', (e) => e.preventDefault());
  ta.addEventListener('input', () => {
    autosize(ta);
    updateSendButton();
    S.drafts[currentKey()] = ta.value;
    updateAutocomplete(ta);
    if (ta.value.trim() && Date.now() - S.lastTypingSent > 3500) {
      S.lastTypingSent = Date.now();
      wsSend({ type: 'typing', channel: currentKey() });
    }
  });
  ta.addEventListener('keydown', (e) => {
    if (S.ac && S.ac.items.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        S.ac.sel = (S.ac.sel + (e.key === 'ArrowDown' ? 1 : -1) + S.ac.items.length) % S.ac.items.length;
        renderComposerExtra();
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        applyAutocomplete();
        return;
      }
      if (e.key === 'Escape') {
        S.ac = null;
        renderComposerExtra();
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !isTouch()) {
      e.preventDefault();
      sendMessage();
    } else if (e.key === 'Escape' && S.replyTo) {
      S.replyTo = null;
      renderComposerExtra();
    } else if (e.key === 'ArrowUp' && !ta.value) {
      const box = S.msgs.get(currentKey());
      const last = box?.list.filter((m) => m.authorId === S.me.id && !m.pending).at(-1);
      if (last) {
        e.preventDefault();
        startEdit(last.id);
      }
    }
  });
  ta.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) {
      e.preventDefault();
      addUploads(files);
    }
  });
  ta.addEventListener('blur', () => setTimeout(() => {
    if (S.ac) {
      S.ac = null;
      renderComposerExtra();
    }
  }, 150));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    sendMessage();
    if (isTouch()) ta.focus();
  });
  fileInput.addEventListener('change', () => {
    addUploads([...fileInput.files]);
    fileInput.value = '';
  });
}

function updateAutocomplete(ta) {
  const before = ta.value.slice(0, ta.selectionStart);
  const m = before.match(/(^|\s)@([a-z0-9_.]{0,32})$/i);
  if (!m) {
    if (S.ac) {
      S.ac = null;
      renderComposerExtra();
    }
    return;
  }
  const q = m[2].toLowerCase();
  const users = [...S.users.values()]
    .filter((u) => u.username.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q))
    .sort((a, b) => (statusOf(a.id) === 'offline') - (statusOf(b.id) === 'offline') || a.displayName.localeCompare(b.displayName, 'es'))
    .slice(0, 8)
    .map((u) => ({ user: u, label: u.displayName, hint: u.username, insert: '@' + u.username }));
  if (S.view.kind === 'channel' && 'everyone'.startsWith(q)) users.push({ label: '@everyone', hint: 'Notificar a todos', insert: '@everyone' });
  S.ac = { items: users, sel: 0, start: before.length - m[2].length - 1 };
  renderComposerExtra();
}

function applyAutocomplete() {
  const ta = $('#composer-input');
  const item = S.ac.items[S.ac.sel];
  if (!item) return;
  const caret = ta.selectionStart;
  ta.value = ta.value.slice(0, S.ac.start) + item.insert + ' ' + ta.value.slice(caret);
  const pos = S.ac.start + item.insert.length + 1;
  ta.setSelectionRange(pos, pos);
  S.ac = null;
  renderComposerExtra();
  ta.focus();
  autosize(ta);
}

let uploadSeq = 0;

async function addUploads(files) {
  const images = files.filter((f) => f.type.startsWith('image/'));
  if (images.length < files.length) toast('Solo se pueden enviar imágenes por ahora.', 'error');
  for (const file of images.slice(0, 10)) {
    if (file.size > 25 * 1024 * 1024) {
      toast(`${file.name} pesa ${fmtSize(file.size)}. El máximo es 25 MB.`, 'error');
      continue;
    }
    const item = { id: ++uploadSeq, file, preview: URL.createObjectURL(file), progress: 0, done: false, result: null, width: null, height: null, key: currentKey() };
    try {
      const bmp = await createImageBitmap(file);
      item.width = bmp.width;
      item.height = bmp.height;
      bmp.close();
    } catch {}
    S.uploads.push(item);
    updateSendButton();
    item.promise = uploadFile(file, (p) => {
      item.progress = p;
      const bar = $(`[data-upload="${item.id}"] .progress i`);
      if (bar) bar.style.width = `${Math.round(p * 100)}%`;
    }).then((r) => {
      item.result = r;
      item.done = true;
      renderComposerExtra();
    }).catch((err) => {
      toast(err.message, 'error');
      S.uploads = S.uploads.filter((u) => u !== item);
      renderComposerExtra();
    });
  }
  renderComposerExtra();
  $('#composer-input')?.focus();
}

let nonceSeq = 0;

async function sendMessage() {
  const ta = $('#composer-input');
  const key = currentKey();
  if (!ta || !key) return;
  const content = ta.value.replace(/\s+$/, '');
  const uploads = S.uploads.filter((u) => u.key === key);
  if (!content.trim() && !uploads.length) return;
  const replyTo = S.replyTo;
  ta.value = '';
  autosize(ta);
  S.drafts[key] = '';
  S.replyTo = null;
  S.uploads = [];
  S.ac = null;
  S.newDividerId = null;
  S.lastTypingSent = 0;
  renderComposerExtra();
  updateSendButton();
  const box = S.msgs.get(key);
  const jobs = uploads.length ? uploads.map((u, i) => ({ content: i === 0 ? content : '', upload: u })) : [{ content, upload: null }];
  for (const job of jobs) {
    const nonce = `${Date.now()}-${++nonceSeq}`;
    const temp = {
      id: `tmp-${nonce}`,
      nonce,
      pending: true,
      channel: key,
      authorId: S.me.id,
      content: job.content,
      attachment: job.upload ? { url: job.upload.preview, name: job.upload.file.name, width: job.upload.width, height: job.upload.height } : null,
      replyTo: replyTo ? (() => { const r = box?.list.find((x) => x.id === replyTo); return r ? { id: r.id, authorId: r.authorId, content: r.content, hasAttachment: !!r.attachment } : null; })() : null,
      reactions: [],
      createdAt: Date.now(),
    };
    if (box) box.list.push(temp);
    renderMessages({ stick: true });
    try {
      let attachment = null;
      if (job.upload) {
        await job.upload.promise;
        if (!job.upload.result) throw new Error('No se pudo subir la imagen');
        attachment = { file: job.upload.result.file, name: job.upload.file.name, size: job.upload.file.size, width: job.upload.width, height: job.upload.height };
      }
      const { message } = await api('POST', '/api/messages', { channel: key, content: job.content, attachment, replyTo, nonce });
      if (box) upsert(box, message, nonce);
      if (key === currentKey()) renderMessages({ stick: true });
    } catch (err) {
      temp.failed = true;
      temp.pending = false;
      toast(err.message || 'No se pudo enviar el mensaje', 'error');
      if (key === currentKey()) renderMessages();
    }
  }
}

function startEdit(id) {
  S.editing = id;
  renderMessages();
  const ta = $(`#edit-${id}`);
  if (ta) {
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    $(`#m-${id}`)?.scrollIntoView({ block: 'nearest' });
  }
}

function bindEdit(ta, id) {
  ta.addEventListener('input', () => autosize(ta));
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cancelEdit();
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      saveEdit(id);
    }
  });
}

function cancelEdit() {
  S.editing = null;
  renderMessages();
  $('#composer-input')?.focus();
}

async function saveEdit(id) {
  const ta = $(`#edit-${id}`);
  if (!ta) return;
  const content = ta.value.trim();
  const box = S.msgs.get(currentKey());
  const m = box?.list.find((x) => x.id === id);
  S.editing = null;
  if (!content && !m?.attachment) {
    renderMessages();
    confirmDelete(id);
    return;
  }
  if (m && m.content === content) {
    renderMessages();
    return;
  }
  try {
    const { message } = await api('PATCH', `/api/messages/${id}`, { content });
    onMessageUpdate(message);
  } catch (err) {
    toast(err.message, 'error');
    renderMessages();
  }
  $('#composer-input')?.focus();
}

async function toggleReaction(id, emoji) {
  try {
    const { message } = await api('POST', `/api/messages/${id}/reactions`, { emoji });
    onMessageUpdate(message);
  } catch (err) {
    toast(err.message, 'error');
  }
}

function findMessage(id) {
  const box = S.msgs.get(currentKey());
  return box?.list.find((x) => String(x.id) === String(id));
}

function confirmDelete(id, skip) {
  const m = findMessage(id);
  if (!m) return;
  const doDelete = async () => {
    closeLayer();
    try {
      await api('DELETE', `/api/messages/${id}`);
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  if (skip) return doDelete();
  openModal(`<div class="modal-head"><h2>Eliminar mensaje</h2><p>¿Seguro que quieres eliminar este mensaje?</p></div><div class="modal-body"><div class="preview-msg">${messageHTML(m, null, { forceStart: true, preview: true })}</div><p style="margin:16px 0 0;font-size:12px;color:var(--green);font-weight:700;text-transform:uppercase">Consejo: <span style="text-transform:none;font-weight:400;color:var(--text-normal)">mantén pulsado Mayús al hacer clic en eliminar para saltarte esta confirmación.</span></p></div><div class="modal-foot"><button class="btn ghost" data-act="close-layer">Cancelar</button><button class="btn danger" id="confirm-del">Eliminar</button></div>`);
  $('#confirm-del').addEventListener('click', doDelete);
  $('#confirm-del').focus();
}

async function togglePin(id) {
  const m = findMessage(id);
  if (!m) return;
  try {
    const { message } = await api('PATCH', `/api/messages/${id}`, { pinned: !m.pinned });
    onMessageUpdate(message);
    toast(message.pinned ? 'Mensaje fijado.' : 'Mensaje desfijado.', 'ok');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function jumpTo(id) {
  const el = $(`#m-${id}`);
  if (!el) {
    toast('Ese mensaje es antiguo. Desplázate hacia arriba para cargarlo.');
    return;
  }
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.remove('highlight');
  void el.offsetWidth;
  el.classList.add('highlight');
}

function closePanel() {
  S.panel = null;
  $('#side-panel')?.remove();
  renderHeader();
}

function showPanel(title, iconName, listHTML) {
  $('#side-panel')?.remove();
  const el = document.createElement('div');
  el.id = 'side-panel';
  el.className = 'side-panel';
  el.innerHTML = `<div class="head">${icon(iconName, 20)}<span style="flex:1">${title}</span><button class="icon-btn" data-act="close-panel">${icon('x', 20)}</button></div><div class="list thin-scroll">${listHTML}</div>`;
  $('#main').appendChild(el);
}

function resultsHTML(messages, empty) {
  if (!messages.length) return `<div class="empty">${empty}</div>`;
  return messages.map((m) => `<div class="result" data-act="jump" data-id="${m.id}">${messageHTML(m, null, { forceStart: true, preview: true })}</div>`).join('');
}

async function openPins() {
  S.panel = { kind: 'pins' };
  renderHeader();
  showPanel('Mensajes fijados', 'pin', '<div class="empty">Cargando…</div>');
  try {
    const { messages } = await api('GET', `/api/pins?channel=${encodeURIComponent(currentKey())}`);
    if (S.panel?.kind !== 'pins') return;
    showPanel('Mensajes fijados', 'pin', resultsHTML(messages, 'Este canal no tiene mensajes fijados. Pasa el ratón por un mensaje, pulsa los tres puntos y elige «Fijar mensaje».'));
  } catch {}
}

async function openSearch(q) {
  q = q.trim();
  if (!q) return closePanel();
  S.panel = { kind: 'search', q };
  showPanel(`Resultados para «${esc(q)}»`, 'search', '<div class="empty">Buscando…</div>');
  try {
    const { messages } = await api('GET', `/api/search?channel=${encodeURIComponent(currentKey())}&q=${encodeURIComponent(q)}`);
    if (S.panel?.kind !== 'search') return;
    showPanel(`${messages.length} resultado${messages.length === 1 ? '' : 's'}`, 'search', resultsHTML(messages, 'No encontramos nada. Prueba con otras palabras.'));
  } catch {}
}

function closeLayer() {
  $('#layer').innerHTML = '';
  $$('.msg.menu-open').forEach((el) => el.classList.remove('menu-open'));
}

function openModal(html, opts = {}) {
  closeLayer();
  $('#layer').innerHTML = `<div class="layer-backdrop" data-backdrop><div class="modal ${opts.cls || ''}" style="${opts.width ? `width:${opts.width}px` : ''}">${html}</div></div>`;
}

function openPopout(html, anchor, placement = 'right', cls = '') {
  closeLayer();
  const layer = $('#layer');
  if (isMobile()) {
    layer.innerHTML = `<div class="layer-backdrop sheet-backdrop" data-backdrop></div><div class="popout sheet ${cls}" id="popout"><div class="sheet-handle" data-act="close-layer"></div>${html}</div>`;
    return $('#popout');
  }
  layer.innerHTML = `<div class="layer-backdrop clear" data-backdrop></div><div class="popout ${cls}" id="popout">${html}</div>`;
  const pop = $('#popout');
  const r = anchor instanceof DOMRect || anchor.x !== undefined && !(anchor instanceof Element) ? anchor : anchor.getBoundingClientRect();
  const pw = pop.offsetWidth;
  const ph = pop.offsetHeight;
  let x;
  let y;
  if (placement === 'right') {
    x = r.right + 8;
    y = r.top;
  } else if (placement === 'left') {
    x = r.left - pw - 8;
    y = r.top;
  } else if (placement === 'top') {
    x = r.left + r.width / 2 - pw / 2;
    y = r.top - ph - 8;
  } else if (placement === 'top-end') {
    x = r.right - pw;
    y = r.top - ph - 8;
  } else if (placement === 'point') {
    x = r.left;
    y = r.top;
  } else {
    x = r.left;
    y = r.bottom + 8;
  }
  x = Math.max(8, Math.min(x, window.innerWidth - pw - 8));
  y = Math.max(8, Math.min(y, window.innerHeight - ph - 8));
  pop.style.left = `${x}px`;
  pop.style.top = `${y}px`;
  return pop;
}

function profileHTML(u, opts = {}) {
  const st = statusOf(u.id);
  const room = voiceRoomOf(u.id);
  const isMe = u.id === S.me.id;
  const since = new Date(u.createdAt).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
  return `<div class="profile" style="${opts.panel ? 'width:auto;background:var(--bg-secondary-alt);min-height:100%;position:relative' : 'position:relative'}">
    <div class="banner" style="background:${esc(u.bannerColor || u.avatarColor)}"></div>
    <div class="avatar-wrap" style="${opts.panel ? 'background:var(--bg-secondary-alt)' : ''}">${avatar(u, { size: 80, status: true, ring: opts.panel ? 'var(--bg-secondary-alt)' : 'var(--bg-floating)' })}</div>
    <div class="body">
      <div class="dname">${esc(u.displayName)}</div>
      <div class="uname">${esc(u.username)}</div>
      ${u.customStatus ? `<div class="cstatus">${esc(u.customStatus)}</div>` : ''}
      <div class="sep"></div>
      ${u.about ? `<h4>Sobre mí</h4><div class="text">${md(u.about)}</div>` : ''}
      ${room && st !== 'offline' ? `<h4>Ahora mismo</h4><div class="text">${icon('speaker', 14, 'style="vertical-align:-2px"')} ${room.startsWith('v:') ? `En voz: ${esc(roomLabel(room))}` : 'En una llamada'}</div>` : ''}
      <h4>Miembro desde</h4><div class="text">${esc(since)}</div>
      ${st === 'offline' && u.lastSeen ? `<h4>Última conexión</h4><div class="text">${esc(sinceText(u.lastSeen))}</div>` : ''}
      ${opts.popout ? (isMe ? `<div class="actions"><button class="btn" data-act="settings" data-tab="profile">${icon('pencil', 16)} Editar perfil</button></div>` : `<input class="dm-input" id="profile-dm" placeholder="Enviar mensaje a @${esc(u.displayName)}"><div class="actions" style="margin-top:8px"><button class="btn secondary small" data-act="open-dm" data-user="${u.id}">${icon('chat', 16)} Mensaje</button><button class="btn secondary small icon-only" data-act="call" data-user="${u.id}" data-tip="Llamar">${icon('phone', 16)}</button><button class="btn secondary small icon-only" data-act="video-call" data-user="${u.id}" data-tip="Videollamada">${icon('video', 16)}</button></div>`) : ''}
    </div>
  </div>`;
}

function openProfile(userId, anchor) {
  const u = user(userId);
  const inMembers = anchor.closest('.members');
  const pop = openPopout(profileHTML(u, { popout: true }), anchor, inMembers ? 'left' : 'right', 'profile-pop');
  const input = $('#profile-dm', pop);
  if (input) {
    if (!isTouch()) input.focus();
    input.addEventListener('keydown', async (e) => {
      if (e.key === 'Enter' && input.value.trim()) {
        const content = input.value.trim();
        closeLayer();
        navigate({ kind: 'dm', userId: u.id });
        try {
          await api('POST', '/api/messages', { channel: dmKey(S.me.id, u.id), content });
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    });
  }
}

function menuHTML(items) {
  return `<div class="menu">${items.map((it) => {
    if (it === '-') return '<div class="sep"></div>';
    return `<button class="item ${it.danger ? 'danger' : ''}" data-menu="${it.id}"><span class="left">${it.dot ? `<span class="status-dot" style="background:${it.dot}"></span>` : ''}<span>${esc(it.label)}${it.desc ? `<span class="desc">${esc(it.desc)}</span>` : ''}</span></span>${it.icon ? icon(it.icon, 18) : ''}</button>`;
  }).join('')}</div>`;
}

function openMenu(items, anchor, placement, onPick) {
  const pop = openPopout(menuHTML(items), anchor, placement);
  pop.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-menu]');
    if (!btn) return;
    const evt = { shift: e.shiftKey };
    closeLayer();
    onPick(btn.dataset.menu, evt);
  });
  return pop;
}

function messageMenu(id, anchor, placement) {
  const m = findMessage(id);
  if (!m || m.pending) return;
  const mine = m.authorId === S.me.id;
  const items = [
    { id: 'react', label: 'Añadir reacción', icon: 'reactAdd' },
    ...(mine ? [{ id: 'edit', label: 'Editar mensaje', icon: 'pencil' }] : []),
    { id: 'reply', label: 'Responder', icon: 'reply' },
    { id: 'pin', label: m.pinned ? 'Desfijar mensaje' : 'Fijar mensaje', icon: 'pin' },
    { id: 'copy', label: 'Copiar texto', icon: 'copy' },
    ...(mine ? ['-', { id: 'delete', label: 'Eliminar mensaje', icon: 'trash', danger: true }] : []),
  ];
  $(`#m-${id}`)?.classList.add('menu-open');
  openMenu(items, anchor, placement, (choice, evt) => {
    if (choice === 'react') openEmojiPicker(anchor, (e) => toggleReaction(m.id, e));
    else if (choice === 'edit') startEdit(m.id);
    else if (choice === 'reply') startReply(m.id);
    else if (choice === 'pin') togglePin(m.id);
    else if (choice === 'copy') copyText(m.content);
    else if (choice === 'delete') confirmDelete(m.id, evt.shift);
  });
}

function userMenu(userId, anchor, placement) {
  const u = user(userId);
  const isMe = u.id === S.me.id;
  const items = [
    { id: 'profile', label: 'Perfil', icon: 'people' },
    { id: 'message', label: isMe ? 'Mis notas' : 'Mensaje', icon: 'chat' },
    ...(isMe ? [] : [{ id: 'call', label: 'Llamar', icon: 'phone' }, { id: 'video', label: 'Videollamada', icon: 'video' }, { id: 'group', label: 'Crear grupo con…', icon: 'groupAdd' }]),
    ...($('#composer-input') ? [{ id: 'mention', label: 'Mencionar', icon: 'at' }] : []),
    '-',
    { id: 'copy', label: 'Copiar nombre de usuario', icon: 'copy' },
    ...(S.me.isAdmin && !isMe && !u.isAdmin ? ['-', { id: 'ban', label: 'Banear', icon: 'ban', danger: true }] : []),
  ];
  openMenu(items, anchor, placement, (choice) => {
    if (choice === 'profile') {
      const el = document.querySelector(`[data-user="${u.id}"]`) || anchor;
      openProfile(u.id, el instanceof Element ? el : document.body);
    } else if (choice === 'message') navigate({ kind: 'dm', userId: u.id });
    else if (choice === 'call') startCall(u.id);
    else if (choice === 'video') startCall(u.id, true);
    else if (choice === 'group') groupPicker({ preselect: [u.id] });
    else if (choice === 'mention') insertText(`@${u.username} `);
    else if (choice === 'copy') copyText(u.username);
    else if (choice === 'ban') confirmBan(u.id);
  });
}

function insertText(text) {
  const ta = $('#composer-input');
  if (!ta) return;
  const start = ta.selectionStart ?? ta.value.length;
  ta.value = ta.value.slice(0, start) + text + ta.value.slice(ta.selectionEnd ?? start);
  ta.focus();
  ta.setSelectionRange(start + text.length, start + text.length);
  autosize(ta);
  S.drafts[currentKey()] = ta.value;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    document.body.appendChild(t);
    t.select();
    document.execCommand('copy');
    t.remove();
  }
  toast('Copiado al portapapeles.', 'ok');
}

function startReply(id) {
  S.replyTo = id;
  renderComposerExtra();
  $('#composer-input')?.focus();
}

function openEmojiPicker(anchor, onPick, placement = 'top-end') {
  const recent = load('recentEmoji', []);
  const sections = [...(recent.length ? [['Usados con frecuencia', recent.map((e) => [e, ''])]] : []), ...EMOJI];
  const grid = (list) => list.map(([title, items]) => `<h5>${esc(title)}</h5><div class="cells">${items.map(([e, k]) => `<button data-emoji="${e}" title="${esc(k)}">${e}</button>`).join('')}</div>`).join('');
  const pop = openPopout(`<div class="emoji-picker"><div class="head"><input id="emoji-search" placeholder="Busca el emoji perfecto"></div><div class="grid thin-scroll" id="emoji-grid">${grid(sections)}</div></div>`, anchor, placement);
  const input = $('#emoji-search', pop);
  input.focus();
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    $('#emoji-grid', pop).innerHTML = q ? grid([['Resultados', ALL_EMOJI.filter(([e, k]) => k.includes(q))]]) : grid(sections);
  });
  pop.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-emoji]');
    if (!btn) return;
    const emoji = btn.dataset.emoji;
    save('recentEmoji', [emoji, ...recent.filter((x) => x !== emoji)].slice(0, 18));
    if (!e.shiftKey) closeLayer();
    onPick(emoji);
  });
}

function openLightbox(src, name) {
  closeLayer();
  $('#layer').innerHTML = `<div class="lightbox" data-backdrop><img src="${esc(src)}" alt="${esc(name)}"><a href="${esc(src)}" target="_blank" rel="noopener" download="${esc(name)}">Abrir original</a></div>`;
}

function statusMenu(anchor) {
  const items = [
    { id: 'online', label: 'En línea', dot: 'var(--green)' },
    '-',
    { id: 'idle', label: 'Ausente', dot: 'var(--yellow)' },
    { id: 'dnd', label: 'No molestar', dot: 'var(--red)', desc: 'No recibirás notificaciones ni llamadas' },
    { id: 'invisible', label: 'Invisible', dot: 'var(--offline)', desc: 'Aparecerás como desconectado' },
    '-',
    { id: 'custom', label: S.me.customStatus ? 'Editar estado personalizado' : 'Establecer estado personalizado', icon: 'smile' },
    { id: 'profile', label: 'Editar perfil', icon: 'pencil' },
    { id: 'copy', label: 'Copiar nombre de usuario', icon: 'copy' },
    '-',
    { id: 'logout', label: 'Cerrar sesión', icon: 'logout', danger: true },
  ];
  openMenu(items, anchor, 'top', async (choice) => {
    if (['online', 'idle', 'dnd', 'invisible'].includes(choice)) await updateMe({ status: choice });
    else if (choice === 'custom') customStatusModal();
    else if (choice === 'profile') openSettings('profile');
    else if (choice === 'copy') copyText(S.me.username);
    else if (choice === 'logout') logout();
  });
}

async function updateMe(patch) {
  try {
    const { user: me } = await api('PATCH', '/api/me', patch);
    S.me = me;
    S.users.set(me.id, me);
    renderPresence();
    return me;
  } catch (err) {
    toast(err.message, 'error');
    throw err;
  }
}

function customStatusModal() {
  openModal(`<div class="modal-head"><h2>Establecer un estado personalizado</h2><button class="x" data-act="close-layer">${icon('x')}</button></div><div class="modal-body"><div class="field"><label>¿Qué estás haciendo?</label><input class="input" id="cs-input" maxlength="128" value="${esc(S.me.customStatus)}" placeholder="Jugando una LAN, comiendo, estudiando…"></div></div><div class="modal-foot"><button class="btn ghost" data-act="close-layer">Cancelar</button>${S.me.customStatus ? '<button class="btn secondary" id="cs-clear">Borrar estado</button>' : ''}<button class="btn" id="cs-save">Guardar</button></div>`);
  const input = $('#cs-input');
  input.focus();
  input.select();
  const saveIt = async (v) => {
    await updateMe({ customStatus: v });
    closeLayer();
  };
  $('#cs-save').addEventListener('click', () => saveIt(input.value.trim()));
  $('#cs-clear')?.addEventListener('click', () => saveIt(''));
  input.addEventListener('keydown', (e) => e.key === 'Enter' && saveIt(input.value.trim()));
}

function serverMenu(anchor) {
  openMenu([
    { id: 'invite', label: 'Invitar a gente', icon: 'people' },
    { id: 'create', label: 'Crear canal', icon: 'plus' },
    { id: 'read', label: 'Marcar como leído', icon: 'check' },
    { id: 'notif', label: 'Ajustes de notificaciones', icon: 'bell' },
    '-',
    ...(S.me.isAdmin ? [{ id: 'admin', label: 'Panel de administración', icon: 'shield' }] : []),
    { id: 'settings', label: 'Ajustes de usuario', icon: 'gear' },
  ], { left: anchor.getBoundingClientRect().left + 10, right: anchor.getBoundingClientRect().right - 10, top: anchor.getBoundingClientRect().bottom, bottom: anchor.getBoundingClientRect().bottom, width: 220, height: 0 }, 'bottom', (choice) => {
    if (choice === 'invite') inviteModal();
    else if (choice === 'create') createChannelModal('text');
    else if (choice === 'admin') navigate({ kind: 'admin' });
    else if (choice === 'read') {
      for (const c of S.channels) if (c.kind === 'text') markRead(`c:${c.id}`);
      renderSidebar();
    } else if (choice === 'notif') openSettings('notifications');
    else if (choice === 'settings') openSettings();
  });
}

function inviteModal() {
  const link = `${location.origin}/`;
  openModal(`<div class="modal-head"><h2>Invita a tus amigos a Charla LAN</h2><button class="x" data-act="close-layer">${icon('x')}</button></div><div class="modal-body"><div class="field" style="margin-bottom:8px"><label>Envía este enlace a alguien de la red</label><div style="display:flex;gap:8px;background:var(--bg-tertiary);border-radius:3px;padding:4px"><input class="input" readonly value="${esc(link)}" id="invite-link" style="background:transparent"><button class="btn small" id="invite-copy">Copiar</button></div></div><p style="font-size:12px;color:var(--text-muted);margin:0;line-height:16px">La primera vez el navegador avisará de que el certificado no es de confianza. Pulsa «Configuración avanzada» y luego «Continuar». Es necesario para que funcione el micrófono.</p></div>`);
  $('#invite-copy').addEventListener('click', (e) => {
    copyText(link);
    e.target.textContent = '¡Copiado!';
    e.target.classList.add('success');
  });
}

function quickSwitcher() {
  openModal(`<div class="modal-body" style="padding:20px"><input class="input" id="qs-input" placeholder="¿Adónde quieres ir?" style="height:56px;font-size:20px;padding:0 16px"><div id="qs-list" style="margin-top:12px;max-height:340px;overflow-y:auto" class="thin-scroll"></div><p style="font-size:12px;color:var(--text-muted);margin:12px 0 0"><b style="color:var(--green)">CONSEJO:</b> pulsa Ctrl+K en cualquier momento para abrir este buscador.</p></div>`, { width: 570 });
  const input = $('#qs-input');
  let sel = 0;
  let items = [];
  const draw = () => {
    const q = input.value.trim().toLowerCase().replace(/^[#@]/, '');
    const users = [...S.users.values()].filter((u) => !q || u.displayName.toLowerCase().includes(q) || u.username.toLowerCase().includes(q)).map((u) => ({ kind: 'dm', id: u.id, html: `${avatar(u, { size: 20, status: true, ring: 'var(--bg-primary)' })}<span style="color:var(--header-primary);font-weight:500">${esc(u.displayName)}</span><span style="color:var(--text-muted);font-size:14px">${esc(u.username)}</span>` }));
    const chans = S.channels.filter((c) => !q || c.name.toLowerCase().includes(q)).map((c) => ({ kind: c.kind === 'text' ? 'channel' : 'voice', id: c.id, html: `${icon(c.kind === 'text' ? 'hash' : 'speaker', 20)}<span style="color:var(--header-primary);font-weight:500">${esc(c.name)}</span><span style="color:var(--text-muted);font-size:12px;margin-left:auto;text-transform:uppercase;font-weight:600">Charla LAN</span>` }));
    items = [...users, ...chans].slice(0, 12);
    sel = Math.min(sel, Math.max(0, items.length - 1));
    $('#qs-list').innerHTML = items.map((it, i) => `<div data-qs="${i}" style="display:flex;align-items:center;gap:10px;height:40px;padding:0 10px;border-radius:4px;cursor:pointer;color:var(--interactive-normal);${i === sel ? 'background:var(--bg-mod-selected)' : ''}">${it.html}</div>`).join('') || '<div style="padding:16px;color:var(--text-muted);text-align:center">No hay resultados</div>';
  };
  const go = (it) => {
    if (!it) return;
    closeLayer();
    if (it.kind === 'dm') navigate({ kind: 'dm', userId: it.id });
    else navigate({ kind: it.kind, id: it.id });
  };
  input.addEventListener('input', () => {
    sel = 0;
    draw();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % Math.max(1, items.length); draw(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel - 1 + items.length) % Math.max(1, items.length); draw(); }
    if (e.key === 'Enter') go(items[sel]);
  });
  $('#qs-list').addEventListener('click', (e) => {
    const row = e.target.closest('[data-qs]');
    if (row) go(items[Number(row.dataset.qs)]);
  });
  draw();
  input.focus();
}

function groupPicker({ groupId = null, preselect = [] } = {}) {
  const group = groupId ? groupById(groupId) : null;
  const exclude = new Set(group ? group.members : [S.me.id]);
  const selected = new Set(preselect.filter((id) => !exclude.has(id)));
  const limit = group ? 25 - group.members.length : 24;
  openModal(`<div class="modal-head"><h2>${group ? 'Añadir amigos al grupo' : 'Seleccionar amigos'}</h2><p id="gp-count"></p><button class="x" data-act="close-layer">${icon('x')}</button></div><div class="modal-body picker"><div class="picker-search" id="gp-box"><div class="chips" id="gp-chips"></div><input id="gp-q" placeholder="Escribe el nombre de un amigo" autocomplete="off"></div><div class="picker-list thin-scroll" id="gp-list"></div>${group ? '' : '<div class="field" id="gp-name-field" hidden><label for="gp-name">Nombre del grupo (opcional)</label><input class="input" id="gp-name" maxlength="100" placeholder="Por ejemplo: Los de la LAN"></div>'}</div><div class="modal-foot"><button class="btn block" id="gp-go" disabled>${group ? 'Añadir' : 'Crear MD'}</button></div>`, { width: 460, cls: 'picker-modal' });
  const input = $('#gp-q');
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    const people = [...S.users.values()]
      .filter((u) => !exclude.has(u.id))
      .filter((u) => !q || u.displayName.toLowerCase().includes(q) || u.username.toLowerCase().includes(q))
      .sort((a, b) => (statusOf(a.id) === 'offline') - (statusOf(b.id) === 'offline') || a.displayName.localeCompare(b.displayName, 'es'));
    $('#gp-list').innerHTML = people.map((u) => `<label class="pick-row ${selected.has(u.id) ? 'sel' : ''}" data-pick="${u.id}">${avatar(u, { size: 32, status: true, ring: 'var(--bg-primary)' })}<span class="names"><span class="n">${esc(u.displayName)}</span><span class="u">${esc(u.username)}</span></span><span class="check">${icon('check', 16)}</span></label>`).join('') || `<div class="picker-empty">${S.users.size <= 1 ? 'Todavía no hay nadie más registrado.' : 'No hay nadie con ese nombre.'}</div>`;
    $('#gp-chips').innerHTML = [...selected].map((id) => `<span class="chip" data-unpick="${id}">${esc(user(id).displayName)}${icon('x', 12)}</span>`).join('');
    const left = limit - selected.size;
    $('#gp-count').textContent = left > 0 ? `Puedes añadir ${left} ${left === 1 ? 'amigo' : 'amigos'} más.` : 'El grupo está completo.';
    const go = $('#gp-go');
    go.disabled = !selected.size;
    if (!group) {
      go.textContent = selected.size > 1 ? 'Crear grupo' : 'Crear MD';
      $('#gp-name-field').hidden = selected.size < 2;
    }
  };
  $('#gp-list').addEventListener('click', (e) => {
    const row = e.target.closest('[data-pick]');
    if (!row) return;
    e.preventDefault();
    const id = Number(row.dataset.pick);
    if (selected.has(id)) selected.delete(id);
    else if (selected.size < limit) selected.add(id);
    else toast('No caben más personas en el grupo.', 'error');
    draw();
  });
  $('#gp-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-unpick]');
    if (!chip) return;
    selected.delete(Number(chip.dataset.unpick));
    draw();
  });
  input.addEventListener('input', draw);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Backspace' && !input.value && selected.size) {
      selected.delete([...selected].at(-1));
      draw();
    }
  });
  $('#gp-go').addEventListener('click', async () => {
    const ids = [...selected];
    if (!ids.length) return;
    const btn = $('#gp-go');
    btn.disabled = true;
    try {
      if (group) {
        await api('PATCH', `/api/groups/${group.id}`, { add: ids });
        closeLayer();
        toast(ids.length === 1 ? `${user(ids[0]).displayName} se unió al grupo.` : `${ids.length} personas se unieron al grupo.`, 'ok');
      } else if (ids.length === 1) {
        closeLayer();
        navigate({ kind: 'dm', userId: ids[0] });
      } else {
        const { group: created } = await api('POST', '/api/groups', { members: ids, name: $('#gp-name')?.value || '' });
        onGroup(created.id, created);
        closeLayer();
        navigate({ kind: 'group', id: created.id });
      }
    } catch (err) {
      btn.disabled = false;
      toast(err.message, 'error');
    }
  });
  draw();
  if (!isTouch()) input.focus();
}

function renameGroupModal(groupId) {
  const g = groupById(groupId);
  if (!g) return;
  openModal(`<div class="modal-head"><h2>Cambiar el nombre del grupo</h2><button class="x" data-act="close-layer">${icon('x')}</button></div><div class="modal-body"><div class="field" style="margin:0"><label for="rg-name">Nombre del grupo</label><input class="input" id="rg-name" maxlength="100" value="${esc(g.name)}" placeholder="${esc(groupName({ ...g, name: '' }))}"></div></div><div class="modal-foot"><button class="btn ghost" data-act="close-layer">Cancelar</button><button class="btn" id="rg-save">Guardar</button></div>`);
  const input = $('#rg-name');
  input.focus();
  input.select();
  const go = async () => {
    try {
      await api('PATCH', `/api/groups/${groupId}`, { name: input.value });
      closeLayer();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  $('#rg-save').addEventListener('click', go);
  input.addEventListener('keydown', (e) => e.key === 'Enter' && go());
}

function leaveGroupModal(groupId) {
  const g = groupById(groupId);
  if (!g) return;
  openModal(`<div class="modal-head"><h2>Salir de «${esc(groupName(g))}»</h2><p>¿Seguro que quieres salir? No podrás volver a menos que alguien del grupo te añada de nuevo.${g.members.length === 1 ? ' Eres la última persona, así que el grupo y sus mensajes se borrarán.' : ''}</p></div><div class="modal-foot"><button class="btn ghost" data-act="close-layer">Cancelar</button><button class="btn danger" id="lg-go">Salir del grupo</button></div>`);
  $('#lg-go').addEventListener('click', async () => {
    try {
      await api('POST', `/api/groups/${groupId}/leave`);
      closeLayer();
      onGroup(groupId, null);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

async function kickFromGroup(groupId, userId) {
  try {
    await api('PATCH', `/api/groups/${groupId}`, { remove: userId });
    toast(`${user(userId).displayName} ya no está en el grupo.`, 'ok');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function groupMenu(groupId, anchor, placement = 'bottom') {
  const g = groupById(groupId);
  if (!g) return;
  openMenu([
    { id: 'open', label: 'Abrir', icon: 'chat' },
    { id: 'call', label: 'Llamar', icon: 'phone' },
    { id: 'video', label: 'Videollamada', icon: 'video' },
    { id: 'add', label: 'Añadir amigos', icon: 'groupAdd' },
    { id: 'rename', label: 'Cambiar nombre', icon: 'pencil' },
    { id: 'read', label: 'Marcar como leído', icon: 'check' },
    '-',
    { id: 'leave', label: 'Salir del grupo', icon: 'logout', danger: true },
  ], anchor, placement, (choice) => {
    if (choice === 'open') navigate({ kind: 'group', id: groupId });
    else if (choice === 'call') startGroupCall(groupId);
    else if (choice === 'video') startGroupCall(groupId, true);
    else if (choice === 'add') groupPicker({ groupId });
    else if (choice === 'rename') renameGroupModal(groupId);
    else if (choice === 'read') markRead(`g:${groupId}`);
    else if (choice === 'leave') leaveGroupModal(groupId);
  });
}

function createChannelModal(kind = 'text') {
  let type = kind === 'voice' ? 'voice' : 'text';
  openModal(`<div class="modal-head"><h2>Crear canal</h2><p id="cc-sub"></p><button class="x" data-act="close-layer">${icon('x')}</button></div><div class="modal-body"><div class="field"><label>Tipo de canal</label><div class="type-cards">
    <button type="button" class="type-card" data-type="text">${icon('hash', 24)}<span><b>Texto</b><small>Envía mensajes, imágenes, emojis, opiniones y chistes.</small></span><i class="radio"></i></button>
    <button type="button" class="type-card" data-type="voice">${icon('speaker', 24)}<span><b>Voz</b><small>Pasad el rato juntos con voz y vídeo.</small></span><i class="radio"></i></button>
  </div></div><div class="field" style="margin:0"><label for="cc-name">Nombre del canal</label><div class="prefixed"><span id="cc-prefix"></span><input class="input" id="cc-name" maxlength="50" placeholder="nuevo-canal" autocomplete="off"></div></div></div><div class="modal-foot"><button class="btn ghost" data-act="close-layer">Cancelar</button><button class="btn" id="cc-go" disabled>Crear canal</button></div>`);
  const input = $('#cc-name');
  const draw = () => {
    $$('.type-card').forEach((b) => b.classList.toggle('sel', b.dataset.type === type));
    $('#cc-prefix').innerHTML = icon(type === 'text' ? 'hash' : 'speaker', 18);
    $('#cc-sub').textContent = type === 'text' ? 'en Canales de texto' : 'en Canales de voz';
    input.placeholder = type === 'text' ? 'nuevo-canal' : 'Nuevo canal';
    $('#cc-go').disabled = !input.value.trim();
  };
  $$('.type-card').forEach((b) => b.addEventListener('click', () => {
    type = b.dataset.type;
    draw();
    input.focus();
  }));
  input.addEventListener('input', () => {
    if (type === 'text') {
      const pos = input.selectionStart;
      const v = input.value.toLowerCase().replace(/\s/g, '-');
      if (v !== input.value) {
        input.value = v;
        input.setSelectionRange(pos, pos);
      }
    }
    draw();
  });
  const go = async () => {
    const name = input.value.trim();
    if (!name) return;
    $('#cc-go').disabled = true;
    try {
      const { channel } = await api('POST', '/api/channels', { name, kind: type });
      closeLayer();
      if (channel) {
        if (!S.channels.some((c) => c.id === channel.id)) S.channels.push(channel);
        if (channel.kind === 'text') navigate({ kind: 'channel', id: channel.id });
        else renderSidebar();
      }
    } catch (err) {
      $('#cc-go').disabled = false;
      toast(err.message, 'error');
    }
  };
  $('#cc-go').addEventListener('click', go);
  input.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  draw();
  input.focus();
}

function editChannelModal(id) {
  const c = channelById(id);
  if (!c) return;
  openModal(`<div class="modal-head"><h2>Editar canal</h2><p>${c.kind === 'text' ? '#' : ''}${esc(c.name)}</p><button class="x" data-act="close-layer">${icon('x')}</button></div><div class="modal-body"><div class="field"><label for="ec-name">Nombre del canal</label><div class="prefixed"><span>${icon(c.kind === 'text' ? 'hash' : 'speaker', 18)}</span><input class="input" id="ec-name" maxlength="50" value="${esc(c.name)}"></div></div>${c.kind === 'text' ? `<div class="field" style="margin:0"><label for="ec-topic">Tema del canal</label><textarea class="input" id="ec-topic" maxlength="1024" rows="3" placeholder="Cuéntale a la gente de qué va este canal">${esc(c.topic || '')}</textarea></div>` : ''}</div><div class="modal-foot spread"><button class="btn danger" id="ec-del">${icon('trash', 16)} Eliminar canal</button><div class="right"><button class="btn ghost" data-act="close-layer">Cancelar</button><button class="btn" id="ec-save">Guardar</button></div></div>`);
  $('#ec-save').addEventListener('click', async () => {
    try {
      await api('PATCH', `/api/channels/${id}`, { name: $('#ec-name').value, topic: $('#ec-topic')?.value });
      closeLayer();
      toast('Canal actualizado.', 'ok');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  $('#ec-del').addEventListener('click', () => {
    openModal(`<div class="modal-head"><h2>Eliminar canal</h2><p>¿Seguro que quieres eliminar <b>${c.kind === 'text' ? '#' : ''}${esc(c.name)}</b>? ${c.kind === 'text' ? 'Se borrarán todos sus mensajes. ' : ''}No se puede deshacer.</p></div><div class="modal-foot"><button class="btn ghost" data-act="close-layer">Cancelar</button><button class="btn danger" id="ec-confirm">Eliminar canal</button></div>`);
    $('#ec-confirm').addEventListener('click', async () => {
      try {
        await api('DELETE', `/api/channels/${id}`);
        closeLayer();
        toast('Canal eliminado.', 'ok');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
}

function channelMenu(id, anchor, placement) {
  const c = channelById(id);
  if (!c) return;
  const items = [
    ...(c.kind === 'text' ? [{ id: 'read', label: 'Marcar como leído', icon: 'check' }] : [{ id: 'join', label: 'Unirse a la voz', icon: 'phone' }, { id: 'video', label: 'Unirse con cámara', icon: 'video' }]),
    ...(canManageChannel(c) ? ['-', { id: 'edit', label: 'Editar canal', icon: 'gear' }, { id: 'delete', label: 'Eliminar canal', icon: 'trash', danger: true }] : []),
  ];
  openMenu(items, anchor, placement, (choice) => {
    if (choice === 'read') markRead(`c:${id}`);
    else if (choice === 'join') { joinVoiceChannel(id); navigate({ kind: 'voice', id }); }
    else if (choice === 'video') { joinVoiceChannel(id, true); navigate({ kind: 'voice', id }); }
    else if (choice === 'edit') editChannelModal(id);
    else if (choice === 'delete') { editChannelModal(id); $('#ec-del')?.click(); }
  });
}

function mobileMoreMenu(anchor) {
  const items = [
    { id: 'search', label: 'Buscar en esta conversación', icon: 'search' },
    { id: 'pins', label: 'Mensajes fijados', icon: 'pin' },
    ...(S.view.kind === 'group' ? [{ id: 'add', label: 'Añadir amigos', icon: 'groupAdd' }, { id: 'rename', label: 'Cambiar nombre', icon: 'pencil' }, '-', { id: 'leave', label: 'Salir del grupo', icon: 'logout', danger: true }] : []),
    ...(S.view.kind === 'channel' && canManageChannel(channelById(S.view.id)) ? [{ id: 'edit', label: 'Editar canal', icon: 'gear' }] : []),
  ];
  openMenu(items, anchor, 'bottom', (choice) => {
    if (choice === 'search') mobileSearch();
    else if (choice === 'pins') openPins();
    else if (choice === 'add') groupPicker({ groupId: S.view.id });
    else if (choice === 'rename') renameGroupModal(S.view.id);
    else if (choice === 'leave') leaveGroupModal(S.view.id);
    else if (choice === 'edit') editChannelModal(S.view.id);
  });
}

function mobileSearch() {
  openModal(`<div class="modal-head"><h2>Buscar mensajes</h2><button class="x" data-act="close-layer">${icon('x')}</button></div><div class="modal-body"><input class="input" id="ms-q" placeholder="¿Qué buscas?" enterkeyhint="search"></div><div class="modal-foot"><button class="btn ghost" data-act="close-layer">Cancelar</button><button class="btn" id="ms-go">Buscar</button></div>`);
  const input = $('#ms-q');
  input.focus();
  const go = () => {
    const q = input.value;
    closeLayer();
    openSearch(q);
  };
  $('#ms-go').addEventListener('click', go);
  input.addEventListener('keydown', (e) => e.key === 'Enter' && go());
}

let adminTimer = null;

async function loadAdmin(quiet) {
  if (S.view.kind !== 'admin') return;
  try {
    S.admin = await api('GET', '/api/admin/overview');
    renderAdmin();
  } catch (err) {
    if (!quiet) toast(err.message, 'error');
  }
  clearTimeout(adminTimer);
  adminTimer = setTimeout(() => loadAdmin(true), 15000);
}

function renderAdmin() {
  const el = $('#admin-view');
  if (!el || !S.admin) return;
  const { totals, users, bans } = S.admin;
  const scroll = el.scrollTop;
  const q = (S.adminQuery || '').toLowerCase();
  const filter = S.adminFilter || 'all';
  const list = users
    .filter((u) => !q || u.displayName.toLowerCase().includes(q) || u.username.toLowerCase().includes(q) || (u.registerIp || '').includes(q) || (u.lastIp || '').includes(q))
    .filter((u) => filter === 'all' || (filter === 'online' && u.online) || (filter === 'banned' && u.banned))
    .sort((a, b) => (b.online - a.online) || (b.lastActive - a.lastActive));
  const stat = (iconName, label, value, sub, color) => `<div class="stat-card"><div class="stat-icon" style="background:${color}">${icon(iconName, 22)}</div><div class="stat-meta"><div class="stat-label">${label}</div><div class="stat-value">${value}</div>${sub ? `<div class="stat-sub">${sub}</div>` : ''}</div></div>`;
  const activity = (u) => (u.online ? '<span class="online-pill"><i></i>Activo ahora</span>' : `<span class="last-seen" title="${esc(fullStamp(u.lastActive))}">${esc(sinceText(u.lastActive))}</span>`);
  const rows = list.map((u) => `<div class="admin-row ${u.banned ? 'is-banned' : ''}">
      <div class="c-user">${avatar(u, { size: 36 })}<div class="who"><div class="n">${esc(u.displayName)}${u.isAdmin ? `<span class="tag admin">ADMIN</span>` : ''}${u.banned ? '<span class="tag banned">BANEADO</span>' : ''}</div><div class="u">${esc(u.username)} · desde ${esc(new Date(u.createdAt).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' }))}</div></div></div>
      <div class="c-activity"><span class="m-label">Actividad</span>${activity(u)}</div>
      <div class="c-ip"><span class="m-label">IP de registro</span><code>${esc(u.registerIp || '—')}</code>${u.lastIp && u.lastIp !== u.registerIp ? `<small>última: <code>${esc(u.lastIp)}</code></small>` : ''}</div>
      <div class="c-num"><span class="m-label">Mensajes</span>${u.messages.toLocaleString('es')}</div>
      <div class="c-num"><span class="m-label">Multimedia</span><span title="${u.files} archivos · ${esc(fmtSize(u.mediaBytes))}">${fmtGB(u.mediaBytes)}</span></div>
      <div class="c-act">${u.isAdmin ? '' : u.banned ? `<button class="btn secondary small" data-act="admin-unban" data-user="${u.id}">Desbanear</button>` : `<button class="btn danger small" data-act="admin-ban" data-user="${u.id}">${icon('ban', 16)} Banear</button>`}</div>
    </div>`).join('');
  el.innerHTML = `<div class="admin-inner">
    <div class="admin-hero"><div><h2>Panel de administración</h2><p>Se actualiza solo cada 15 segundos.</p></div></div>
    <div class="stat-grid">
      ${stat('people', 'Usuarios totales', totals.users.toLocaleString('es'), `${totals.online} en línea ahora`, 'var(--brand)')}
      ${stat('chat', 'Mensajes enviados', totals.messages.toLocaleString('es'), `${totals.channels} canales · ${totals.groups} grupos`, 'var(--green)')}
      ${stat('image', 'Multimedia enviada', fmtGB(totals.mediaBytes), `${totals.files.toLocaleString('es')} archivos`, '#eb459e')}
      ${stat('upload', 'Espacio en disco', fmtGB(totals.diskBytes), 'fotos y avatares guardados', 'var(--yellow)')}
    </div>
    <div class="admin-section"><div class="admin-section-head"><h3>Usuarios</h3><div class="admin-filters">${[['all', 'Todos'], ['online', 'En línea'], ['banned', 'Baneados']].map(([id, label]) => `<button class="tab ${filter === id ? 'active' : ''}" data-act="admin-filter" data-filter="${id}">${label}</button>`).join('')}</div><label class="people-search admin-search"><input id="admin-q" placeholder="Buscar por nombre o IP" value="${esc(S.adminQuery || '')}">${icon('search', 20)}</label></div>
      <div class="admin-table"><div class="admin-row head"><div class="c-user">Usuario</div><div class="c-activity">Última actividad</div><div class="c-ip">IP</div><div class="c-num">Mensajes</div><div class="c-num">Multimedia</div><div class="c-act"></div></div>${rows || '<div class="admin-empty">No hay usuarios que coincidan.</div>'}</div>
    </div>
    <div class="admin-section"><div class="admin-section-head"><h3>IP bloqueadas — ${bans.length}</h3></div>
      ${bans.length ? `<div class="ban-list">${bans.map((b) => `<div class="ban-row"><code>${esc(b.ip)}</code><span>${b.userId ? esc(user(b.userId).displayName) : ''}</span><span class="muted">${esc(sinceText(b.createdAt))}</span><button class="btn secondary small" data-act="admin-unban-ip" data-ip="${esc(b.ip)}">Quitar</button></div>`).join('')}</div>` : '<p class="muted">No hay ninguna IP bloqueada.</p>'}
    </div>
  </div>`;
  el.scrollTop = scroll;
  const input = $('#admin-q');
  if (S.adminFocus) {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  input.addEventListener('input', () => {
    S.adminQuery = input.value;
    S.adminFocus = true;
    renderAdmin();
  });
  input.addEventListener('blur', () => { S.adminFocus = false; });
}

function confirmBan(userId) {
  const info = S.admin?.users.find((u) => u.id === userId);
  const u = info || user(userId);
  const ips = info ? [...new Set([info.registerIp, info.lastIp].filter(Boolean))] : [];
  openModal(`<div class="modal-head"><h2>Banear a ${esc(u.displayName)}</h2><p>Se cerrará su sesión y no podrá volver a entrar ${ips.length ? `desde ${ips.map((ip) => `<code>${esc(ip)}</code>`).join(' ni ')}` : 'desde sus IP conocidas'}. Nadie podrá registrarse ni entrar desde esa conexión hasta que la desbloquees.</p></div><div class="modal-foot"><button class="btn ghost" data-act="close-layer">Cancelar</button><button class="btn danger" id="ban-go">${icon('ban', 16)} Banear</button></div>`);
  $('#ban-go').addEventListener('click', async () => {
    try {
      await api('POST', `/api/admin/users/${userId}/ban`);
      closeLayer();
      toast(`${u.displayName} está baneado.`, 'ok');
      loadAdmin(true);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

async function adminUnban(userId) {
  try {
    await api('POST', `/api/admin/users/${userId}/unban`);
    toast('Usuario desbaneado.', 'ok');
    loadAdmin(true);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function adminUnbanIp(ip) {
  try {
    await api('DELETE', `/api/admin/bans/${encodeURIComponent(ip)}`);
    toast(`IP ${ip} desbloqueada.`, 'ok');
    loadAdmin(true);
  } catch (err) {
    toast(err.message, 'error');
  }
}

function toggleCallFullscreen() {
  const stage = $('#call-stage') || $('#voice-view');
  if (!stage) return;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else if (stage.requestFullscreen) stage.requestFullscreen().catch(() => stage.classList.toggle('full'));
  else stage.classList.toggle('full');
}

async function logout() {
  if (voice.active) voice.leave();
  await api('POST', '/api/logout').catch(() => {});
  S.msgs.clear();
  showAuth('login');
}

const BANNER_COLORS = ['#5865F2', '#3BA55C', '#FAA61A', '#ED4245', '#EB459E', '#00A8FC', '#9B59B6', '#1ABC9C', '#E67E22', '#2C2F33', '#99AAB5', '#F1C40F'];

function openSettings(requested) {
  let tab = requested || 'account';
  closeLayer();
  $('#settings')?.remove();
  const el = document.createElement('div');
  el.id = 'settings';
  el.className = 'settings';
  document.body.appendChild(el);
  const tabs = [
    ['h', 'Ajustes de usuario'],
    ['account', 'Mi cuenta'],
    ['profile', 'Perfiles'],
    ['sep'],
    ['h', 'Ajustes de la aplicación'],
    ['voice', 'Voz y audio'],
    ['notifications', 'Notificaciones'],
    ['sep'],
    ['logout', 'Cerrar sesión'],
  ];
  if (isMobile() && !requested) el.classList.add('show-nav');
  const label = (id) => tabs.find((t) => t[0] === id)?.[1] || '';
  const draw = () => {
    el.innerHTML = `<div class="settings-side thin-scroll"><div class="settings-mobile-top mobile-only"><span>Ajustes</span><button data-act="close-settings" aria-label="Cerrar">${icon('x', 22)}</button></div><nav>${tabs.map(([id, text]) => id === 'h' ? `<h5>${text}</h5>` : id === 'sep' ? '<div class="sep"></div>' : `<button class="item ${id === tab ? 'active' : ''} ${id === 'logout' ? 'danger' : ''}" data-stab="${id}">${text}</button>`).join('')}</nav></div><div class="settings-content thin-scroll"><div class="settings-mobile-top mobile-only"><button data-stab-back aria-label="Volver">${icon('back', 22)}</button><span>${esc(label(tab))}</span><button data-act="close-settings" aria-label="Cerrar">${icon('x', 22)}</button></div><div class="inner" id="settings-inner"></div><div class="settings-close"><button data-act="close-settings">${icon('x', 18)}</button><span>ESC</span></div></div>`;
    $$('[data-stab]', el).forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.stab === 'logout') {
        el.remove();
        return logout();
      }
      tab = b.dataset.stab;
      stopMicTest();
      el.classList.remove('show-nav');
      draw();
    }));
    $('[data-stab-back]', el)?.addEventListener('click', () => {
      stopMicTest();
      $('.save-bar')?.remove();
      el.classList.add('show-nav');
    });
    const inner = $('#settings-inner', el);
    if (tab === 'account') settingsAccount(inner);
    if (tab === 'profile') settingsProfile(inner);
    if (tab === 'voice') settingsVoice(inner);
    if (tab === 'notifications') settingsNotifications(inner);
  };
  draw();
}

function closeSettings() {
  stopMicTest();
  $('#settings')?.remove();
  $('.save-bar')?.remove();
}

function settingsAccount(inner) {
  const me = S.me;
  inner.innerHTML = `<h2>Mi cuenta</h2>
  <div class="account-card"><div class="banner" style="background:${esc(me.bannerColor)}"></div><div class="top"><div class="avatar-wrap">${avatar(me, { size: 80, status: true, ring: 'var(--bg-tertiary)' })}</div><div class="who">${esc(me.displayName)}</div><button class="btn small" data-stab-go="profile">Editar perfil de usuario</button></div>
  <div class="fields"><div class="frow"><div><div class="flabel">Nombre visible</div><div class="fval">${esc(me.displayName)}</div></div><button class="btn secondary small" data-edit="displayName">Editar</button></div><div class="frow"><div><div class="flabel">Nombre de usuario</div><div class="fval">${esc(me.username)}</div></div></div><div class="frow"><div><div class="flabel">Miembro desde</div><div class="fval">${esc(new Date(me.createdAt).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' }))}</div></div></div></div></div>
  <div class="settings-section"><h3>Contraseña</h3><p>Cambia la contraseña con la que entras a Charla.</p><button class="btn" id="pw-btn">Cambiar contraseña</button></div>`;
  $('[data-stab-go]', inner).addEventListener('click', () => openSettings('profile'));
  $('[data-edit="displayName"]', inner).addEventListener('click', () => {
    openModal(`<div class="modal-head" style="text-align:center"><h2>Cambia tu nombre visible</h2><button class="x" data-act="close-layer">${icon('x')}</button></div><div class="modal-body"><div class="field"><label>Nombre visible</label><input class="input" id="dn-input" maxlength="32" value="${esc(me.displayName)}"></div></div><div class="modal-foot"><button class="btn ghost" data-act="close-layer">Cancelar</button><button class="btn" id="dn-save">Hecho</button></div>`);
    const input = $('#dn-input');
    input.focus();
    input.select();
    const go = async () => {
      await updateMe({ displayName: input.value });
      closeLayer();
      settingsAccount(inner);
    };
    $('#dn-save').addEventListener('click', go);
    input.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  });
  $('#pw-btn', inner).addEventListener('click', () => {
    openModal(`<div class="modal-head" style="text-align:center"><h2>Cambia tu contraseña</h2><p>Escribe tu contraseña actual y una nueva.</p><button class="x" data-act="close-layer">${icon('x')}</button></div><div class="modal-body"><div id="pw-err"></div><div class="field"><label>Contraseña actual</label><input class="input" type="password" id="pw-cur" autocomplete="current-password"></div><div class="field"><label>Nueva contraseña</label><input class="input" type="password" id="pw-new" autocomplete="new-password"></div><div class="field" style="margin:0"><label>Confirmar nueva contraseña</label><input class="input" type="password" id="pw-new2" autocomplete="new-password"></div></div><div class="modal-foot"><button class="btn ghost" data-act="close-layer">Cancelar</button><button class="btn" id="pw-save">Hecho</button></div>`);
    $('#pw-cur').focus();
    $('#pw-save').addEventListener('click', async () => {
      if ($('#pw-new').value !== $('#pw-new2').value) {
        $('#pw-err').innerHTML = '<div class="form-error">Las contraseñas nuevas no coinciden.</div>';
        return;
      }
      try {
        await api('PATCH', '/api/me', { currentPassword: $('#pw-cur').value, newPassword: $('#pw-new').value });
        closeLayer();
        toast('Contraseña actualizada.', 'ok');
      } catch (err) {
        $('#pw-err').innerHTML = `<div class="form-error">${esc(err.message)}</div>`;
      }
    });
  });
}

function settingsProfile(inner) {
  const draft = { displayName: S.me.displayName, about: S.me.about, bannerColor: S.me.bannerColor, avatar: S.me.avatar, avatarFile: undefined, customStatus: S.me.customStatus };
  const dirty = () => draft.displayName !== S.me.displayName || draft.about !== S.me.about || draft.bannerColor !== S.me.bannerColor || draft.avatarFile !== undefined || draft.customStatus !== S.me.customStatus;
  const preview = () => {
    const u = { ...S.me, displayName: draft.displayName || S.me.username, about: draft.about, bannerColor: draft.bannerColor, avatar: draft.avatar, customStatus: draft.customStatus };
    $('#profile-preview', inner).innerHTML = `<div class="popout" style="position:relative">${profileHTML(u)}</div>`;
    let bar = $('.save-bar');
    if (dirty() && !bar) {
      bar = document.createElement('div');
      bar.className = 'save-bar';
      bar.innerHTML = '<span>¡Cuidado! Tienes cambios sin guardar.</span><div style="display:flex;gap:8px"><button class="btn ghost small" id="sb-reset">Restablecer</button><button class="btn success small" id="sb-save">Guardar cambios</button></div>';
      document.body.appendChild(bar);
      $('#sb-reset').addEventListener('click', () => {
        bar.remove();
        settingsProfile(inner);
      });
      $('#sb-save').addEventListener('click', async () => {
        const patch = { displayName: draft.displayName, about: draft.about, bannerColor: draft.bannerColor, customStatus: draft.customStatus };
        try {
          if (draft.avatarFile) patch.avatar = (await uploadFile(draft.avatarFile, () => {})).file;
          else if (draft.avatarFile === null) patch.avatar = null;
          await updateMe(patch);
          bar.remove();
          toast('Perfil actualizado.', 'ok');
          settingsProfile(inner);
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    } else if (!dirty() && bar) bar.remove();
  };
  inner.innerHTML = `<h2>Perfiles</h2><div class="profile-editor"><div class="form">
    <div class="field"><label>Nombre visible</label><input class="input" id="pe-name" maxlength="32" value="${esc(draft.displayName)}"></div>
    <div class="field"><label>Avatar</label><div style="display:flex;gap:8px"><button class="btn small" id="pe-avatar">Cambiar avatar</button>${S.me.avatar ? '<button class="btn ghost small" id="pe-avatar-rm">Quitar avatar</button>' : ''}</div><input type="file" id="pe-avatar-file" accept="image/*" hidden></div>
    <div class="field"><label>Color del banner</label><div class="color-row">${BANNER_COLORS.map((c) => `<button style="background:${c}" data-color="${c}" class="${c.toLowerCase() === (draft.bannerColor || '').toLowerCase() ? 'sel' : ''}"></button>`).join('')}<input type="color" id="pe-color" value="${esc(draft.bannerColor || '#5865f2')}" style="width:40px;height:40px;border:0;padding:0;background:none;cursor:pointer"></div></div>
    <div class="field"><label>Estado personalizado</label><input class="input" id="pe-status" maxlength="128" value="${esc(draft.customStatus)}" placeholder="¿Qué estás haciendo?"></div>
    <div class="field"><label>Sobre mí</label><textarea class="input" id="pe-about" maxlength="190" rows="4" placeholder="Cuéntale a la gente algo sobre ti">${esc(draft.about)}</textarea><div class="hint" id="pe-count">${190 - draft.about.length}</div></div>
  </div><div class="preview"><div class="field"><label>Vista previa</label></div><div id="profile-preview"></div></div></div>`;
  $('#pe-name', inner).addEventListener('input', (e) => { draft.displayName = e.target.value; preview(); });
  $('#pe-status', inner).addEventListener('input', (e) => { draft.customStatus = e.target.value; preview(); });
  $('#pe-about', inner).addEventListener('input', (e) => { draft.about = e.target.value; $('#pe-count', inner).textContent = 190 - draft.about.length; preview(); });
  $$('[data-color]', inner).forEach((b) => b.addEventListener('click', () => {
    draft.bannerColor = b.dataset.color;
    $$('[data-color]', inner).forEach((x) => x.classList.toggle('sel', x === b));
    preview();
  }));
  $('#pe-color', inner).addEventListener('input', (e) => { draft.bannerColor = e.target.value; preview(); });
  $('#pe-avatar', inner).addEventListener('click', () => $('#pe-avatar-file', inner).click());
  $('#pe-avatar-rm', inner)?.addEventListener('click', () => { draft.avatarFile = null; draft.avatar = null; preview(); });
  $('#pe-avatar-file', inner).addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) return toast('El avatar debe pesar menos de 8 MB.', 'error');
    draft.avatarFile = f;
    draft.avatar = URL.createObjectURL(f);
    preview();
  });
  preview();
}

let micTest = null;

let camTest = null;

function stopCamTest() {
  if (!camTest) return;
  camTest.getTracks().forEach((t) => t.stop());
  camTest = null;
}

function stopMicTest() {
  stopCamTest();
  if (!micTest) return;
  cancelAnimationFrame(micTest.raf);
  micTest.stream.getTracks().forEach((t) => t.stop());
  micTest.ctx.close();
  micTest = null;
}

async function settingsVoice(inner) {
  const st = S.settings;
  let inputs = [];
  let outputs = [];
  let cams = [];
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    inputs = devices.filter((d) => d.kind === 'audioinput');
    outputs = devices.filter((d) => d.kind === 'audiooutput');
    cams = devices.filter((d) => d.kind === 'videoinput');
  } catch {}
  const opt = (list, sel) => `<option value="">Predeterminado</option>${list.filter((d) => d.deviceId && d.deviceId !== 'default').map((d, i) => `<option value="${esc(d.deviceId)}" ${d.deviceId === sel ? 'selected' : ''}>${esc(d.label || `Dispositivo ${i + 1}`)}</option>`).join('')}`;
  const secure = window.isSecureContext;
  inner.innerHTML = `<h2>Voz y audio</h2>
  ${secure ? '' : '<div class="form-error" style="margin-bottom:20px">Esta página no se abrió con https://, así que el navegador no deja usar el micrófono. Entra con la dirección https:// y acepta el certificado.</div>'}
  <div style="display:flex;gap:16px;flex-wrap:wrap"><div class="field" style="flex:1;min-width:220px"><label>Dispositivo de entrada</label><select class="select" id="sv-in">${opt(inputs, st.inputDevice)}</select></div><div class="field" style="flex:1;min-width:220px"><label>Dispositivo de salida</label><select class="select" id="sv-out">${opt(outputs, st.outputDevice)}</select></div></div>
  <div class="field"><label>Volumen de salida — <span id="sv-vol-label">${Math.round(st.outputVolume * 100)}%</span></label><input type="range" id="sv-vol" min="0" max="1" step="0.01" value="${st.outputVolume}" style="width:100%;accent-color:var(--brand)"></div>
  <div class="settings-section" style="margin-top:20px;padding-top:20px"><h3>Prueba de micrófono</h3><p>¿Tienes problemas con el micrófono? Empieza una prueba y di algo bobo: verás la barra moverse.</p><button class="btn" id="sv-test">Vamos a comprobarlo</button><div class="meter"><i id="sv-meter"></i></div></div>
  <div class="settings-section" style="margin-top:20px;padding-top:20px"><h3>Sensibilidad de entrada</h3><p>A partir de este nivel se considera que estás hablando (el anillo verde de tu avatar).</p><input type="range" id="sv-sens" min="0.005" max="0.1" step="0.001" value="${st.sensitivity}" style="width:100%;accent-color:var(--brand)"></div>
  <div class="settings-section" style="margin-top:20px;padding-top:20px"><h3>Procesamiento de voz</h3>
    <div class="toggle-row"><div><div class="t">Cancelación de eco</div></div><button class="switch ${st.echoCancellation ? 'on' : ''}" data-toggle="echoCancellation"></button></div>
    <div class="toggle-row"><div><div class="t">Supresión de ruido</div><div class="d">Reduce el ruido de fondo del micrófono.</div></div><button class="switch ${st.noiseSuppression ? 'on' : ''}" data-toggle="noiseSuppression"></button></div>
  </div>
  <div class="settings-section" style="margin-top:20px;padding-top:20px"><h3>Ajustes de vídeo</h3><div class="cam-preview" id="sv-cam-preview"><div class="cam-empty">${icon('video', 40)}<span>Prueba tu cámara antes de una videollamada.</span></div></div><div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-end;margin-top:16px"><div class="field" style="flex:1;min-width:220px;margin:0"><label>Cámara</label><select class="select" id="sv-cam">${opt(cams, st.videoDevice)}</select></div><button class="btn" id="sv-cam-test">Probar vídeo</button></div></div>`;
  const persist = () => save('settings', S.settings);
  $('#sv-in', inner).addEventListener('change', (e) => { st.inputDevice = e.target.value; persist(); voice.switchInput(); });
  $('#sv-out', inner).addEventListener('change', (e) => {
    st.outputDevice = e.target.value;
    persist();
    for (const a of $$('#audio-sink audio')) a.setSinkId?.(st.outputDevice || '').catch(() => {});
  });
  $('#sv-vol', inner).addEventListener('input', (e) => {
    st.outputVolume = Number(e.target.value);
    $('#sv-vol-label', inner).textContent = `${Math.round(st.outputVolume * 100)}%`;
    voice.setOutputVolume(st.outputVolume);
    persist();
  });
  $('#sv-sens', inner).addEventListener('input', (e) => { st.sensitivity = Number(e.target.value); persist(); });
  const startCamTest = async () => {
    stopCamTest();
    try {
      const video = st.videoDevice ? { deviceId: { ideal: st.videoDevice } } : true;
      camTest = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.autoplay = true;
      v.className = 'mirror';
      v.srcObject = camTest;
      $('#sv-cam-preview', inner).replaceChildren(v);
      $('#sv-cam-test', inner).textContent = 'Detener vídeo';
      if (!cams.some((d) => d.label)) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        cams = devices.filter((d) => d.kind === 'videoinput');
        $('#sv-cam', inner).innerHTML = opt(cams, st.videoDevice);
      }
    } catch (err) {
      toast(err.name === 'NotAllowedError' ? 'Permiso de cámara denegado.' : 'No se pudo abrir la cámara.', 'error');
    }
  };
  $('#sv-cam', inner).addEventListener('change', (e) => {
    st.videoDevice = e.target.value;
    persist();
    if (camTest) startCamTest();
  });
  $('#sv-cam-test', inner).addEventListener('click', (e) => {
    if (camTest) {
      stopCamTest();
      e.target.textContent = 'Probar vídeo';
      $('#sv-cam-preview', inner).innerHTML = `<div class="cam-empty">${icon('video', 40)}<span>Prueba tu cámara antes de una videollamada.</span></div>`;
      return;
    }
    startCamTest();
  });
  $$('[data-toggle]', inner).forEach((b) => b.addEventListener('click', () => {
    st[b.dataset.toggle] = !st[b.dataset.toggle];
    b.classList.toggle('on', st[b.dataset.toggle]);
    persist();
    voice.switchInput();
  }));
  $('#sv-test', inner).addEventListener('click', async (e) => {
    if (micTest) {
      stopMicTest();
      e.target.textContent = 'Vamos a comprobarlo';
      $('#sv-meter', inner).style.width = '0';
      return;
    }
    try {
      const stream = await voice.getMic();
      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      micTest = { stream, ctx, raf: 0 };
      e.target.textContent = 'Detener prueba';
      const loop = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) sum += ((v - 128) / 128) ** 2;
        const rms = Math.sqrt(sum / data.length);
        const bar = $('#sv-meter');
        if (bar) {
          bar.style.width = `${Math.min(100, rms * 400)}%`;
          bar.style.background = rms > S.settings.sensitivity ? 'var(--green)' : 'var(--yellow)';
        }
        micTest.raf = requestAnimationFrame(loop);
      };
      loop();
      if (!inputs.some((d) => d.label)) settingsVoice(inner);
    } catch (err) {
      toast(err.name === 'NotAllowedError' ? 'Permiso de micrófono denegado.' : err.message, 'error');
    }
  });
}

function settingsNotifications(inner) {
  const st = S.settings;
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  inner.innerHTML = `<h2>Notificaciones</h2>
  <div class="toggle-row"><div><div class="t">Activar notificaciones de escritorio</div><div class="d">Avisos del sistema para mensajes directos, menciones y llamadas cuando la pestaña no está visible.${perm === 'denied' ? ' <b style="color:var(--red)">El navegador las tiene bloqueadas.</b>' : ''}${perm === 'unsupported' || !window.isSecureContext ? ' <b style="color:var(--yellow)">Requiere abrir Charla con https://.</b>' : ''}</div></div><button class="switch ${st.desktop && perm === 'granted' ? 'on' : ''}" id="sn-desk"></button></div>
  <div class="toggle-row"><div><div class="t">Sonidos</div><div class="d">Mensajes, entrar y salir de la voz, llamadas.</div></div><button class="switch ${st.sounds ? 'on' : ''}" id="sn-sound"></button></div>`;
  $('#sn-desk', inner).addEventListener('click', async (e) => {
    if (!st.desktop) {
      if (!('Notification' in window)) return toast('Este navegador no permite notificaciones aquí.', 'error');
      const p = await Notification.requestPermission();
      if (p !== 'granted') return toast('No se concedió el permiso de notificaciones.', 'error');
      st.desktop = true;
    } else st.desktop = false;
    save('settings', st);
    e.target.classList.toggle('on', st.desktop);
  });
  $('#sn-sound', inner).addEventListener('click', (e) => {
    st.sounds = !st.sounds;
    sounds.enabled = st.sounds;
    save('settings', st);
    e.target.classList.toggle('on', st.sounds);
    if (st.sounds) sounds.play('message');
  });
}

function toast(text, kind = '') {
  let box = $('#toasts');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toasts';
    box.className = 'toasts';
    document.body.appendChild(box);
  }
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = text;
  box.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

const tooltip = $('#tooltip');
let tipTarget = null;

document.addEventListener('mouseover', (e) => {
  if (isTouch()) return;
  const t = e.target.closest('[data-tip]');
  if (t === tipTarget) return;
  tipTarget = t;
  if (!t || !t.dataset.tip) {
    tooltip.hidden = true;
    return;
  }
  const pos = t.dataset.tipPos || 'top';
  tooltip.textContent = t.dataset.tip;
  tooltip.className = `tooltip ${pos} ${pos === 'right' ? 'big' : ''}`;
  tooltip.hidden = false;
  const r = t.getBoundingClientRect();
  const w = tooltip.offsetWidth;
  const h = tooltip.offsetHeight;
  let x;
  let y;
  if (pos === 'right') {
    x = r.right + 12;
    y = r.top + r.height / 2 - h / 2;
  } else if (pos === 'bottom') {
    x = r.left + r.width / 2 - w / 2;
    y = r.bottom + 8;
  } else {
    x = r.left + r.width / 2 - w / 2;
    y = r.top - h - 8;
  }
  tooltip.style.left = `${Math.max(4, Math.min(x, innerWidth - w - 4))}px`;
  tooltip.style.top = `${Math.max(4, y)}px`;
});

document.addEventListener('mousedown', () => {
  tooltip.hidden = true;
  tipTarget = null;
});

document.addEventListener('click', (e) => {
  if (e.target.matches('[data-backdrop]')) {
    closeLayer();
    return;
  }
  const spoiler = e.target.closest('.spoiler');
  if (spoiler) spoiler.classList.add('shown');
  const mention = e.target.closest('.mention[data-user]');
  if (mention) return openProfile(Number(mention.dataset.user), mention);
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const msgEl = el.closest('.msg');
  const msgId = msgEl && !msgEl.closest('.side-panel, .preview-msg') ? (Number(msgEl.dataset.id) || msgEl.dataset.id) : null;
  const uid = Number(el.dataset.user);
  switch (act) {
    case 'go-home': navigate({ kind: 'home' }); break;
    case 'go-server': {
      const last = load('lastChannel', null);
      const c = (last && channelById(last)) || S.channels.find((x) => x.kind === 'text');
      if (c) navigate({ kind: 'channel', id: c.id });
      break;
    }
    case 'invite': inviteModal(); break;
    case 'open-channel': save('lastChannel', Number(el.dataset.id)); navigate({ kind: 'channel', id: Number(el.dataset.id) }); break;
    case 'open-voice': {
      const id = Number(el.dataset.id);
      if (voice.room !== `v:${id}`) joinVoiceChannel(id);
      navigate({ kind: 'voice', id });
      break;
    }
    case 'open-voice-room':
      if (voice.room) navigate(viewForKey(voice.room));
      break;
    case 'join-voice': joinVoiceChannel(Number(el.dataset.id), !!el.dataset.video); break;
    case 'open-group': e.stopPropagation(); closeLayer(); navigate({ kind: 'group', id: Number(el.dataset.id) }); break;
    case 'group-menu': e.stopPropagation(); groupMenu(Number(el.dataset.id), el, 'bottom'); break;
    case 'group-add': e.stopPropagation(); groupPicker({ groupId: Number(el.dataset.id) }); break;
    case 'group-kick': e.stopPropagation(); kickFromGroup(Number(el.dataset.id), uid); break;
    case 'rename-group': renameGroupModal(Number(el.dataset.id)); break;
    case 'new-group': e.stopPropagation(); groupPicker(); break;
    case 'create-channel': e.stopPropagation(); createChannelModal(el.dataset.kind); break;
    case 'edit-channel': e.stopPropagation(); editChannelModal(Number(el.dataset.id)); break;
    case 'go-admin': navigate({ kind: 'admin' }); break;
    case 'admin-refresh': loadAdmin(); break;
    case 'admin-filter': S.adminFilter = el.dataset.filter; renderAdmin(); break;
    case 'admin-ban': confirmBan(uid); break;
    case 'admin-unban': adminUnban(uid); break;
    case 'admin-unban-ip': adminUnbanIp(el.dataset.ip); break;
    case 'video-call':
      e.stopPropagation();
      closeLayer();
      if (el.dataset.group) startGroupCall(Number(el.dataset.group), true);
      else startCall(uid, true);
      break;
    case 'toggle-video': voice.setVideo(!voice.videoOn); break;
    case 'flip-camera': voice.flipCamera(); break;
    case 'call-fullscreen': toggleCallFullscreen(); break;
    case 'tile-focus':
      e.stopPropagation();
      S.focusTile = S.focusTile === uid ? null : uid;
      renderCallStage();
      renderVoiceView();
      attachVideos();
      break;
    case 'mobile-more': mobileMoreMenu(el); break;
    case 'close-nav': setNav(false); break;
    case 'close-drawer': S.membersDrawer = false; renderMembers(); renderHeader(); break;
    case 'open-dm':
      e.stopPropagation();
      if (uid) {
        closeLayer();
        navigate({ kind: 'dm', userId: uid });
      } else if (el.dataset.id) navigate({ kind: 'voice', id: Number(el.dataset.id) });
      break;
    case 'call':
      e.stopPropagation();
      closeLayer();
      if (el.dataset.group) startGroupCall(Number(el.dataset.group));
      else startCall(uid);
      break;
    case 'hangup': hangUp(); break;
    case 'toggle-mute': voice.toggleMute(); sounds.play(voice.muted ? 'mute' : 'unmute'); renderUserPanel(); break;
    case 'toggle-deafen': voice.toggleDeafen(); sounds.play(voice.deafened ? 'mute' : 'unmute'); renderUserPanel(); break;
    case 'settings': closeLayer(); openSettings(el.dataset.tab); break;
    case 'close-settings': closeSettings(); break;
    case 'status-menu': statusMenu(el); break;
    case 'server-menu': serverMenu(el); break;
    case 'quick-switch': quickSwitcher(); break;
    case 'toggle-cat':
      S.collapsed[el.dataset.cat] = !S.collapsed[el.dataset.cat];
      save('collapsed', S.collapsed);
      renderSidebar();
      break;
    case 'toggle-members':
      if (isNarrow()) S.membersDrawer = !S.membersDrawer;
      else {
        S.showMembers = !S.showMembers;
        save('showMembers', S.showMembers);
      }
      renderMembers();
      renderHeader();
      break;
    case 'toggle-nav': setNav(!$('#app').classList.contains('nav-open')); break;
    case 'home-tab': S.homeTab = el.dataset.tab; renderMain(); break;
    case 'user-menu': e.stopPropagation(); userMenu(uid, el, 'bottom'); break;
    case 'profile': e.stopPropagation(); openProfile(uid, el); break;
    case 'attach': $('#file-input').click(); break;
    case 'emoji-composer': openEmojiPicker(el, (emoji) => insertText(emoji)); break;
    case 'remove-upload':
      S.uploads = S.uploads.filter((u) => u.id !== Number(el.dataset.id));
      renderComposerExtra();
      break;
    case 'cancel-reply': S.replyTo = null; renderComposerExtra(); break;
    case 'react': if (msgId) toggleReaction(msgId, el.dataset.emoji); break;
    case 'react-pick': if (msgId) { msgEl.classList.add('menu-open'); openEmojiPicker(el, (emoji) => toggleReaction(msgId, emoji), 'left'); } break;
    case 'reply': if (msgId) startReply(msgId); break;
    case 'edit': if (msgId) startEdit(msgId); break;
    case 'edit-cancel': cancelEdit(); break;
    case 'edit-save': saveEdit(Number(el.dataset.id)); break;
    case 'more': if (msgId) messageMenu(msgId, el, 'left'); break;
    case 'jump': closePanel(); jumpTo(el.dataset.id); break;
    case 'lightbox': e.preventDefault(); openLightbox(el.dataset.src, el.dataset.name); break;
    case 'pins': S.panel?.kind === 'pins' ? closePanel() : openPins(); break;
    case 'close-panel': closePanel(); break;
    case 'close-layer': closeLayer(); break;
    case 'ring-accept': acceptRing(!!el.dataset.audio); break;
    case 'ring-decline': declineRing(); break;
  }
});

document.addEventListener('contextmenu', (e) => {
  const msgEl = e.target.closest('.msg');
  if (msgEl && $('#messages')?.contains(msgEl) && !msgEl.classList.contains('pending') && !e.target.closest('a, textarea')) {
    e.preventDefault();
    messageMenu(Number(msgEl.dataset.id), { left: e.clientX, top: e.clientY, right: e.clientX, bottom: e.clientY, width: 0, height: 0 }, 'point');
    return;
  }
  const point = { left: e.clientX, top: e.clientY, right: e.clientX, bottom: e.clientY, width: 0, height: 0 };
  const u = e.target.closest('[data-ctx="user"]');
  if (u) {
    e.preventDefault();
    userMenu(Number(u.dataset.user), point, 'point');
    return;
  }
  const g = e.target.closest('[data-ctx="group"]');
  if (g) {
    e.preventDefault();
    groupMenu(Number(g.dataset.id), point, 'point');
    return;
  }
  const c = e.target.closest('[data-ctx="channel"]');
  if (c) {
    e.preventDefault();
    channelMenu(Number(c.dataset.id), point, 'point');
  }
});

let pressTimer = null;
let pressStart = null;

document.addEventListener('touchstart', (e) => {
  if (e.touches.length !== 1) return;
  const target = e.target.closest('.msg, [data-ctx]');
  if (!target || e.target.closest('a, textarea, input, button.reaction, .msg-attachment')) return;
  if (target.classList.contains('msg') && (!$('#messages')?.contains(target) || target.classList.contains('pending'))) return;
  const t = e.touches[0];
  pressStart = { x: t.clientX, y: t.clientY };
  clearTimeout(pressTimer);
  pressTimer = setTimeout(() => {
    pressTimer = null;
    const point = { left: pressStart.x, top: pressStart.y, right: pressStart.x, bottom: pressStart.y, width: 0, height: 0 };
    navigator.vibrate?.(12);
    window.__suppressClick = Date.now();
    if (target.classList.contains('msg')) messageMenu(Number(target.dataset.id) || target.dataset.id, point, 'point');
    else if (target.dataset.ctx === 'user') userMenu(Number(target.dataset.user), point, 'point');
    else if (target.dataset.ctx === 'group') groupMenu(Number(target.dataset.id), point, 'point');
    else if (target.dataset.ctx === 'channel') channelMenu(Number(target.dataset.id), point, 'point');
  }, 480);
}, { passive: true });

document.addEventListener('touchmove', (e) => {
  if (!pressTimer || !pressStart) return;
  const t = e.touches[0];
  if (Math.abs(t.clientX - pressStart.x) > 10 || Math.abs(t.clientY - pressStart.y) > 10) {
    clearTimeout(pressTimer);
    pressTimer = null;
  }
}, { passive: true });

for (const type of ['touchend', 'touchcancel']) {
  document.addEventListener(type, () => {
    clearTimeout(pressTimer);
    pressTimer = null;
  }, { passive: true });
}

document.addEventListener('click', (e) => {
  if (window.__suppressClick && Date.now() - window.__suppressClick < 700) {
    e.stopPropagation();
    e.preventDefault();
    window.__suppressClick = 0;
  }
}, true);

function syncViewport() {
  const vv = window.visualViewport;
  const h = vv ? vv.height : window.innerHeight;
  document.documentElement.style.setProperty('--app-height', `${Math.round(h)}px`);
  if (vv && window.scrollY) window.scrollTo(0, 0);
}

syncViewport();
window.visualViewport?.addEventListener('resize', syncViewport);
window.addEventListener('resize', syncViewport);
window.addEventListener('orientationchange', () => setTimeout(syncViewport, 300));

narrowMq.addEventListener?.('change', () => {
  if (!S.mounted) return;
  S.membersDrawer = false;
  renderMembers();
  renderHeader();
});

mobileMq.addEventListener?.('change', () => {
  if (!S.mounted) return;
  if (!isMobile()) setNav(false);
  closeLayer();
});

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && S.mounted) {
    e.preventDefault();
    quickSwitcher();
    return;
  }
  if (e.key === 'Escape') {
    if ($('#layer').innerHTML) {
      closeLayer();
      return;
    }
    if ($('#settings')) {
      closeSettings();
      return;
    }
    if (S.panel) closePanel();
    if (S.membersDrawer) {
      S.membersDrawer = false;
      renderMembers();
      renderHeader();
    }
  }
  if (!S.mounted || e.ctrlKey || e.metaKey || e.altKey) return;
  const active = document.activeElement;
  const typing = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);
  if (!typing && e.key.length === 1 && !$('#layer').innerHTML && !$('#settings')) $('#composer-input')?.focus();
});

let dragDepth = 0;

document.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer?.types.includes('Files') || !$('#chat-column')) return;
  dragDepth++;
  if (!$('#drop-overlay')) {
    const o = document.createElement('div');
    o.id = 'drop-overlay';
    o.className = 'drop-overlay';
    o.innerHTML = `<div class="card"><div class="inner"><h3>Subir a ${esc(S.view.kind === 'channel' ? '#' + (channelById(S.view.id)?.name || '') : user(S.view.userId).displayName)}</h3><p>Puedes añadir comentarios antes de subirlo.</p></div></div>`;
    document.body.appendChild(o);
  }
});
document.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) $('#drop-overlay')?.remove();
});
document.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
});
document.addEventListener('drop', (e) => {
  dragDepth = 0;
  $('#drop-overlay')?.remove();
  if (!e.dataTransfer?.files.length || !$('#chat-column')) return;
  e.preventDefault();
  addUploads([...e.dataTransfer.files]);
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && S.mounted) {
    const key = currentKey();
    if (key && isAtBottom()) markRead(key);
  }
});

window.addEventListener('focus', () => {
  const key = currentKey();
  if (key && S.mounted && isAtBottom()) markRead(key);
});

window.addEventListener('beforeunload', () => {
  if (voice.active) wsSend({ type: 'voice_leave' });
});

start();
