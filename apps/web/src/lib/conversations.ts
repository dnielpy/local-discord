import type { View } from '../types';

export const dmKey = (a: number, b: number) => `d:${Math.min(a, b)}:${Math.max(a, b)}`;
export const channelKey = (id: number) => `c:${id}`;
export const voiceKey = (id: number) => `v:${id}`;
export const groupKey = (id: number) => `g:${id}`;

export const isPrivateKey = (key: string) => key.startsWith('d:') || key.startsWith('g:');
export const keyId = (key: string) => Number(key.split(':')[1]);

export function otherInDm(key: string, meId: number): number {
  const [, a, b] = key.split(':').map(Number);
  return a === meId ? b : a;
}

export function viewForKey(key: string, meId: number): View {
  if (key.startsWith('c:')) return { kind: 'channel', id: keyId(key) };
  if (key.startsWith('g:')) return { kind: 'group', id: keyId(key) };
  if (key.startsWith('v:')) return { kind: 'voice', id: keyId(key) };
  return { kind: 'dm', userId: otherInDm(key, meId) };
}

export function keyForView(view: View, meId: number): string | null {
  if (view.kind === 'channel') return channelKey(view.id);
  if (view.kind === 'dm') return dmKey(meId, view.userId);
  if (view.kind === 'group') return groupKey(view.id);
  return null;
}

export function roomForView(view: View, meId: number): string | null {
  if (view.kind === 'dm' || view.kind === 'group') return keyForView(view, meId);
  if (view.kind === 'voice') return voiceKey(view.id);
  return null;
}

export function hashFor(view: View): string {
  switch (view.kind) {
    case 'channel':
      return `#/c/${view.id}`;
    case 'voice':
      return `#/v/${view.id}`;
    case 'dm':
      return `#/d/${view.userId}`;
    case 'group':
      return view.inServer ? `#/sg/${view.id}` : `#/g/${view.id}`;
    case 'admin':
      return '#/admin';
    case 'chats':
      return '#/chats';
    default:
      return '#/home';
  }
}

export function sameView(a: View, b: View): boolean {
  return hashFor(a) === hashFor(b);
}
