import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'models.dart';

const defaultServer = 'https://10.40.43.100:8000';

class Conversation {
  final List<Message> messages = [];
  bool hasMore = true;
  bool loading = false;
  bool loaded = false;
}

enum ConnectionStatus { offline, connecting, online }

/// Holds the session, the directory sent by the server and the open conversations.
class AppState extends ChangeNotifier {
  AppState(this._prefs) : server = _prefs.getString('server') ?? defaultServer {
    final token = _prefs.getString('token');
    if (token != null) api = Api(server, token: token);
  }

  final SharedPreferences _prefs;
  String server;
  Api? api;
  User? me;
  bool banned = false;
  ConnectionStatus status = ConnectionStatus.offline;

  final Map<int, User> users = {};
  final List<Channel> channels = [];
  final Map<int, Group> groups = {};
  final Set<int> online = {};
  final Map<String, Conversation> conversations = {};

  WebSocket? _socket;
  Timer? _ping;
  Timer? _reconnect;
  int _attempt = 0;
  int _nonce = 0;

  bool get signedIn => api?.token != null;

  List<Channel> get textChannels =>
      channels.where((c) => c.isText).toList()..sort((a, b) => a.position.compareTo(b.position));

  User userById(int id) =>
      users[id] ??
      User(
        id: id,
        username: '',
        displayName: 'Usuario eliminado',
        avatarColor: '#747f8d',
        avatar: null,
        isAdmin: false,
      );

  Conversation conversation(String key) => conversations.putIfAbsent(key, Conversation.new);

  String titleFor(String key) {
    final parts = key.split(':');
    final id = int.tryParse(parts.last) ?? 0;
    switch (parts.first) {
      case 'c':
        return '# ${channels.where((c) => c.id == id).map((c) => c.name).firstOrNull ?? 'canal'}';
      case 'g':
        return groups[id]?.name ?? 'Grupo';
      case 'd':
        final other = parts.skip(1).map(int.parse).firstWhere((u) => u != me?.id, orElse: () => me?.id ?? 0);
        return userById(other).displayName;
    }
    return key;
  }

  Future<void> signIn(String serverUrl, String username, String password, {required bool register}) async {
    final client = Api(serverUrl);
    final user = register ? await client.register(username, password) : await client.login(username, password);
    server = client.baseUri.toString();
    api = client;
    me = user;
    banned = false;
    await _prefs.setString('server', server);
    await _prefs.setString('token', client.token!);
    notifyListeners();
    connect();
  }

  Future<void> signOut() async {
    final client = api;
    _disconnect();
    api = null;
    me = null;
    users.clear();
    channels.clear();
    groups.clear();
    online.clear();
    conversations.clear();
    await _prefs.remove('token');
    notifyListeners();
    await client?.logout();
  }

  Future<void> resume() async {
    final client = api;
    if (client == null) return;
    try {
      me = await client.me();
      notifyListeners();
      connect();
    } on ApiException catch (e) {
      if (e.unauthorized) {
        await signOut();
      } else {
        connect();
      }
    }
  }

  void connect() {
    final client = api;
    if (client == null || status != ConnectionStatus.offline) return;
    status = ConnectionStatus.connecting;
    notifyListeners();
    WebSocket.connect(client.socketUri.toString(), headers: client.authHeaders)
        .then((socket) {
          if (api != client) {
            socket.close();
            return;
          }
          _socket = socket;
          _attempt = 0;
          _ping = Timer.periodic(const Duration(seconds: 25), (_) => _sendEvent({'type': 'ping'}));
          socket.listen(
            (data) {
              if (data is String) _onEvent(jsonDecode(data) as Map<String, dynamic>);
            },
            onDone: () => _onClosed(socket.closeCode),
            onError: (_) => _onClosed(null),
            cancelOnError: true,
          );
        })
        .catchError((_) => _onClosed(null));
  }

  void _onClosed(int? code) {
    _socket = null;
    _ping?.cancel();
    status = ConnectionStatus.offline;
    notifyListeners();
    if (code == 4001) {
      signOut();
      return;
    }
    if (api == null || banned) return;
    final delay = Duration(seconds: [1, 2, 5, 10, 20][_attempt.clamp(0, 4)]);
    _attempt++;
    _reconnect?.cancel();
    _reconnect = Timer(delay, connect);
  }

