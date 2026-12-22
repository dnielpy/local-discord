import 'dart:io';

import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../app_state.dart';
import '../calls/call_screen.dart';
import '../models.dart';
import '../widgets/avatar.dart';

class ChatScreen extends StatefulWidget {
  const ChatScreen({super.key, required this.state, required this.conversationKey});

  final AppState state;
  final String conversationKey;

  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> {
  final _input = TextEditingController();
  final _scroll = ScrollController();
  bool _sending = false;
  DateTime _lastTyping = DateTime(0);

  AppState get state => widget.state;
  String get key => widget.conversationKey;

  @override
  void initState() {
    super.initState();
    _scroll.addListener(() {
      // The list is reversed: the end of the scroll extent holds the oldest messages.
      if (_scroll.position.pixels > _scroll.position.maxScrollExtent - 400) state.loadOlder(key).catchError((_) {});
    });
    state.loadLatest(key).catchError((Object e) => _toast(e));
  }

  @override
  void dispose() {
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _toast(Object error) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(error is ApiException ? error.message : '$error')));
  }

  Future<void> _send() async {
    final text = _input.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() => _sending = true);
    try {
      await state.sendText(key, text);
      _input.clear();
    } catch (e) {
      _toast(e);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _sendPhoto(ImageSource source) async {
    final picked = await ImagePicker().pickImage(source: source, imageQuality: 85, maxWidth: 2560);
    if (picked == null) return;
    setState(() => _sending = true);
    try {
      final type = picked.mimeType ?? (picked.name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
      await state.sendFile(key, File(picked.path), picked.name, type, caption: _input.text.trim());
      _input.clear();
    } catch (e) {
      _toast(e);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _call({required bool video}) async {
    if (state.call.room == key) {
      if (video && !state.call.videoOn) await state.call.setVideo(true);
    } else if (!await state.startCall(key, video: video)) {
      return;
    }
    if (mounted) await CallScreen.open(context, state);
  }

  void _onChanged(String _) {
    final now = DateTime.now();
    if (now.difference(_lastTyping) > const Duration(seconds: 3)) {
      _lastTyping = now;
      state.typing(key);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: state,
      builder: (context, _) {
        final convo = state.conversation(key);
        final messages = convo.messages.reversed.toList();
        return Scaffold(
          appBar: AppBar(
            title: Text(state.titleFor(key)),
            actions: [
              if (key.startsWith('d:') || key.startsWith('g:')) ...[
                IconButton(icon: const Icon(Icons.call), tooltip: 'Llamar', onPressed: () => _call(video: false)),
                IconButton(
                  icon: const Icon(Icons.videocam),
                  tooltip: 'Videollamada',
                  onPressed: () => _call(video: true),
                ),
              ],
            ],
          ),
          body: Column(
            children: [
              Expanded(
                child: !convo.loaded && convo.loading
                    ? const Center(child: CircularProgressIndicator())
                    : messages.isEmpty
                    ? const Center(child: Text('Todavía no hay mensajes. ¡Escribe el primero!'))
                    : ListView.builder(
                        controller: _scroll,
                        reverse: true,
                        padding: const EdgeInsets.symmetric(vertical: 8),
                        itemCount: messages.length + (convo.hasMore ? 1 : 0),
                        itemBuilder: (context, index) {
                          if (index == messages.length) {
                            return const Padding(
                              padding: EdgeInsets.all(16),
                              child: Center(child: CircularProgressIndicator()),
                            );
                          }
                          final message = messages[index];
                          final older = index + 1 < messages.length ? messages[index + 1] : null;
                          final grouped =
                              older != null &&
                              older.authorId == message.authorId &&
                              message.createdAt - older.createdAt < 7 * 60 * 1000;
                          return MessageTile(message: message, state: state, grouped: grouped);
                        },
                      ),
              ),
              _composer(context),
            ],
          ),
        );
      },
    );
  }

  Widget _composer(BuildContext context) {
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(4, 4, 8, 8),
        child: Row(
          children: [
            PopupMenuButton<ImageSource>(
              enabled: !_sending,
              icon: const Icon(Icons.add_circle),
              onSelected: _sendPhoto,
              itemBuilder: (_) => const [
                PopupMenuItem(value: ImageSource.gallery, child: Text('Enviar foto de la galería')),
                PopupMenuItem(value: ImageSource.camera, child: Text('Hacer una foto')),
              ],
            ),
            Expanded(
              child: TextField(
                controller: _input,
                minLines: 1,
                maxLines: 5,
                textCapitalization: TextCapitalization.sentences,
                onChanged: _onChanged,
                decoration: InputDecoration(
                  hintText: 'Enviar mensaje a ${state.titleFor(key)}',
                  filled: true,
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(24), borderSide: BorderSide.none),
                  contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                ),
              ),
            ),
            const SizedBox(width: 4),
            IconButton.filled(
              onPressed: _sending ? null : _send,
              icon: _sending
                  ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.send),
            ),
          ],
        ),
      ),
    );
  }
}

