import { isCallChannel } from '../lib/channelKinds';
import { groupKey } from '../lib/conversations';
import { sounds } from '../services/voice/sounds';
import { voice, type Signal } from '../services/voice/VoiceEngine';
import { getState, setState } from '../store/appStore';
import { currentRoom, groupName } from '../store/selectors';
import type { Channel, Group, Message, User, VoiceMember, VoiceRooms } from '../types';
import { clearOutgoing, dismissRing, onRing, onRingDeclined } from './calls';
import { loadInbox, onMessage, onMessageDelete, onMessageUpdate, onReadReceipt, onTyping } from './chat';
import { loadAdmin } from './directory';
import { reopenCurrent, syncViewFromHash } from './navigation';
import { enterApp, showBanned } from './session';
import { navigate, toast } from './ui';

type Event = Record<string, unknown> & { type: string };

function startedAt(members: VoiceMember[]) {
  return Math.min(...members.map((m) => m.joinedAt));
}

async function onHello(event: Event) {
  const first = getState().phase !== 'app';
  const voiceRooms = event.voice as VoiceRooms;
  voice.setIceServers((event.iceServers as RTCIceServer[] | undefined) ?? []);
  const callStartedAt: Record<string, number> = {};
  for (const [room, members] of Object.entries(voiceRooms)) if (members.length) callStartedAt[room] = startedAt(members);
  setState({
    restartAt: (event.restartAt as number | null | undefined) ?? null,
    showRules: event.rulesAccepted === false,
    canReadAllChats: event.canReadAllChats === true,
    me: event.me as User,
    users: Object.fromEntries((event.users as User[]).map((u) => [u.id, u])),
    channels: event.channels as Channel[],
    groups: Object.fromEntries(((event.groups as Group[]) || []).map((g) => [g.id, g])),
    online: new Set(event.online as number[]),
    voiceRooms,
    callStartedAt,
  });
  await loadInbox();
  if (first) {
    enterApp();
    syncViewFromHash();
  } else {
    setState({ boxes: {} });
    reopenCurrent();
  }
}

function onChannels(channels: Channel[]) {
  setState({ channels });
  const { view } = getState();
  const kindOf = (id: number) => channels.find((c) => c.id === id)?.kind;
  if ((view.kind === 'channel' && kindOf(view.id) !== 'text') || (view.kind === 'voice' && !isCallChannel(kindOf(view.id)))) {
    const first = channels.find((c) => c.kind === 'text');
    navigate(first ? { kind: 'channel', id: first.id } : { kind: 'home' });
  }
}

export function onGroup(id: number, group: Group | null) {
  const key = groupKey(id);
  const state = getState();
  if (group) {
    const isNew = !state.groups[id];
    setState({
      groups: { ...state.groups, [id]: group },
      dmOrder: state.dmOrder.includes(key) ? state.dmOrder : [key, ...state.dmOrder],
    });
    if (isNew && group.ownerId !== state.me?.id) toast(`Te añadieron al grupo ${groupName(group)}.`);
    return;
  }
  const groups = { ...state.groups };
  delete groups[id];
  const boxes = { ...state.boxes };
  delete boxes[key];
  setState({ groups, boxes, dmOrder: state.dmOrder.filter((k) => k !== key) });
  if (voice.room === key) voice.cleanup();
  if (state.view.kind === 'group' && state.view.id === id) navigate({ kind: 'home' });
}

function onVoiceRoom(room: string, members: VoiceMember[]) {
  const state = getState();
  const me = state.me!;
  const before = state.voiceRooms[room] ?? [];
  const voiceRooms = { ...state.voiceRooms };
  const callStartedAt = { ...state.callStartedAt };
  if (members.length) voiceRooms[room] = members;
  else delete voiceRooms[room];
  if (members.length && !before.length) callStartedAt[room] = startedAt(members);
  if (!members.length) delete callStartedAt[room];
  const focusGone = state.focusTile && !members.some((m) => m.userId === state.focusTile) && room === currentRoom();
  setState({ voiceRooms, callStartedAt, ...(focusGone ? { focusTile: null } : {}) });
  if (room === voice.room) {
    const beforeIds = new Set(before.map((m) => m.userId));
    const afterIds = new Set(members.map((m) => m.userId));
    if ([...afterIds].some((id) => !beforeIds.has(id) && id !== me.id)) sounds.play('join');
    if ([...beforeIds].some((id) => !afterIds.has(id) && id !== me.id)) sounds.play('leave');
    if (state.outgoingTo && afterIds.has(state.outgoingTo)) clearOutgoing();
  }
  const ring = state.ring;
  if (ring && ring.room === room && !members.some((m) => m.userId === ring.from)) dismissRing();
}

function upsertUser(user: User) {
  setState((s) => ({
    users: { ...s.users, [user.id]: user },
    ...(s.me?.id === user.id ? { me: user } : {}),
  }));
}

export function handleEvent(event: Event) {
  switch (event.type) {
    case 'hello':
      void onHello(event);
      break;
    case 'restart_notice':
      setState({ restartAt: Number(event.restartAt) });
      break;
    case 'presence': {
      const userId = event.userId as number;
      setState((s) => {
        const online = new Set(s.online);
        if (event.online) {
          online.add(userId);
          return { online };
        }
        online.delete(userId);
        const user = s.users[userId];
        return { online, users: user ? { ...s.users, [userId]: { ...user, lastSeen: event.lastSeen as number } } : s.users };
      });
      break;
    }
    case 'user_new':
    case 'user_update':
      upsertUser(event.user as User);
      break;
    case 'message':
      onMessage(event.message as Message, (event.nonce as string | null) ?? null);
      break;
    case 'message_update':
      onMessageUpdate(event.message as Message);
      break;
    case 'message_delete':
      onMessageDelete(event.channel as string, event.id as number);
      break;
    case 'channels':
      onChannels(event.channels as Channel[]);
      break;
    case 'group':
      onGroup(event.id as number, (event.group as Group | null) ?? null);
      break;
    case 'banned':
      showBanned();
      break;
    case 'read':
      onReadReceipt(String(event.channel), Number(event.userId), Number(event.messageId));
      break;
    case 'admin_alert':
      toast('Un usuario bloqueado te escribió. Míralo en Administración.');
      void loadAdmin(true);
      break;
    case 'typing':
      onTyping(event.channel as string, event.userId as number);
      break;
    case 'voice_room':
      onVoiceRoom(event.room as string, event.members as VoiceMember[]);
      break;
    case 'voice_joined':
      voice.onJoined(event as unknown as { room: string; peers: number[] });
      voice.syncState();
      break;
    case 'voice_peer_left':
      voice.onPeerLeft(event as unknown as { room: string; userId: number });
      break;
    case 'voice_kicked':
      voice.cleanup();
      toast(event.reason === 'deleted' ? 'El canal de voz se eliminó.' : 'Te uniste a la voz desde otra pestaña o dispositivo.');
      break;
    case 'rtc':
      void voice.onSignal(event as unknown as Signal);
      break;
    case 'ring':
      onRing(event as unknown as { from: number; room: string; video?: boolean; group?: number });
      break;
    case 'ring_cancel':
    case 'ring_handled':
      if (getState().ring?.from === event.from) dismissRing();
      break;
    case 'ring_decline':
      onRingDeclined(event.from as number);
      break;
  }
}

