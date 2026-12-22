import type { ChannelKind } from '../types';

export const CHANNEL_ICON: Record<ChannelKind, string> = { text: 'hash', voice: 'speaker', video: 'video' };

export const isCallChannel = (kind: ChannelKind | undefined) => kind === 'voice' || kind === 'video';