class MessageTile extends StatelessWidget {
  const MessageTile({super.key, required this.message, required this.state, required this.grouped});

  final Message message;
  final AppState state;
  final bool grouped;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final author = state.userById(message.authorId);
    final body = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (!grouped)
          Text.rich(
            TextSpan(
              children: [
                TextSpan(
                  text: author.displayName,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                TextSpan(text: '  ${_stamp(message.createdAt)}', style: theme.textTheme.bodySmall),
              ],
            ),
          ),
        if (message.content.isNotEmpty)
          Text.rich(
            TextSpan(
              children: [
                TextSpan(text: message.content),
                if (message.editedAt != null) TextSpan(text: ' (editado)', style: theme.textTheme.bodySmall),
              ],
            ),
          ),
        if (message.attachment != null) _attachment(context, message.attachment!),
      ],
    );
    return Padding(
      padding: EdgeInsets.fromLTRB(12, grouped ? 2 : 12, 12, 0),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          grouped ? const SizedBox(width: 40) : Avatar(user: author, state: state),
          const SizedBox(width: 12),
          Expanded(child: body),
        ],
      ),
    );
  }

  Widget _attachment(BuildContext context, Attachment attachment) {
    final api = state.api!;
    if (attachment.isImage) {
      final url = api.resolve(attachment.url);
      return Padding(
        padding: const EdgeInsets.only(top: 6),
        child: GestureDetector(
          onTap: () => Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => _ImageViewer(url: url, api: api),
            ),
          ),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(8),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 300, maxWidth: 400),
              child: Image.network(url, headers: api.authHeaders, fit: BoxFit.contain),
            ),
          ),
        ),
      );
    }
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Card(
        margin: EdgeInsets.zero,
        child: ListTile(
          leading: const Icon(Icons.insert_drive_file),
          title: Text(attachment.name, maxLines: 1, overflow: TextOverflow.ellipsis),
          subtitle: attachment.size > 0 ? Text(_size(attachment.size)) : null,
          trailing: const Icon(Icons.download),
          onTap: () => _download(context, attachment),
        ),
      ),
    );
  }

  Future<void> _download(BuildContext context, Attachment attachment) async {
    final messenger = ScaffoldMessenger.of(context);
    messenger.showSnackBar(SnackBar(content: Text('Descargando ${attachment.name}…')));
    try {
      final response = await state.api!.download(attachment.url);
      final dir = Directory('/storage/emulated/0/Download');
      final target = await dir.exists() ? dir : Directory.systemTemp;
      final file = File('${target.path}/${attachment.name.replaceAll(RegExp(r'[\\/:*?"<>|]'), '_')}');
      await file.writeAsBytes(response.bodyBytes);
      messenger.showSnackBar(SnackBar(content: Text('Guardado en ${file.path}')));
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text('No se pudo descargar: $e')));
    }
  }

  static String _stamp(int millis) {
    final time = DateTime.fromMillisecondsSinceEpoch(millis);
    final now = DateTime.now();
    final hm = '${time.hour.toString().padLeft(2, '0')}:${time.minute.toString().padLeft(2, '0')}';
    if (time.year == now.year && time.month == now.month && time.day == now.day) return 'hoy a las $hm';
    return '${time.day}/${time.month}/${time.year} $hm';
  }

  static String _size(int bytes) {
    if (bytes < 1024) return '$bytes B';
    if (bytes < 1024 * 1024) return '${(bytes / 1024).toStringAsFixed(1)} KB';
    return '${(bytes / 1024 / 1024).toStringAsFixed(1)} MB';
  }
}

class _ImageViewer extends StatelessWidget {
  const _ImageViewer({required this.url, required this.api});

  final String url;
  final Api api;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(backgroundColor: Colors.black),
      body: InteractiveViewer(
        maxScale: 5,
        child: Center(child: Image.network(url, headers: api.authHeaders)),
      ),
    );
  }
}
