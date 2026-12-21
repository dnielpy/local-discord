import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { WebSocketServer } from 'ws';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const PORT = Number(process.env.PORT || 8000);
const COOKIE = 'charla_session';
const MAX_UPLOAD = 25 * 1024 * 1024;
const AVATAR_COLORS = ['#5865F2', '#757E8A', '#3BA55C', '#FAA61A', '#ED4245', '#EB459E'];

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'charla.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  avatar_color TEXT NOT NULL,
  avatar_path TEXT,
  banner_color TEXT,
  about TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'online',
  custom_status TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_seen INTEGER
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  topic TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel TEXT NOT NULL,
  author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL DEFAULT '',
  attachment TEXT,
  reply_to INTEGER,
  pinned INTEGER NOT NULL DEFAULT 0,
  edited_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_channel ON messages(channel, id);
CREATE TABLE IF NOT EXISTS reactions (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);
`);

if (!db.prepare('SELECT COUNT(*) AS n FROM channels').get().n) {
  const insert = db.prepare('INSERT INTO channels (name, kind, topic, position) VALUES (?, ?, ?, ?)');
  insert.run('general', 'text', 'Charla libre de la red local', 0);
  insert.run('fotos', 'text', 'Comparte tus fotos aquí', 1);
  insert.run('juegos', 'text', 'Partidas, LAN y torneos', 2);
  insert.run('General', 'voice', '', 3);
  insert.run('Juegos', 'voice', '', 4);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [saltHex, hashHex] = stored.split(':');
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64);
  return crypto.timingSafeEqual(expected, actual);
}

function publicUser(row) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarColor: row.avatar_color,
    avatar: row.avatar_path ? `/uploads/${row.avatar_path}` : null,
    bannerColor: row.banner_color || row.avatar_color,
    about: row.about,
    status: row.status,
    customStatus: row.custom_status,
    createdAt: row.created_at,
    lastSeen: row.last_seen,
  };
}

function allUsers() {
  return db.prepare('SELECT * FROM users ORDER BY display_name COLLATE NOCASE').all().map(publicUser);
}

function getUser(id) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return row ? publicUser(row) : null;
}

function allChannels() {
  return db.prepare('SELECT id, name, kind, topic, position FROM channels ORDER BY position, id').all();
}

function reactionsFor(messageIds) {
  if (!messageIds.length) return new Map();
  const rows = db.prepare(`SELECT message_id, user_id, emoji FROM reactions WHERE message_id IN (${messageIds.map(() => '?').join(',')}) ORDER BY rowid`).all(...messageIds);
  const byMessage = new Map();
  for (const row of rows) {
    if (!byMessage.has(row.message_id)) byMessage.set(row.message_id, []);
    const list = byMessage.get(row.message_id);
    let entry = list.find((r) => r.emoji === row.emoji);
    if (!entry) {
      entry = { emoji: row.emoji, users: [] };
      list.push(entry);
    }
    entry.users.push(row.user_id);
  }
  return byMessage;
}

function formatMessages(rows) {
  const reactions = reactionsFor(rows.map((r) => r.id));
  const replyIds = [...new Set(rows.map((r) => r.reply_to).filter(Boolean))];
  const replies = new Map();
  if (replyIds.length) {
    const replyRows = db.prepare(`SELECT id, author_id, content, attachment FROM messages WHERE id IN (${replyIds.map(() => '?').join(',')})`).all(...replyIds);
    for (const r of replyRows) replies.set(r.id, { id: r.id, authorId: r.author_id, content: r.content, hasAttachment: !!r.attachment });
  }
  return rows.map((row) => ({
    id: row.id,
    channel: row.channel,
    authorId: row.author_id,
    content: row.content,
    attachment: row.attachment ? JSON.parse(row.attachment) : null,
    replyTo: row.reply_to ? replies.get(row.reply_to) || { id: row.reply_to, deleted: true } : null,
    pinned: !!row.pinned,
    editedAt: row.edited_at,
    createdAt: row.created_at,
    reactions: reactions.get(row.id) || [],
  }));
}

function getMessage(id) {
  const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
  return row ? formatMessages([row])[0] : null;
}

function dmKey(a, b) {
  return `d:${Math.min(a, b)}:${Math.max(a, b)}`;
}

function canAccessChannel(userId, channel) {
  if (channel.startsWith('c:')) {
    const id = Number(channel.slice(2));
    const row = db.prepare('SELECT kind FROM channels WHERE id = ?').get(id);
    return !!row && row.kind === 'text';
  }
  if (channel.startsWith('d:')) {
    const [, a, b] = channel.split(':').map(Number);
    if (a === b && a === userId) return true;
    return (a === userId || b === userId) && !!getUser(a) && !!getUser(b) && a < b;
  }
  return false;
}

function channelMembers(channel) {
  if (channel.startsWith('d:')) {
    const [, a, b] = channel.split(':').map(Number);
    return [a, b];
  }
  return null;
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function sessionUser(req) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (!token) return null;
  const row = db.prepare('SELECT user_id FROM sessions WHERE token = ?').get(token);
  return row ? row.user_id : null;
}

function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, userId, Date.now());
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000`);
}

