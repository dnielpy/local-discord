import { addUploads, closePanel, markRead } from '../controllers/chat';
import { syncViewFromHash } from '../controllers/navigation';
import { closeLayer, setNav } from '../controllers/ui';
import { isAtBottom } from '../lib/scrollIntent';
import { isMobile, isTouch, onMediaChange } from '../lib/media';
import { socket } from '../services/socket';
import { voice } from '../services/voice/VoiceEngine';
import { getState, setState } from '../store/appStore';
import { currentKey } from '../store/selectors';
import { contextMenuAt } from '../features/menus/menus';
import { openQuickSwitcher } from '../features/modals/QuickSwitcher';
import { openProfile } from '../features/profile/Profile';

const inApp = () => getState().phase === 'app';

const KEYBOARD_MIN_HEIGHT = 120;
let fullHeight = 0;
let fullHeightWidth = 0;

function syncViewport() {
  const viewport = window.visualViewport;
  if (viewport && viewport.scale > 1.01) return;
  const height = Math.round(viewport ? viewport.height : window.innerHeight);
  if (window.innerWidth !== fullHeightWidth) {
    fullHeightWidth = window.innerWidth;
    fullHeight = 0;
  }
  fullHeight = Math.max(fullHeight, height);
  if (window.scrollY || viewport?.offsetTop) window.scrollTo(0, 0);
  const root = document.documentElement;
  root.style.setProperty('--app-height', `${height}px`);
  root.style.setProperty('--app-top', `${Math.round(viewport?.offsetTop ?? 0)}px`);
  root.classList.toggle('keyboard-open', isTouch() && fullHeight - height > KEYBOARD_MIN_HEIGHT);
}

function onDocumentClick(e: MouseEvent) {
  const target = e.target as Element;
  const spoiler = target.closest('.spoiler');
  if (spoiler) spoiler.classList.add('shown');
  const mention = target.closest<HTMLElement>('.mention[data-user]');
  if (mention) openProfile(Number(mention.dataset.user), mention);
}

function onKeyDown(e: KeyboardEvent) {
  const state = getState();
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && inApp()) {
    e.preventDefault();
    openQuickSwitcher();
    return;
  }
  if (e.key === 'Escape') {
    if (state.layer) return closeLayer();
    if (state.settingsTab) return setState({ settingsTab: null });
    if (state.panel) closePanel();
    if (state.membersDrawer) setState({ membersDrawer: false });
  }
  if (!inApp() || e.ctrlKey || e.metaKey || e.altKey) return;
  const active = document.activeElement as HTMLElement | null;
  const typing = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);
  if (!typing && e.key.length === 1 && !state.layer && !state.settingsTab) document.getElementById('composer-input')?.focus();
}

let pressTimer: ReturnType<typeof setTimeout> | null = null;
let pressStart: { x: number; y: number } | null = null;
let suppressClickAt = 0;

function onTouchStart(e: TouchEvent) {
  if (e.touches.length !== 1) return;
  const target = (e.target as Element).closest<HTMLElement>('.msg, [data-ctx]');
  if (!target || (e.target as Element).closest('a, textarea, input, button.reaction, .msg-attachment')) return;
  if (target.classList.contains('msg') && (!document.getElementById('messages')?.contains(target) || target.classList.contains('pending'))) return;
  const touch = e.touches[0];
  pressStart = { x: touch.clientX, y: touch.clientY };
  if (pressTimer) clearTimeout(pressTimer);
  pressTimer = setTimeout(() => {
    pressTimer = null;
    navigator.vibrate?.(12);
    suppressClickAt = Date.now();
    contextMenuAt(target, pressStart!.x, pressStart!.y);
  }, 480);
}

function onTouchMove(e: TouchEvent) {
  if (!pressTimer || !pressStart) return;
  const touch = e.touches[0];
  if (Math.abs(touch.clientX - pressStart.x) > 10 || Math.abs(touch.clientY - pressStart.y) > 10) {
    clearTimeout(pressTimer);
    pressTimer = null;
  }
}

function cancelPress() {
  if (pressTimer) clearTimeout(pressTimer);
  pressTimer = null;
}

let dragDepth = 0;

function dropTargetName(): string {
  const state = getState();
  const view = state.view;
  if (view.kind === 'channel') return `#${state.channels.find((c) => c.id === view.id)?.name ?? ''}`;
  if (view.kind === 'dm') return state.users[view.userId]?.displayName ?? '';
  return '';
}

function onDragEnter(e: DragEvent) {
  if (!e.dataTransfer?.types.includes('Files') || !document.getElementById('chat-column')) return;
  dragDepth++;
  if (document.getElementById('drop-overlay')) return;
  const overlay = document.createElement('div');
  overlay.id = 'drop-overlay';
  overlay.className = 'drop-overlay';
  const card = document.createElement('div');
  card.className = 'card';
  const inner = document.createElement('div');
  inner.className = 'inner';
  const title = document.createElement('h3');
  title.textContent = `Subir a ${dropTargetName()}`;
  const hint = document.createElement('p');
  hint.textContent = 'Puedes añadir comentarios antes de subirlo.';
  inner.append(title, hint);
  card.append(inner);
  overlay.append(card);
  document.body.appendChild(overlay);
}

function onDragLeave() {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) document.getElementById('drop-overlay')?.remove();
}

function onDrop(e: DragEvent) {
  dragDepth = 0;
  document.getElementById('drop-overlay')?.remove();
  if (!e.dataTransfer?.files.length || !document.getElementById('chat-column')) return;
  e.preventDefault();
  void addUploads([...e.dataTransfer.files]);
}

function markCurrentRead() {
  const key = currentKey();
  if (key && inApp() && isAtBottom()) markRead(key);
}

export function installGlobalEvents() {
  syncViewport();
  window.visualViewport?.addEventListener('resize', syncViewport);
  window.visualViewport?.addEventListener('scroll', syncViewport);
  window.addEventListener('resize', syncViewport);
  window.addEventListener('orientationchange', () => setTimeout(syncViewport, 300));
  window.addEventListener('hashchange', () => inApp() && syncViewFromHash());
  document.addEventListener('click', onDocumentClick);
  document.addEventListener('click', (e) => {
    if (suppressClickAt && Date.now() - suppressClickAt < 700) {
      e.stopPropagation();
      e.preventDefault();
      suppressClickAt = 0;
    }
  }, true);
  document.addEventListener('contextmenu', (e) => {
    if (inApp() && contextMenuAt(e.target as Element, e.clientX, e.clientY)) e.preventDefault();
  });
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('touchstart', onTouchStart, { passive: true });
  document.addEventListener('touchmove', onTouchMove, { passive: true });
  document.addEventListener('touchend', cancelPress, { passive: true });
  document.addEventListener('touchcancel', cancelPress, { passive: true });
  document.addEventListener('dragenter', onDragEnter);
  document.addEventListener('dragleave', onDragLeave);
  document.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  });
  document.addEventListener('drop', onDrop);
  document.addEventListener('visibilitychange', () => !document.hidden && markCurrentRead());
  window.addEventListener('focus', markCurrentRead);
  window.addEventListener('beforeunload', () => {
    if (voice.active) socket.send({ type: 'voice_leave' });
  });
  onMediaChange('narrow', () => inApp() && setState({ membersDrawer: false }));
  onMediaChange('mobile', () => {
    if (!inApp()) return;
    if (!isMobile()) setNav(false);
    closeLayer();
  });
}
