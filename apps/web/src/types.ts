export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'invisible';
export type DisplayStatus = 'online' | 'idle' | 'dnd' | 'offline';

export interface User {
  id: number;
  username: string;
  displayName: string;
  avatarColor: string;
  avatar: string | null;
  bannerColor: string;
  about: string;
  status: PresenceStatus | string;
  customStatus: string;
  createdAt: number;
  lastSeen: number | null;
  isAdmin?: boolean;
}

export type ChannelKind = 'text' | 'voice' | 'video';
export type CallChannelKind = Exclude<ChannelKind, 'text'>;

export interface Channel {
  id: number;
  name: string;
  kind: ChannelKind;
  topic: string;
  position: number;
  createdBy: number | null;
}

export interface Group {
  id: number;
  name: string;
  ownerId: number;
  color: string;
  createdAt: number;
  members: number[];
}

export interface Attachment {
  url: string;
  name: string;
  size?: number;
  width: number | null;
  height: number | null;
}

export interface ReplyPreview {
  id: number;
  authorId?: number | null;
  content?: string | null;
  hasAttachment?: boolean | null;
  deleted?: boolean | null;
}

export interface Reaction {
  emoji: string;
  users: number[];
}

export interface Message {
  id: number | string;
  channel: string;
  authorId: number;
  content: string;
  attachment: Attachment | null;
  replyTo: ReplyPreview | null;
  pinned?: boolean;
  editedAt?: number | null;
  createdAt: number;
  reactions: Reaction[];
  nonce?: string;
  pending?: boolean;
  failed?: boolean;
}

export interface VoiceMember {
  userId: number;
  muted: boolean;
  deafened: boolean;
  video: boolean;
  joinedAt: number;
}

export type VoiceRooms = Record<string, VoiceMember[]>;

export type View =
  | { kind: 'home' }
  | { kind: 'admin' }
  | { kind: 'chats' }
  | { kind: 'channel'; id: number }
  | { kind: 'voice'; id: number }
  | { kind: 'group'; id: number; inServer?: boolean }
  | { kind: 'dm'; userId: number };

export interface AdminUser extends User {
  registerIp: string | null;
  lastIp: string | null;
  banned: boolean;
  locked: boolean;
  online: boolean;
  lastActive: number;
  messages: number;
  files: number;
  mediaBytes: number;
}

export interface AdminOverview {
  totals: {
    users: number;
    online: number;
    messages: number;
    files: number;
    mediaBytes: number;
    diskBytes: number;
    channels: number;
    groups: number;
  };
  users: AdminUser[];
  bans: { ip: string; userId: number | null; createdAt: number }[];
  alerts: AdminAlert[];
}

export interface AdminAlert {
  id: number;
  userId: number;
  username: string;
  displayName: string;
  ip: string | null;
  message: string;
  createdAt: number;
}

export type DeployState = 'unavailable' | 'idle' | 'queued' | 'running' | 'restarting' | 'success' | 'failed' | 'up_to_date';

export interface DeployStatus {
  available: boolean;
  state: DeployState;
  message: string;
  commit: string;
  commitSubject: string;
  previousCommit: string;
  startedAt: number | null;
  finishedAt: number | null;
  requestedBy: string;
  log: string[];
}

export interface Inbox {
  dms: { channel: string; lastId: number; lastAt: number }[];
  lastIds: Record<string, number>;
  groupActivity: Record<string, number>;
}

export interface Settings {
  sounds: boolean;
  desktop: boolean;
  inputDevice: string;
  outputDevice: string;
  outputVolume: number;
  sensitivity: number;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  videoDevice: string;
}