function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(data);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const body = await readBody(req, 1024 * 1024);
  try {
    return JSON.parse(body.toString('utf8') || '{}');
  } catch {
    throw Object.assign(new Error('bad json'), { status: 400 });
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
};

const IMAGE_EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/avif': '.avif' };

function serveFile(req, res, filePath, cache) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': cache,
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
}

function safeJoin(base, rel) {
  const target = path.normalize(path.join(base, rel));
  return target.startsWith(base + path.sep) ? target : null;
}

const clients = new Map();
const voiceRooms = new Map();

function onlineIds() {
  return [...clients.keys()].filter((id) => clients.get(id).size > 0);
}

function sendTo(userId, payload) {
  const set = clients.get(userId);
  if (!set) return;
  const data = JSON.stringify(payload);
  for (const ws of set) if (ws.readyState === 1) ws.send(data);
}

function broadcast(payload, except) {
  const data = JSON.stringify(payload);
  for (const set of clients.values()) for (const ws of set) if (ws !== except && ws.readyState === 1) ws.send(data);
}

function deliver(channel, payload) {
  const members = channelMembers(channel);
  if (members) for (const id of new Set(members)) sendTo(id, payload);
  else broadcast(payload);
}

function voiceSnapshot() {
  const out = {};
  for (const [room, members] of voiceRooms) {
    out[room] = [...members.entries()].map(([userId, st]) => ({ userId, muted: st.muted, deafened: st.deafened, joinedAt: st.joinedAt }));
  }
  return out;
}

function broadcastVoiceRoom(room) {
  const members = voiceRooms.get(room);
  const list = members ? [...members.entries()].map(([userId, st]) => ({ userId, muted: st.muted, deafened: st.deafened, joinedAt: st.joinedAt })) : [];
  const dmMembers = room.startsWith('d:') ? channelMembers(room) : null;
  const payload = { type: 'voice_room', room, members: list };
  if (dmMembers) for (const id of new Set(dmMembers)) sendTo(id, payload);
  else broadcast(payload);
}

function leaveVoice(ws) {
  const room = ws.voiceRoom;
  if (!room) return;
  ws.voiceRoom = null;
  const members = voiceRooms.get(room);
  if (members && members.get(ws.userId)?.ws === ws) {
    members.delete(ws.userId);
    for (const st of members.values()) if (st.ws.readyState === 1) st.ws.send(JSON.stringify({ type: "voice_peer_left", room, userId: ws.userId }));
    if (!members.size) voiceRooms.delete(room);
    broadcastVoiceRoom(room);
  }
}

