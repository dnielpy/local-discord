import { Menu, type MenuEntry } from '../../components/Menu';
import { joinVoiceChannel, startCall, startGroupCall } from '../../controllers/calls';
import { findMessage, markRead, markServerRead, openPins, startEdit, startReply, togglePin, toggleReaction } from '../../controllers/chat';
import { updateMe } from '../../controllers/directory';
import { logout } from '../../controllers/session';
import { copyText, navigate, openPopout, pointRect } from '../../controllers/ui';
import { channelKey, groupKey } from '../../lib/conversations';
import { getState, setState, type AnchorRect, type Placement } from '../../store/appStore';
import { canManageChannel, channelById, userById } from '../../store/selectors';
import { confirmDelete } from '../chat/messageActions';
import { insertIntoComposer } from '../chat/composerBridge';
import { openCreateChannel, openDeleteChannel, openEditChannel } from '../modals/ChannelModals';
import { openGroupPicker } from '../modals/GroupPicker';
import { openConfirmBan, openCustomStatus, openInvite, openLeaveGroup, openMobileSearch, openRenameGroup } from '../modals/SimpleModals';
import { openProfile } from '../profile/Profile';
import { openEmojiPicker } from './EmojiPicker';

type Anchor = Element | AnchorRect;

function openMenu(items: MenuEntry[], anchor: Anchor, placement: Placement, onPick: (id: string, event: { shift: boolean }) => void) {
  openPopout(<Menu items={items} onPick={onPick} />, anchor, placement);
}

export const openSettings = (tab?: string) => setState({ settingsTab: tab ?? 'account', layer: null, navOpen: false });

export function messageMenu(id: number | string, anchor: Anchor, placement: Placement) {
  const message = findMessage(id);
  if (!message || message.pending) return;
  const mine = message.authorId === getState().me!.id;
  const messageId = Number(message.id);
  const items: MenuEntry[] = [
    { id: 'react', label: 'Añadir reacción', icon: 'reactAdd' },
    ...(mine ? [{ id: 'edit', label: 'Editar mensaje', icon: 'pencil' }] : []),
    { id: 'reply', label: 'Responder', icon: 'reply' },
    { id: 'pin', label: message.pinned ? 'Desfijar mensaje' : 'Fijar mensaje', icon: 'pin' },
    { id: 'copy', label: 'Copiar texto', icon: 'copy' },
    ...(mine ? ['-' as const, { id: 'delete', label: 'Eliminar mensaje', icon: 'trash', danger: true }] : []),
  ];
  openMenu(items, anchor, placement, (choice, event) => {
    if (choice === 'react') openEmojiPicker(anchor, (emoji) => toggleReaction(messageId, emoji));
    else if (choice === 'edit') startEdit(messageId);
    else if (choice === 'reply') startReply(messageId);
    else if (choice === 'pin') void togglePin(messageId);
    else if (choice === 'copy') void copyText(message.content);
    else if (choice === 'delete') confirmDelete(messageId, event.shift);
  });
  setState({ menuOpenFor: message.id });
}

export function userMenu(userId: number, anchor: Anchor, placement: Placement) {
  const user = userById(userId);
  const me = getState().me!;
  const isMe = user.id === me.id;
  const hasComposer = !!document.getElementById('composer-input');
  const items: MenuEntry[] = [
    { id: 'profile', label: 'Perfil', icon: 'people' },
    { id: 'message', label: isMe ? 'Mis notas' : 'Mensaje', icon: 'chat' },
    ...(isMe
      ? []
      : [
          { id: 'call', label: 'Llamar', icon: 'phone' },
          { id: 'video', label: 'Videollamada', icon: 'video' },
          { id: 'group', label: 'Crear grupo con…', icon: 'groupAdd' },
        ]),
    ...(hasComposer ? [{ id: 'mention', label: 'Mencionar', icon: 'at' }] : []),
    '-',
    { id: 'copy', label: 'Copiar nombre de usuario', icon: 'copy' },
    ...(me.isAdmin && !isMe && !user.isAdmin ? ['-' as const, { id: 'ban', label: 'Banear', icon: 'ban', danger: true }] : []),
  ];
  openMenu(items, anchor, placement, (choice) => {
    if (choice === 'profile') {
      const el = document.querySelector(`[data-user="${user.id}"]`) ?? (anchor instanceof Element ? anchor : document.body);
      openProfile(user.id, el);
    } else if (choice === 'message') navigate({ kind: 'dm', userId: user.id });
    else if (choice === 'call') void startCall(user.id);
    else if (choice === 'video') void startCall(user.id, true);
    else if (choice === 'group') openGroupPicker({ preselect: [user.id] });
    else if (choice === 'mention') insertIntoComposer(`@${user.username} `);
    else if (choice === 'copy') void copyText(user.username);
    else if (choice === 'ban') openConfirmBan(user.id);
  });
}

