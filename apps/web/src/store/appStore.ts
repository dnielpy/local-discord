import type { ReactNode } from 'react';
import { create } from 'zustand';
import { load } from '../lib/storage';
import type { AdminOverview, Channel, Group, Message, Settings, User, View, VoiceRooms } from '../types';

export const DEFAULT_SETTINGS: Settings = {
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

export type Phase = 'loading' | 'auth' | 'banned' | 'app';

export interface MessageBox {
  list: Message[];
  hasMore: boolean;
  loading: boolean;
  loaded: boolean;
}

export interface PendingUpload {
  id: number;
  key: string;
  file: File;
  preview: string;
  progress: number;
  done: boolean;
  result: { file: string } | null;
  width: number | null;
  height: number | null;
  promise: Promise<void>;
}

export type Panel = { kind: 'pins'; messages: Message[] | null } | { kind: 'search'; q: string; messages: Message[] | null } | null;

export type Placement = 'right' | 'left' | 'top' | 'top-end' | 'bottom' | 'point';

export interface AnchorRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export type Layer =
  | { kind: 'modal'; content: ReactNode; width?: number; cls?: string }
  | { kind: 'popout'; content: ReactNode; anchor: AnchorRect; placement: Placement; cls?: string }
  | { kind: 'lightbox'; src: string; name: string }
  | null;

export interface Toast {
  id: number;
  text: string;
  kind: '' | 'ok' | 'error';
}

export interface Ring {
  from: number;
  room: string;
  video: boolean;
  group: number | null;
}

export interface AppState {
  phase: Phase;
  authMode: 'login' | 'register';
  connected: boolean;
  me: User | null;
  users: Record<number, User>;
  channels: Channel[];
  groups: Record<number, Group>;
  online: Set<number>;
  restartAt: number | null;
  showRules: boolean;
  canReadAllChats: boolean;
  voiceRooms: VoiceRooms;
  callStartedAt: Record<string, number>;
  view: View;
  openKey: string | null;
  boxes: Record<string, MessageBox>;
  typing: Record<string, number[]>;
  dmOrder: string[];
  lastIds: Record<string, number>;
  lastRead: Record<string, number> | null;
  reads: Record<string, Record<number, number>>;
  mentions: Record<string, number>;
  dmUnread: Record<string, number>;
  drafts: Record<string, string>;
  newDividerId: number | null;
  replyTo: number | null;
  editing: number | null;
  uploads: PendingUpload[];
  collapsed: Record<string, boolean>;
  showMembers: boolean;
  membersDrawer: boolean;
  navOpen: boolean;
  focusTile: number | null;
  homeTab: 'online' | 'all';
  homeQuery: string;
  panel: Panel;
  layer: Layer;
  menuOpenFor: number | string | null;
  toasts: Toast[];
  settingsTab: string | null;
  settings: Settings;
  admin: AdminOverview | null;
  adminQuery: string;
  adminFilter: 'all' | 'online' | 'banned';
  ring: Ring | null;
  outgoingTo: number | null;
  speaking: Set<number | 'me'>;
}

export const useApp = create<AppState>(() => ({
  phase: 'loading',
  authMode: 'login',
  connected: false,
  me: null,
  users: {},
  channels: [],
  groups: {},
  online: new Set(),
  restartAt: null,
  showRules: false,
  canReadAllChats: false,
  voiceRooms: {},
  callStartedAt: {},
  view: { kind: 'home' },
  openKey: null,
  boxes: {},
  typing: {},
  dmOrder: [],
  lastIds: {},
  lastRead: load<Record<string, number> | null>('lastRead', null),
  reads: {},
  mentions: load('mentions', {}),
  dmUnread: load('dmUnread', {}),
  drafts: {},
  newDividerId: null,
  replyTo: null,
  editing: null,
  uploads: [],
  collapsed: load('collapsed', {}),
  showMembers: load('showMembers', true),
  membersDrawer: false,
  navOpen: false,
  focusTile: null,
  homeTab: 'online',
  homeQuery: '',
  panel: null,
  layer: null,
  menuOpenFor: null,
  toasts: [],
  settingsTab: null,
  settings: { ...DEFAULT_SETTINGS, ...load<Partial<Settings>>('settings', {}) },
  admin: null,
  adminQuery: '',
  adminFilter: 'all',
  ring: null,
  outgoingTo: null,
  speaking: new Set(),
}));

export const getState = useApp.getState;
export const setState = useApp.setState;