function canUseVoiceRoom(userId, room) {
  if (room.startsWith('v:')) {
    const row = db.prepare('SELECT kind FROM channels WHERE id = ?').get(Number(room.slice(2)));
    return !!row && row.kind === 'voice';
  }
  if (room.startsWith('d:')) {
    const [, a, b] = room.split(':').map(Number);
    return a < b && (a === userId || b === userId);
  }
  return false;
}

function joinVoice(ws, room) {
  if (!canUseVoiceRoom(ws.userId, room)) return;
  leaveVoice(ws);
  for (const [otherRoom, members] of voiceRooms) {
    const existing = members.get(ws.userId);
    if (existing) {
      if (existing.ws.readyState === 1) existing.ws.send(JSON.stringify({ type: 'voice_kicked', room: otherRoom }));
      existing.ws.voiceRoom = null;
      members.delete(ws.userId);
      for (const st of members.values()) if (st.ws.readyState === 1) st.ws.send(JSON.stringify({ type: 'voice_peer_left', room: otherRoom, userId: ws.userId }));
      if (!members.size) voiceRooms.delete(otherRoom);
      broadcastVoiceRoom(otherRoom);
    }
  }
  if (!voiceRooms.has(room)) voiceRooms.set(room, new Map());
  const members = voiceRooms.get(room);
  const peers = [...members.keys()];
  members.set(ws.userId, { ws, muted: false, deafened: false, joinedAt: Date.now() });
  ws.voiceRoom = room;
  ws.send(JSON.stringify({ type: 'voice_joined', room, peers }));
  broadcastVoiceRoom(room);
}

function handleSocketMessage(ws, raw) {
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch {
    return;
  }
  const userId = ws.userId;
  switch (msg.type) {
    case 'typing':
      if (typeof msg.channel === 'string' && canAccessChannel(userId, msg.channel)) deliver(msg.channel, { type: 'typing', channel: msg.channel, userId });
      break;
    case 'voice_join':
      if (typeof msg.room === 'string') joinVoice(ws, msg.room);
      break;
    case 'voice_leave':
      leaveVoice(ws);
      break;
    case 'voice_state': {
      const members = ws.voiceRoom && voiceRooms.get(ws.voiceRoom);
      const st = members && members.get(userId);
      if (st) {
        st.muted = !!msg.muted;
        st.deafened = !!msg.deafened;
        broadcastVoiceRoom(ws.voiceRoom);
      }
      break;
    }
    case 'rtc': {
      const members = ws.voiceRoom && voiceRooms.get(ws.voiceRoom);
      const target = members && members.get(Number(msg.to));
      if (target && target.ws.readyState === 1) target.ws.send(JSON.stringify({ type: 'rtc', from: userId, room: ws.voiceRoom, data: msg.data }));
      break;
    }
    case 'ring': {
      const to = Number(msg.to);
      if (to !== userId && getUser(to)) sendTo(to, { type: 'ring', from: userId, room: dmKey(userId, to) });
      break;
    }
    case 'ring_cancel':
    case 'ring_decline': {
      const to = Number(msg.to);
      if (getUser(to)) sendTo(to, { type: msg.type, from: userId });
      for (const other of clients.get(userId) || []) if (other !== ws && other.readyState === 1) other.send(JSON.stringify({ type: 'ring_handled', from: to }));
      break;
    }
    case 'ping':
      ws.send(JSON.stringify({ type: 'pong' }));
      break;
  }
}

function relayAudio(ws, raw) {
  const room = ws.voiceRoom;
  const members = room && voiceRooms.get(room);
  if (!members || members.get(ws.userId)?.ws !== ws || raw.length > 4096 || raw.length % 2) return;
  const frame = Buffer.allocUnsafe(raw.length + 4);
  frame.writeUInt32BE(ws.userId, 0);
  raw.copy(frame, 4);
  for (const [userId, st] of members) {
    if (userId !== ws.userId && st.ws.readyState === 1 && st.ws.bufferedAmount < 512 * 1024) st.ws.send(frame, { binary: true });
  }
}