export function statusMenu(anchor: Anchor) {
  const me = getState().me!;
  openMenu(
    [
      { id: 'online', label: 'En línea', dot: 'var(--green)' },
      '-',
      { id: 'idle', label: 'Ausente', dot: 'var(--yellow)' },
      { id: 'dnd', label: 'No molestar', dot: 'var(--red)', desc: 'No recibirás notificaciones ni llamadas' },
      { id: 'invisible', label: 'Invisible', dot: 'var(--offline)', desc: 'Aparecerás como desconectado' },
      '-',
      { id: 'custom', label: me.customStatus ? 'Editar estado personalizado' : 'Establecer estado personalizado', icon: 'smile' },
      { id: 'profile', label: 'Editar perfil', icon: 'pencil' },
      { id: 'copy', label: 'Copiar nombre de usuario', icon: 'copy' },
      '-',
      { id: 'logout', label: 'Cerrar sesión', icon: 'logout', danger: true },
    ],
    anchor,
    'top',
    (choice) => {
      if (['online', 'idle', 'dnd', 'invisible'].includes(choice)) void updateMe({ status: choice }).catch(() => {});
      else if (choice === 'custom') openCustomStatus();
      else if (choice === 'profile') openSettings('profile');
      else if (choice === 'copy') void copyText(me.username);
      else if (choice === 'logout') void logout();
    },
  );
}

export function serverMenu(anchor: Element) {
  const r = anchor.getBoundingClientRect();
  openMenu(
    [
      { id: 'invite', label: 'Invitar a gente', icon: 'people' },
      { id: 'create', label: 'Crear canal', icon: 'plus' },
      { id: 'read', label: 'Marcar como leído', icon: 'check' },
      { id: 'notif', label: 'Ajustes de notificaciones', icon: 'bell' },
      '-',
      ...(getState().me!.isAdmin ? [{ id: 'admin', label: 'Panel de administración', icon: 'shield' }] : []),
      { id: 'settings', label: 'Ajustes de usuario', icon: 'gear' },
    ],
    { left: r.left + 10, right: r.right - 10, top: r.bottom, bottom: r.bottom, width: 220, height: 0 },
    'bottom',
    (choice) => {
      if (choice === 'invite') openInvite();
      else if (choice === 'create') openCreateChannel('text');
      else if (choice === 'admin') navigate({ kind: 'admin' });
      else if (choice === 'read') markServerRead();
      else if (choice === 'notif') openSettings('notifications');
      else if (choice === 'settings') openSettings();
    },
  );
}

