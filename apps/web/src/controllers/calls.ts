import { dmKey, groupKey, viewForKey, voiceKey } from '../lib/conversations';
import { socket } from '../services/socket';
import { sounds } from '../services/voice/sounds';
import { voice } from '../services/voice/VoiceEngine';
import { getState, setState } from '../store/appStore';
import { channelById, groupName, userById } from '../store/selectors';
import { navigate, toast } from './ui';

const RING_TIMEOUT = 30000;
let ringTimer: ReturnType<typeof setTimeout> | null = null;
let outgoingTimer: ReturnType<typeof setTimeout> | null = null;

export function voiceMembers(): number[] {
  const { voiceRooms, me } = getState();
  return (voice.room ? voiceRooms[voice.room] ?? [] : []).map((m) => m.userId).filter((id) => id !== me?.id);
}

export function onRing(event: { from: number; room: string; video?: boolean; group?: number }) {
  const me = getState().me;
  if (!me || voice.room === event.room || me.status === 'dnd') return;
  if (ringTimer) clearTimeout(ringTimer);
  ringTimer = setTimeout(dismissRing, RING_TIMEOUT);
  setState({ ring: { from: event.from, room: event.room, video: !!event.video, group: event.group ?? null } });
  sounds.startRing();
  const { settings, groups } = getState();
  if (settings.desktop && 'Notification' in window && Notification.permission === 'granted' && document.hidden) {
    const what = event.video ? 'una videollamada' : 'una llamada';
    const caller = userById(event.from);
    const title = event.group
      ? `${caller.displayName} empezó ${what} en ${groupName(groups[event.group])}`
      : `${caller.displayName} te está llamando`;
    new Notification(title, { icon: caller.avatar || '/logo.svg', tag: 'ring' });
  }
}

export function dismissRing() {
  if (!getState().ring) return;
  if (ringTimer) clearTimeout(ringTimer);
  ringTimer = null;
  setState({ ring: null });
  sounds.stopRing();
}

function dismissRingFor(room: string) {
  if (getState().ring?.room === room) dismissRing();
}

export async function acceptRing(audioOnly: boolean) {
  const ring = getState().ring;
  if (!ring) return;
  dismissRing();
  socket.send({ type: 'ring_cancel', to: ring.from });
  navigate(viewForKey(ring.room, getState().me!.id));
  if (await voice.join(ring.room, { video: ring.video && !audioOnly })) sounds.play('join');
}

export function declineRing() {
  const ring = getState().ring;
  if (!ring) return;
  socket.send({ type: 'ring_decline', to: ring.from });
  dismissRing();
}

export function clearOutgoing() {
  if (outgoingTimer) clearTimeout(outgoingTimer);
  outgoingTimer = null;
  setState({ outgoingTo: null });
}

export async function startGroupCall(groupId: number, video = false) {
  const room = groupKey(groupId);
  const view = getState().view;
  if (view.kind !== 'group' || view.id !== groupId) navigate({ kind: 'group', id: groupId });
  const wasEmpty = !(getState().voiceRooms[room] ?? []).length;
  dismissRingFor(room);
  if (!(await voice.join(room, { video }))) return;
  sounds.play('join');
  if (wasEmpty) socket.send({ type: 'ring', group: groupId, video });
}

export async function startCall(userId: number, video = false) {
  const me = getState().me!;
  const room = dmKey(me.id, userId);
  dismissRingFor(room);
  const view = getState().view;
  if (view.kind !== 'dm' || view.userId !== userId) navigate({ kind: 'dm', userId });
  if (!(await voice.join(room, { video }))) return;
  sounds.play('join');
  const already = (getState().voiceRooms[room] ?? []).some((m) => m.userId === userId);
  if (already || userId === me.id) return;
  socket.send({ type: 'ring', to: userId, video });
  clearOutgoing();
  setState({ outgoingTo: userId });
  outgoingTimer = setTimeout(() => {
    if (getState().outgoingTo !== userId) return;
    socket.send({ type: 'ring_cancel', to: userId });
    clearOutgoing();
    toast(`${userById(userId).displayName} no respondió.`);
  }, RING_TIMEOUT);
}

export function onRingDeclined(from: number) {
  if (getState().outgoingTo !== from) return;
  clearOutgoing();
  toast(`${userById(from).displayName} rechazó la llamada.`);
  const members = voice.room ? getState().voiceRooms[voice.room] ?? [] : [];
  if (voice.room?.startsWith('d:') && members.length <= 1) hangUp();
}

export function hangUp() {
  if (!voice.active) return;
  const outgoing = getState().outgoingTo;
  if (outgoing) {
    socket.send({ type: 'ring_cancel', to: outgoing });
    clearOutgoing();
  }
  voice.leave();
  sounds.play('leave');
}

export async function joinVoiceChannel(id: number, video = false) {
  if (await voice.join(voiceKey(id), { video })) sounds.play('join');
}

export function openVoiceChannel(id: number) {
  if (voice.room !== voiceKey(id)) void joinVoiceChannel(id, channelById(id)?.kind === 'video');
  navigate({ kind: 'voice', id });
}

export function toggleMute() {
  voice.toggleMute();
  sounds.play(voice.muted ? 'mute' : 'unmute');
}

export function toggleDeafen() {
  voice.toggleDeafen();
  sounds.play(voice.deafened ? 'mute' : 'unmute');
}

export function toggleFocusTile(userId: number) {
  setState((s) => ({ focusTile: s.focusTile === userId ? null : userId }));
}

export function toggleCallFullscreen() {
  const stage = document.getElementById('call-stage') ?? document.getElementById('voice-view');
  if (!stage) return;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else if (stage.requestFullscreen) stage.requestFullscreen().catch(() => stage.classList.toggle('full'));
  else stage.classList.toggle('full');
}
