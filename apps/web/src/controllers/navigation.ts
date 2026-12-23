import { hashFor, keyForView } from '../lib/conversations';
import { load, save } from '../lib/storage';
import { getState, setState } from '../store/appStore';
import { isCallChannel } from '../lib/channelKinds';
import { channelById, isUnreadIn } from '../store/selectors';
import type { View } from '../types';
import { ensureMessages, rememberOpenDm, updateTitle } from './chat';

function viewFromHash(hash: string): View | null {
  const { me, groups, users } = getState();
  let m: RegExpMatchArray | null;
  if (hash === '#/admin' && me?.isAdmin) return { kind: 'admin' };
  if (hash === '#/chats' && getState().canReadAllChats) return { kind: 'chats' };
  if ((m = hash.match(/^#\/(s?)g\/(\d+)/)) && groups[Number(m[2])]) return { kind: 'group', id: Number(m[2]), inServer: m[1] === 's' };
  if ((m = hash.match(/^#\/c\/(\d+)/)) && channelById(Number(m[1]))?.kind === 'text') return { kind: 'channel', id: Number(m[1]) };
  if ((m = hash.match(/^#\/v\/(\d+)/)) && isCallChannel(channelById(Number(m[1]))?.kind)) return { kind: 'voice', id: Number(m[1]) };
  if ((m = hash.match(/^#\/d\/(\d+)/)) && users[Number(m[1])]) return { kind: 'dm', userId: Number(m[1]) };
  if (hash === '#/home' || hash === '#/') return { kind: 'home' };
  return null;
}

function fallbackView(): View {
  const { channels, users, groups } = getState();
  const last = load<View | null>('lastView', null);
  const firstText = channels.find((c) => c.kind === 'text');
  if (last?.kind === 'channel' && channelById(last.id)) return last;
  if (last?.kind === 'dm' && users[last.userId]) return last;
  if (last?.kind === 'group' && groups[last.id]) return last;
  return firstText ? { kind: 'channel', id: firstText.id } : { kind: 'home' };
}

export function syncViewFromHash() {
  let view = viewFromHash(location.hash);
  if (!view) {
    view = fallbackView();
    history.replaceState(null, '', hashFor(view));
  }
  openView(view);
}

export function openView(view: View, refetch = false) {
  const state = getState();
  const me = state.me!;
  if (view.kind === 'channel' || view.kind === 'dm' || view.kind === 'group') save('lastView', view);
  const key = keyForView(view, me.id);
  let dmOrder = state.dmOrder;
  if (key && (view.kind === 'group' || view.kind === 'dm') && !dmOrder.includes(key)) {
    dmOrder = [key, ...dmOrder];
    if (view.kind === 'dm') rememberOpenDm(key);
  }
  setState({
    view,
    openKey: key,
    dmOrder,
    replyTo: null,
    editing: null,
    uploads: [],
    panel: null,
    layer: null,
    menuOpenFor: null,
    membersDrawer: false,
    focusTile: null,
    newDividerId: key && isUnreadIn(state, key) ? state.lastRead?.[key] || 0 : null,
  });
  if (key) void ensureMessages(key, refetch);
  updateTitle();
}

export function reopenCurrent() {
  openView(getState().view, true);
}