  void _disconnect() {
    _reconnect?.cancel();
    _ping?.cancel();
    _socket?.close();
    _socket = null;
    status = ConnectionStatus.offline;
  }

  void _sendEvent(Map<String, dynamic> event) => _socket?.add(jsonEncode(event));

  void _onEvent(Map<String, dynamic> event) {
    switch (event['type']) {
      case 'hello':
        status = ConnectionStatus.online;
        if (event['me'] != null) me = User.fromJson(event['me'] as Map<String, dynamic>);
        users
          ..clear()
          ..addEntries(
            (event['users'] as List<dynamic>)
                .map((u) => User.fromJson(u as Map<String, dynamic>))
                .map((u) => MapEntry(u.id, u)),
          );
        _setChannels(event['channels'] as List<dynamic>);
        groups
          ..clear()
          ..addEntries(
            (event['groups'] as List<dynamic>)
                .map((g) => Group.fromJson(g as Map<String, dynamic>))
                .map((g) => MapEntry(g.id, g)),
          );
        online
          ..clear()
          ..addAll((event['online'] as List<dynamic>).cast<int>());
        // Messages may have been missed while offline: reload what is open.
        for (final entry in conversations.entries) {
          if (entry.value.loaded) loadLatest(entry.key);
        }
      case 'presence':
        final id = event['userId'] as int;
        event['online'] == true ? online.add(id) : online.remove(id);
      case 'user_new' || 'user_update':
        final user = User.fromJson(event['user'] as Map<String, dynamic>);
        users[user.id] = user;
        if (user.id == me?.id) me = user;
      case 'message':
        _upsert(Message.fromJson(event['message'] as Map<String, dynamic>));
      case 'message_update':
        _upsert(Message.fromJson(event['message'] as Map<String, dynamic>));
      case 'message_delete':
        conversations[event['channel']]?.messages.removeWhere((m) => m.id == event['id']);
      case 'channels':
        _setChannels(event['channels'] as List<dynamic>);
      case 'group':
        final id = event['id'] as int;
        event['group'] == null
            ? groups.remove(id)
            : groups[id] = Group.fromJson(event['group'] as Map<String, dynamic>);
      case 'banned':
        banned = true;
        _disconnect();
      default:
        return;
    }
    notifyListeners();
  }

  void _setChannels(List<dynamic> list) {
    channels
      ..clear()
      ..addAll(list.map((c) => Channel.fromJson(c as Map<String, dynamic>)));
  }

  void _upsert(Message message) {
    final convo = conversations[message.channel];
    if (convo == null || !convo.loaded) return;
    final index = convo.messages.indexWhere((m) => m.id == message.id);
    if (index >= 0) {
      convo.messages[index] = message;
    } else {
      convo.messages.add(message);
      convo.messages.sort((a, b) => a.id.compareTo(b.id));
    }
  }

  Future<void> loadLatest(String key) async {
    final convo = conversation(key);
    if (convo.loading) return;
    convo.loading = true;
    notifyListeners();
    try {
      final page = await api!.messages(key);
      convo.messages
        ..clear()
        ..addAll(page.messages);
      convo.hasMore = page.hasMore;
      convo.loaded = true;
    } finally {
      convo.loading = false;
      notifyListeners();
    }
  }

  Future<void> loadOlder(String key) async {
    final convo = conversation(key);
    if (convo.loading || !convo.hasMore || convo.messages.isEmpty) return;
    convo.loading = true;
    notifyListeners();
    try {
      final page = await api!.messages(key, before: convo.messages.first.id);
      convo.messages.insertAll(0, page.messages);
      convo.hasMore = page.hasMore;
    } finally {
      convo.loading = false;
      notifyListeners();
    }
  }

  Future<void> sendText(String key, String text) async {
    final message = await api!.send(key, content: text, nonce: 'm${++_nonce}');
    _upsert(message);
    notifyListeners();
  }

  Future<void> sendFile(String key, File file, String name, String contentType, {String caption = ''}) async {
    final attachment = await api!.upload(file, name, contentType);
    final message = await api!.send(key, content: caption, attachment: attachment, nonce: 'm${++_nonce}');
    _upsert(message);
    notifyListeners();
  }

  void typing(String key) => _sendEvent({'type': 'typing', 'channel': key});

  @override
  void dispose() {
    _disconnect();
    super.dispose();
  }
}