const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

wss.on('connection', (ws, userId) => {
  ws.userId = userId;
  ws.voiceRoom = null;
  ws.isAlive = true;
  const wasOnline = clients.get(userId)?.size > 0;
  if (!clients.has(userId)) clients.set(userId, new Set());
  clients.get(userId).add(ws);
  ws.send(JSON.stringify({
    type: 'hello',
    me: getUser(userId),
    users: allUsers(),
    channels: allChannels(),
    online: onlineIds(),
    voice: voiceSnapshot(),
  }));
  if (!wasOnline) broadcast({ type: 'presence', userId, online: true }, ws);
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (raw, isBinary) => {
    if (isBinary) relayAudio(ws, raw);
    else handleSocketMessage(ws, raw.toString());
  });
  ws.on('close', () => {
    leaveVoice(ws);
    const set = clients.get(userId);
    set.delete(ws);
    if (!set.size) {
      db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(Date.now(), userId);
      broadcast({ type: 'presence', userId, online: false, lastSeen: Date.now() });
    }
  });
});

setInterval(() => {
  for (const set of clients.values()) {
    for (const ws of set) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }
}, 25000);

const USERNAME_RE = /^[a-z0-9_.]{2,32}$/i;

const routes = [];
function route(method, pattern, handler, { auth = true } = {}) {
  routes.push({ method, pattern, handler, auth });
}

route('POST', /^\/api\/register$/, async (req, res) => {
  const { username, password, displayName } = await readJson(req);
  if (typeof username !== 'string' || !USERNAME_RE.test(username)) return sendJson(res, 400, { error: 'El nombre de usuario debe tener de 2 a 32 caracteres: letras, números, punto o guion bajo.', field: 'username' });
  if (typeof password !== 'string' || password.length < 6) return sendJson(res, 400, { error: 'La contraseña debe tener al menos 6 caracteres.', field: 'password' });
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return sendJson(res, 409, { error: 'Ese nombre de usuario ya está en uso.', field: 'username' });
  const name = (typeof displayName === 'string' && displayName.trim().slice(0, 32)) || username;
  const color = AVATAR_COLORS[crypto.randomInt(AVATAR_COLORS.length)];
  const result = db.prepare('INSERT INTO users (username, display_name, password_hash, avatar_color, created_at) VALUES (?, ?, ?, ?, ?)').run(username, name, hashPassword(password), color, Date.now());
  const user = getUser(Number(result.lastInsertRowid));
  createSession(res, user.id);
  broadcast({ type: 'user_new', user });
  sendJson(res, 200, { user });
}, { auth: false });

route('POST', /^\/api\/login$/, async (req, res) => {
  const { username, password } = await readJson(req);
  const row = typeof username === 'string' && db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim());
  if (!row || typeof password !== 'string' || !verifyPassword(password, row.password_hash)) return sendJson(res, 401, { error: 'Usuario o contraseña incorrectos.' });
  createSession(res, row.id);
  sendJson(res, 200, { user: publicUser(row) });
}, { auth: false });

route('POST', /^\/api\/logout$/, async (req, res) => {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
  sendJson(res, 200, { ok: true });
}, { auth: false });

route('GET', /^\/api\/me$/, async (req, res, userId) => {
  sendJson(res, 200, { user: getUser(userId) });
});