export function groupMenu(groupId: number, anchor: Anchor, placement: Placement = 'bottom') {
  if (!getState().groups[groupId]) return;
  openMenu(
    [
      { id: 'open', label: 'Abrir', icon: 'chat' },
      { id: 'call', label: 'Llamar', icon: 'phone' },
      { id: 'video', label: 'Videollamada', icon: 'video' },
      { id: 'add', label: 'Añadir amigos', icon: 'groupAdd' },
      { id: 'rename', label: 'Cambiar nombre', icon: 'pencil' },
      { id: 'read', label: 'Marcar como leído', icon: 'check' },
      '-',
      { id: 'leave', label: 'Salir del grupo', icon: 'logout', danger: true },
    ],
    anchor,
    placement,
    (choice) => {
      if (choice === 'open') navigate({ kind: 'group', id: groupId });
      else if (choice === 'call') void startGroupCall(groupId);
      else if (choice === 'video') void startGroupCall(groupId, true);
      else if (choice === 'add') openGroupPicker({ groupId });
      else if (choice === 'rename') openRenameGroup(groupId);
      else if (choice === 'read') markRead(groupKey(groupId));
      else if (choice === 'leave') openLeaveGroup(groupId);
    },
  );
}

export function channelMenu(id: number, anchor: Anchor, placement: Placement) {
  const channel = channelById(id);
  if (!channel) return;
  const items: MenuEntry[] = [
    ...(channel.kind === 'text'
      ? [{ id: 'read', label: 'Marcar como leído', icon: 'check' }]
      : [
          { id: 'join', label: 'Unirse a la voz', icon: 'phone' },
          { id: 'video', label: 'Unirse con cámara', icon: 'video' },
        ]),
    ...(canManageChannel(channel)
      ? ['-' as const, { id: 'edit', label: 'Editar canal', icon: 'gear' }, { id: 'delete', label: 'Eliminar canal', icon: 'trash', danger: true }]
      : []),
  ];
  openMenu(items, anchor, placement, (choice) => {
    if (choice === 'read') markRead(channelKey(id));
    else if (choice === 'join' || choice === 'video') {
      void joinVoiceChannel(id, choice === 'video');
      navigate({ kind: 'voice', id });
    } else if (choice === 'edit') openEditChannel(id);
    else if (choice === 'delete') openDeleteChannel(id);
  });
}

export function mobileMoreMenu(anchor: Element) {
  const view = getState().view;
  const items: MenuEntry[] = [
    { id: 'search', label: 'Buscar en esta conversación', icon: 'search' },
    { id: 'pins', label: 'Mensajes fijados', icon: 'pin' },
    ...(view.kind === 'group'
      ? [
          { id: 'add', label: 'Añadir amigos', icon: 'groupAdd' },
          { id: 'rename', label: 'Cambiar nombre', icon: 'pencil' },
          '-' as const,
          { id: 'leave', label: 'Salir del grupo', icon: 'logout', danger: true },
        ]
      : []),
    ...(view.kind === 'channel' && canManageChannel(channelById(view.id)) ? [{ id: 'edit', label: 'Editar canal', icon: 'gear' }] : []),
  ];
  openMenu(items, anchor, 'bottom', (choice) => {
    if (choice === 'search') openMobileSearch();
    else if (choice === 'pins') void openPins();
    else if (view.kind === 'group' && choice === 'add') openGroupPicker({ groupId: view.id });
    else if (view.kind === 'group' && choice === 'rename') openRenameGroup(view.id);
    else if (view.kind === 'group' && choice === 'leave') openLeaveGroup(view.id);
    else if (view.kind === 'channel' && choice === 'edit') openEditChannel(view.id);
  });
}

export function contextMenuAt(target: Element, x: number, y: number): boolean {
  const point = pointRect(x, y);
  const messageEl = target.closest<HTMLElement>('.msg');
  if (messageEl && document.getElementById('messages')?.contains(messageEl) && !messageEl.classList.contains('pending') && !target.closest('a, textarea')) {
    messageMenu(messageEl.dataset.id!, point, 'point');
    return true;
  }
  const ctx = target.closest<HTMLElement>('[data-ctx]');
  if (!ctx) return false;
  if (ctx.dataset.ctx === 'user') userMenu(Number(ctx.dataset.user), point, 'point');
  else if (ctx.dataset.ctx === 'group') groupMenu(Number(ctx.dataset.id), point, 'point');
  else if (ctx.dataset.ctx === 'channel') channelMenu(Number(ctx.dataset.id), point, 'point');
  else return false;
  return true;
}
