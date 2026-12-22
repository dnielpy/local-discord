import { api, errorMessage } from '../lib/api';
import { getState, setState } from '../store/appStore';
import { userById } from '../store/selectors';
import type { AdminOverview, Channel, ChannelKind, Group, User } from '../types';
import { onGroup } from './realtime';
import { closeLayer, navigate, toast } from './ui';

export async function updateMe(patch: Record<string, unknown>): Promise<User> {
  try {
    const { user } = await api.patch<{ user: User }>('/api/me', patch);
    setState((s) => ({ me: user, users: { ...s.users, [user.id]: user } }));
    return user;
  } catch (err) {
    toast(errorMessage(err), 'error');
    throw err;
  }
}

export async function createChannel(name: string, kind: ChannelKind) {
  const { channel } = await api.post<{ channel: Channel }>('/api/channels', { name, kind });
  closeLayer();
  if (!getState().channels.some((c) => c.id === channel.id)) setState((s) => ({ channels: [...s.channels, channel] }));
  if (channel.kind === 'text') navigate({ kind: 'channel', id: channel.id });
}

export async function updateChannel(id: number, patch: { name: string; topic?: string }) {
  await api.patch(`/api/channels/${id}`, patch);
  closeLayer();
  toast('Canal actualizado.', 'ok');
}

export async function deleteChannel(id: number) {
  await api.delete(`/api/channels/${id}`);
  closeLayer();
  toast('Canal eliminado.', 'ok');
}

export async function createGroup(members: number[], name: string) {
  const { group } = await api.post<{ group: Group }>('/api/groups', { members, name });
  onGroup(group.id, group);
  closeLayer();
  navigate({ kind: 'group', id: group.id });
}

export async function addToGroup(groupId: number, members: number[]) {
  await api.patch(`/api/groups/${groupId}`, { add: members });
  closeLayer();
  toast(
    members.length === 1 ? `${userById(members[0]).displayName} se unió al grupo.` : `${members.length} personas se unieron al grupo.`,
    'ok',
  );
}

export async function renameGroup(groupId: number, name: string) {
  try {
    await api.patch(`/api/groups/${groupId}`, { name });
    closeLayer();
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}

export async function leaveGroup(groupId: number) {
  try {
    await api.post(`/api/groups/${groupId}/leave`);
    closeLayer();
    onGroup(groupId, null);
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}

export async function kickFromGroup(groupId: number, userId: number) {
  try {
    await api.patch(`/api/groups/${groupId}`, { remove: userId });
    toast(`${userById(userId).displayName} ya no está en el grupo.`, 'ok');
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}

let adminTimer: ReturnType<typeof setTimeout> | null = null;

export async function loadAdmin(quiet = false) {
  if (getState().view.kind !== 'admin') return;
  try {
    setState({ admin: await api.get<AdminOverview>('/api/admin/overview') });
  } catch (err) {
    if (!quiet) toast(errorMessage(err), 'error');
  }
  if (adminTimer) clearTimeout(adminTimer);
  adminTimer = setTimeout(() => loadAdmin(true), 15000);
}

export async function banUser(userId: number, displayName: string) {
  try {
    await api.post(`/api/admin/users/${userId}/ban`);
    closeLayer();
    toast(`${displayName} está baneado.`, 'ok');
    void loadAdmin(true);
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}

export async function unbanUser(userId: number) {
  try {
    await api.post(`/api/admin/users/${userId}/unban`);
    toast('Usuario desbaneado.', 'ok');
    void loadAdmin(true);
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}

export async function unbanIp(ip: string) {
  try {
    await api.delete(`/api/admin/bans/${encodeURIComponent(ip)}`);
    toast(`IP ${ip} desbloqueada.`, 'ok');
    void loadAdmin(true);
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}

export async function resetPassword(userId: number, password: string) {
  await api.post(`/api/admin/users/${userId}/password`, { password });
  closeLayer();
  toast('Contraseña restablecida. Ya puede entrar con la nueva.', 'ok');
  void loadAdmin(true);
}

export async function dismissAlert(alertId: number) {
  try {
    await api.post(`/api/admin/alerts/${alertId}/dismiss`);
    void loadAdmin(true);
  } catch (err) {
    toast(errorMessage(err), 'error');
  }
}