route('PATCH', /^\/api\/me$/, async (req, res, userId) => {
  const body = await readJson(req);
  const fields = [];
  const values = [];
  if (typeof body.displayName === 'string') {
    const name = body.displayName.trim().slice(0, 32);
    if (!name) return sendJson(res, 400, { error: 'El nombre visible no puede estar vacío.' });
    fields.push('display_name = ?'); values.push(name);
  }
  if (typeof body.about === 'string') { fields.push('about = ?'); values.push(body.about.slice(0, 190)); }
  if (typeof body.customStatus === 'string') { fields.push('custom_status = ?'); values.push(body.customStatus.slice(0, 128)); }
  if (['online', 'idle', 'dnd', 'invisible'].includes(body.status)) { fields.push('status = ?'); values.push(body.status); }
  if (typeof body.bannerColor === 'string' && /^#[0-9a-f]{6}$/i.test(body.bannerColor)) { fields.push('banner_color = ?'); values.push(body.bannerColor); }
  if (body.avatar === null) { fields.push('avatar_path = NULL'); }
  if (typeof body.avatar === 'string' && /^[a-f0-9]{32}\.(png|jpg|gif|webp|avif)$/.test(body.avatar) && fs.existsSync(path.join(UPLOAD_DIR, body.avatar))) { fields.push('avatar_path = ?'); values.push(body.avatar); }
  if (typeof body.newPassword === 'string') {
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId);
    if (typeof body.currentPassword !== 'string' || !verifyPassword(body.currentPassword, row.password_hash)) return sendJson(res, 400, { error: 'La contraseña actual no es correcta.' });
    if (body.newPassword.length < 6) return sendJson(res, 400, { error: 'La nueva contraseña debe tener al menos 6 caracteres.' });
    fields.push('password_hash = ?'); values.push(hashPassword(body.newPassword));
  }
  if (fields.length) db.prepare(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`).run(...values, userId);
  const user = getUser(userId);
  broadcast({ type: 'user_update', user });
  sendJson(res, 200, { user });
});

route('POST', /^\/api\/upload$/, async (req, res) => {
  const type = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  const ext = IMAGE_EXT[type];
  if (!ext) return sendJson(res, 415, { error: 'Solo se pueden subir imágenes (PNG, JPG, GIF, WEBP, AVIF).' });
  const body = await readBody(req, MAX_UPLOAD);
  if (!body.length) return sendJson(res, 400, { error: 'Archivo vacío.' });
  const name = crypto.randomBytes(16).toString('hex') + ext;
  await fs.promises.writeFile(path.join(UPLOAD_DIR, name), body);
  sendJson(res, 200, { file: name, size: body.length, type });
});

route('GET', /^\/api\/messages$/, async (req, res, userId, url) => {
  const channel = url.searchParams.get('channel') || '';
  if (!canAccessChannel(userId, channel)) return sendJson(res, 403, { error: 'Sin acceso' });
  const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
  const rows = db.prepare('SELECT * FROM messages WHERE channel = ? AND id < ? ORDER BY id DESC LIMIT 50').all(channel, before).reverse();
  sendJson(res, 200, { messages: formatMessages(rows), hasMore: rows.length === 50 });
});

route('GET', /^\/api\/search$/, async (req, res, userId, url) => {
  const channel = url.searchParams.get('channel') || '';
  const q = (url.searchParams.get('q') || '').trim();
  if (!canAccessChannel(userId, channel) || !q) return sendJson(res, 200, { messages: [] });
  const rows = db.prepare("SELECT * FROM messages WHERE channel = ? AND content LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 25").all(channel, `%${q.replace(/[\\%_]/g, (m) => '\\' + m)}%`);
  sendJson(res, 200, { messages: formatMessages(rows) });
});

route('GET', /^\/api\/pins$/, async (req, res, userId, url) => {
  const channel = url.searchParams.get('channel') || '';
  if (!canAccessChannel(userId, channel)) return sendJson(res, 403, { error: 'Sin acceso' });
  const rows = db.prepare('SELECT * FROM messages WHERE channel = ? AND pinned = 1 ORDER BY id DESC').all(channel);
  sendJson(res, 200, { messages: formatMessages(rows) });
});

route('GET', /^\/api\/dms$/, async (req, res, userId) => {
  const rows = db.prepare(`SELECT channel, MAX(id) AS last_id, MAX(created_at) AS last_at FROM messages WHERE channel LIKE 'd:%' AND (channel LIKE ? OR channel LIKE ?) GROUP BY channel ORDER BY last_id DESC`).all(`d:${userId}:%`, `d:%:${userId}`);
  sendJson(res, 200, {
    dms: rows
      .map((r) => ({ channel: r.channel, lastId: r.last_id, lastAt: r.last_at }))
      .filter((r) => { const [, a, b] = r.channel.split(':').map(Number); return a === userId || b === userId; }),
    lastIds: Object.fromEntries(db.prepare("SELECT channel, MAX(id) AS last_id FROM messages WHERE channel LIKE 'c:%' GROUP BY channel").all().map((r) => [r.channel, r.last_id])),
  });
});

route('POST', /^\/api\/messages$/, async (req, res, userId) => {
  const body = await readJson(req);
  const channel = body.channel;
  if (typeof channel !== 'string' || !canAccessChannel(userId, channel)) return sendJson(res, 403, { error: 'Sin acceso' });
  const content = typeof body.content === 'string' ? body.content.slice(0, 4000) : '';
  let attachment = null;
  if (body.attachment && typeof body.attachment.file === 'string' && /^[a-f0-9]{32}\.(png|jpg|gif|webp|avif)$/.test(body.attachment.file) && fs.existsSync(path.join(UPLOAD_DIR, body.attachment.file))) {
    attachment = JSON.stringify({
      url: `/uploads/${body.attachment.file}`,
      name: String(body.attachment.name || 'imagen').slice(0, 200),
      size: Number(body.attachment.size) || 0,
      width: Number(body.attachment.width) || null,
      height: Number(body.attachment.height) || null,
    });
  }
  if (!content.trim() && !attachment) return sendJson(res, 400, { error: 'Mensaje vacío' });
  let replyTo = Number(body.replyTo) || null;
  if (replyTo && !db.prepare('SELECT 1 FROM messages WHERE id = ? AND channel = ?').get(replyTo, channel)) replyTo = null;
  const result = db.prepare('INSERT INTO messages (channel, author_id, content, attachment, reply_to, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(channel, userId, content, attachment, replyTo, Date.now());
  const message = getMessage(Number(result.lastInsertRowid));
  deliver(channel, { type: 'message', message, nonce: body.nonce || null });
  sendJson(res, 200, { message });
});

route('PATCH', /^\/api\/messages\/(\d+)$/, async (req, res, userId, url, match) => {
  const id = Number(match[1]);
  const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
  if (!row || !canAccessChannel(userId, row.channel)) return sendJson(res, 404, { error: 'No existe' });
  const body = await readJson(req);
  if (typeof body.pinned === 'boolean') {
    db.prepare('UPDATE messages SET pinned = ? WHERE id = ?').run(body.pinned ? 1 : 0, id);
  }
  if (typeof body.content === 'string') {
    if (row.author_id !== userId) return sendJson(res, 403, { error: 'Solo puedes editar tus mensajes' });
    const content = body.content.slice(0, 4000);
    if (!content.trim() && !row.attachment) return sendJson(res, 400, { error: 'Mensaje vacío' });
    db.prepare('UPDATE messages SET content = ?, edited_at = ? WHERE id = ?').run(content, Date.now(), id);
  }
  const message = getMessage(id);
  deliver(row.channel, { type: 'message_update', message });
  sendJson(res, 200, { message });
});

route('DELETE', /^\/api\/messages\/(\d+)$/, async (req, res, userId, url, match) => {
  const id = Number(match[1]);
  const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
  if (!row || row.author_id !== userId) return sendJson(res, 404, { error: 'No existe' });
  db.prepare('DELETE FROM messages WHERE id = ?').run(id);
  deliver(row.channel, { type: 'message_delete', channel: row.channel, id });
  sendJson(res, 200, { ok: true });
});

route('POST', /^\/api\/messages\/(\d+)\/reactions$/, async (req, res, userId, url, match) => {
  const id = Number(match[1]);
  const row = db.prepare('SELECT channel FROM messages WHERE id = ?').get(id);
  if (!row || !canAccessChannel(userId, row.channel)) return sendJson(res, 404, { error: 'No existe' });
  const { emoji } = await readJson(req);
  if (typeof emoji !== 'string' || !emoji || emoji.length > 16) return sendJson(res, 400, { error: 'Emoji inválido' });
  const existing = db.prepare('SELECT 1 FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').get(id, userId, emoji);
  if (existing) db.prepare('DELETE FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').run(id, userId, emoji);
  else db.prepare('INSERT INTO reactions (message_id, user_id, emoji) VALUES (?, ?, ?)').run(id, userId, emoji);
  const message = getMessage(id);
  deliver(row.channel, { type: 'message_update', message });
  sendJson(res, 200, { message });
});

async function handleRequest(req, res) {
  const url = new URL(req.url, 'https://localhost');
  const pathname = decodeURIComponent(url.pathname);
  try {
    if (pathname.startsWith('/api/')) {
      for (const r of routes) {
        const match = r.method === req.method && pathname.match(r.pattern);
        if (!match) continue;
        let userId = null;
        if (r.auth) {
          userId = sessionUser(req);
          if (!userId) return sendJson(res, 401, { error: 'No autenticado' });
        }
        return await r.handler(req, res, userId, url, match);
      }
      return sendJson(res, 404, { error: 'Ruta no encontrada' });
    }
    if (pathname.startsWith('/uploads/')) {
      if (!sessionUser(req)) {
        res.writeHead(401);
        return res.end();
      }
      const file = safeJoin(UPLOAD_DIR, pathname.slice('/uploads/'.length));
      if (!file) {
        res.writeHead(404);
        return res.end();
      }
      return serveFile(req, res, file, 'private, max-age=31536000, immutable');
    }
    const file = pathname === '/' ? path.join(PUBLIC_DIR, 'index.html') : safeJoin(PUBLIC_DIR, pathname.slice(1));
    if (!file || !fs.existsSync(file)) return serveFile(req, res, path.join(PUBLIC_DIR, 'index.html'), 'no-cache');
    return serveFile(req, res, file, pathname.startsWith('/fonts/') ? 'public, max-age=31536000, immutable' : 'no-cache');
  } catch (err) {
    if (!res.headersSent) sendJson(res, err.status || 500, { error: err.status ? err.message : 'Error interno' });
    if (!err.status) console.error(err);
  }
}

const tlsDir = path.join(DATA_DIR, 'tls');
const hasTls = fs.existsSync(path.join(tlsDir, 'cert.pem'));

const appServer = hasTls
  ? https.createServer({ key: fs.readFileSync(path.join(tlsDir, 'key.pem')), cert: fs.readFileSync(path.join(tlsDir, 'cert.pem')) }, handleRequest)
  : http.createServer(handleRequest);

appServer.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'https://localhost');
  const userId = url.pathname === '/ws' && sessionUser(req);
  if (!userId) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, userId));
});

if (hasTls) {
  const redirectServer = http.createServer((req, res) => {
    const host = req.headers.host || `localhost:${PORT}`;
    res.writeHead(301, { Location: `https://${host}${req.url}` });
    res.end();
  });
  net.createServer((socket) => {
    socket.once('data', (chunk) => {
      socket.pause();
      socket.unshift(chunk);
      (chunk[0] === 22 ? appServer : redirectServer).emit('connection', socket);
      process.nextTick(() => socket.resume());
    });
    socket.on('error', () => socket.destroy());
  }).listen(PORT, () => console.log(`Charla en https://0.0.0.0:${PORT}`));
} else {
  appServer.listen(PORT, () => console.log(`Charla en http://0.0.0.0:${PORT}`));
}
