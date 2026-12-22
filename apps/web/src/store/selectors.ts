import { keyForView, otherInDm, roomForView } from '../lib/conversations';
import type { Channel, DisplayStatus, Group, User } from '../types';
import { getState, useApp, type AppState } from './appStore';

export const GHOST: User = {
  id: 0,
  username: 'desconocido',
  displayName: 'Usuario eliminado',
  avatarColor: '#5865F2',
  avatar: null,
  bannerColor: '#5865F2',
  about: '',
  status: 'online',
  customStatus: '',
  createdAt: 0,
  lastSeen: null,
};

export const STATUS_LABEL: Record<string, string> = {
  online: 'En línea',
  idle: 'Ausente',
  dnd: 'No molestar',
  offline: 'Desconectado',
  invisible: 'Invisible',
};

export const userIn = (state: AppState, id: number): User => state.users[id] ?? { ...GHOST, id };
export const userById = (id: number) => userIn(getState(), id);

export function statusIn(state: AppState, id: number): DisplayStatus {
  if (!state.online.has(id)) return 'offline';
  const user = userIn(state, id);
  if (user.status === 'invisible') return 'offline';
  return (user.status as DisplayStatus) || 'online';
}

export const statusOf = (id: number) => statusIn(getState(), id);

export const findByUsername = (name: string) =>
  Object.values(getState().users).find((u) => u.username.toLowerCase() === name.toLowerCase());

export const channelById = (id: number): Channel | undefined => getState().channels.find((c) => c.id === id);

export function groupNameIn(state: AppState, group: Group | undefined | null): string {
  if (!group) return 'Grupo';
  if (group.name) return group.name;
  const others = group.members.filter((id) => id !== state.me?.id).map((id) => userIn(state, id).displayName);
  if (!others.length) return 'Grupo sin nadie más';
  if (others.length <= 3) return others.join(', ');
  return `${others.slice(0, 3).join(', ')} y ${others.length - 3} más`;
}

export const groupName = (group: Group | undefined | null) => groupNameIn(getState(), group);

export function canManageChannel(channel: Channel | undefined): boolean {
  const me = getState().me;
  return !!channel && (!!me?.isAdmin || channel.createdBy === me?.id);
}

export function roomLabelIn(state: AppState, room: string | null): string {
  if (!room) return '';
  if (room.startsWith('v:')) return state.channels.find((c) => c.id === Number(room.slice(2)))?.name || 'Voz';
  if (room.startsWith('g:')) return groupNameIn(state, state.groups[Number(room.slice(2))]);
  return userIn(state, otherInDm(room, state.me!.id)).displayName;
}

export const roomLabel = (room: string | null) => roomLabelIn(getState(), room);

export function voiceRoomOf(state: AppState, userId: number): string | null {
  for (const [room, members] of Object.entries(state.voiceRooms)) if (members.some((m) => m.userId === userId)) return room;
  return null;
}

export const currentKey = () => {
  const { view, me } = getState();
  return me ? keyForView(view, me.id) : null;
};

export const currentRoom = () => {
  const { view, me } = getState();
  return me ? roomForView(view, me.id) : null;
};

export const isUnreadIn = (state: AppState, key: string) => (state.lastIds[key] || 0) > (state.lastRead?.[key] || 0);

export const useMe = () => useApp((s) => s.me!);
export const useUser = (id: number) => useApp((s) => userIn(s, id));
export const useStatus = (id: number) => useApp((s) => statusIn(s, id));
export const useCurrentKey = () => useApp((s) => (s.me ? keyForView(s.view, s.me.id) : null));
export const useSpeaking = (id: number) =>
  useApp((s) => (id === s.me?.id ? s.speaking.has('me') : s.speaking.has(id)));
