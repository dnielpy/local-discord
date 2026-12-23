import { api, ApiError } from '../lib/api';
import { isMobile } from '../lib/media';
import { socket } from '../services/socket';
import { sounds } from '../services/voice/sounds';
import { voice } from '../services/voice/VoiceEngine';
import { getState, setState } from '../store/appStore';
import type { User } from '../types';
import { dismissRing, voiceMembers } from './calls';
import { handleEvent } from './realtime';
import { toast } from './ui';

let retry = 0;

export function wireServices() {
  api.configure({ onUnauthorized: () => showAuth(firstAuthMode()), onBanned: () => showBanned() });
  sounds.enabled = getState().settings.sounds;
  voice.connect(
    {
      send: (payload) => socket.send(payload),
      sendBinary: (data) => socket.sendBinary(data),
      bufferedAmount: () => socket.bufferedAmount(),
    },
    {
      members: voiceMembers,
      settings: () => getState().settings,
      onSpeaking: (speaking) => setState({ speaking: new Set(speaking) }),
      onError: (message) => toast(message, 'error'),
    },
  );
}

const HAS_ACCOUNT_KEY = 'ld-has-account';

function rememberAccount() {
  try {
    localStorage.setItem(HAS_ACCOUNT_KEY, '1');
  } catch {
    return;
  }
}

function knownDevice() {
  try {
    return localStorage.getItem(HAS_ACCOUNT_KEY) === '1';
  } catch {
    return true;
  }
}

export const firstAuthMode = (): 'login' | 'register' => (knownDevice() ? 'login' : 'register');

export function showAuth(mode: 'login' | 'register') {
  socket.disconnect();
  setState({ phase: 'auth', authMode: mode, me: null, settingsTab: null, layer: null });
}

export function showBanned() {
  socket.disconnect();
  if (voice.active) voice.cleanup();
  dismissRing();
  setState({ phase: 'banned', me: null, settingsTab: null, layer: null });
}

export async function start() {
  setState({ phase: 'loading' });
  try {
    const { user } = await api.get<{ user: User }>('/api/me', { allow401: true });
    setState({ me: user });
  } catch (err) {
    if (err instanceof ApiError && err.banned) return;
    if (err instanceof ApiError && err.status === 401) return showAuth(firstAuthMode());
    setTimeout(start, 2000);
    return;
  }
  connect();
}

export function enterApp() {
  setState({ phase: 'app', navOpen: isMobile() });
}

function connect() {
  socket.connect({
    onEvent: handleEvent,
    onBinary: (data) => voice.onBinary(data),
    onOpen: () => {
      retry = 0;
      setState({ connected: true });
    },
    onClose: (code) => {
      setState({ connected: false });
      if (code === 4003) return showBanned();
      if (voice.active) {
        voice.cleanup();
        toast('Se perdió la conexión con la llamada.', 'error');
      }
      if (!getState().me) return;
      const delay = Math.min(5000, 600 * 2 ** retry++);
      setTimeout(async () => {
        try {
          await api.get('/api/me');
          connect();
        } catch {
          return;
        }
      }, delay);
    },
  });
}

export async function submitAuth(mode: 'login' | 'register', body: Record<string, string>) {
  await api.post(mode === 'login' ? '/api/login' : '/api/register', body, { allow401: true });
  rememberAccount();
  await start();
}

export async function logout() {
  if (voice.active) voice.leave();
  await api.post('/api/logout').catch(() => {});
  setState({ boxes: {} });
  showAuth('login');
}
