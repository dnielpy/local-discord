import 'package:material_ui/material_ui.dart';

import '../app_state.dart';
import '../calls/call_screen.dart';
import '../models.dart';
import '../updates/update_service.dart';
import '../widgets/avatar.dart';
import 'chat_screen.dart';

class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key, required this.state});

  final AppState state;

  void _open(BuildContext context, String key) {
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => ChatScreen(state: state, conversationKey: key),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final me = state.me;
    final others = state.users.values.where((u) => u.id != me?.id).toList()
      ..sort((a, b) {
        final online = (state.online.contains(b.id) ? 1 : 0) - (state.online.contains(a.id) ? 1 : 0);
        return online != 0 ? online : a.displayName.toLowerCase().compareTo(b.displayName.toLowerCase());
      });
    final groups = state.groups.values.toList()..sort((a, b) => a.name.compareTo(b.name));
    return Scaffold(
      appBar: AppBar(
        title: const Text('Charla'),
        bottom: state.status == ConnectionStatus.online
            ? null
            : const PreferredSize(preferredSize: Size.fromHeight(4), child: LinearProgressIndicator()),
        actions: [
          PopupMenuButton<String>(
            icon: me == null ? const Icon(Icons.person) : Avatar(user: me, state: state, size: 32),
            onSelected: (value) {
              if (value == 'logout') state.signOut();
            },
            itemBuilder: (_) => [
              PopupMenuItem(enabled: false, child: Text(me?.displayName ?? '')),
              if (state.updates.installedVersion.isNotEmpty)
                PopupMenuItem(enabled: false, child: Text('Versión ${state.updates.installedVersion}')),
              const PopupMenuItem(value: 'logout', child: Text('Cerrar sesión')),
            ],
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async => state.resume(),
        child: ListView(
          children: [
            _UpdateBanner(updates: state.updates),
            const _Section('Canales de texto'),
            for (final channel in state.textChannels)
              ListTile(
                leading: const Icon(Icons.tag),
                title: Text(channel.name),
                subtitle: channel.topic.isEmpty
                    ? null
                    : Text(channel.topic, maxLines: 1, overflow: TextOverflow.ellipsis),
                onTap: () => _open(context, channel.key),
              ),
            if (state.voiceChannels.isNotEmpty) const _Section('Canales de voz y vídeo'),
            for (final channel in state.voiceChannels) _voiceChannel(context, channel),
            if (groups.isNotEmpty) const _Section('Grupos'),
            for (final group in groups)
              ListTile(
                leading: const CircleAvatar(child: Icon(Icons.group)),
                title: Text(group.name),
                subtitle: Text('${group.members.length} miembros'),
                onTap: () => _open(context, group.key),
              ),
            if (others.isNotEmpty) const _Section('Mensajes directos'),
            for (final user in others)
              ListTile(
                leading: Avatar(user: user, state: state, online: state.online.contains(user.id)),
                title: Text(user.displayName),
                subtitle: Text(state.online.contains(user.id) ? 'En línea' : '@${user.username}'),
                onTap: () => _open(context, directKey(me!.id, user.id)),
              ),
          ],
        ),
      ),
    );
  }
}

extension on HomeScreen {
  Widget _voiceChannel(BuildContext context, Channel channel) {
    final room = 'v:${channel.id}';
    final members = state.membersOf(room);
    final inside = state.call.room == room;
    return ListTile(
      leading: Icon(channel.isVideo ? Icons.videocam : Icons.volume_up, color: inside ? const Color(0xFF23A55A) : null),
      title: Text(channel.name),
      subtitle: members.isEmpty
          ? null
          : Text(members.map((m) => state.userById(m.userId).displayName).join(', '), maxLines: 1),
      trailing: members.isEmpty ? null : Text('${members.length}'),
      onTap: () async {
        if (!inside && !await state.startCall(room, video: channel.isVideo)) return;
        if (context.mounted) await CallScreen.open(context, state);
      },
    );
  }
}

class _Section extends StatelessWidget {
  const _Section(this.title);

  final String title;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 20, 16, 4),
      child: Text(title.toUpperCase(), style: Theme.of(context).textTheme.labelMedium),
    );
  }
}

/// Offers a newer build found in the release channel; Android then asks the user to confirm the install.
class _UpdateBanner extends StatelessWidget {
  const _UpdateBanner({required this.updates});

  final UpdateService updates;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: updates,
      builder: (context, _) {
        final update = updates.available;
        if (update == null) return const SizedBox.shrink();
        final theme = Theme.of(context);
        return Card(
          margin: const EdgeInsets.fromLTRB(12, 12, 12, 0),
          color: theme.colorScheme.primaryContainer,
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Icon(Icons.system_update),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        'Nueva versión ${update.version} disponible',
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                    ),
                    FilledButton(
                      onPressed: updates.downloading ? null : updates.install,
                      child: Text(updates.downloading ? 'Descargando…' : 'Actualizar'),
                    ),
                  ],
                ),
                if (updates.downloading) ...[
                  const SizedBox(height: 8),
                  LinearProgressIndicator(value: updates.progress),
                ],
                if (updates.error != null) ...[
                  const SizedBox(height: 8),
                  Text(updates.error!, style: TextStyle(color: theme.colorScheme.error)),
                ],
              ],
            ),
          ),
        );
      },
    );
  }
}
