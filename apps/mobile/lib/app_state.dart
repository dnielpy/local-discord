import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'calls/call_engine.dart';
import 'models.dart';
import 'updates/update_service.dart';

const defaultServer = 'https://10.40.43.100:8000';

class Conversation {
  final List<Message> messages = [];
  bool hasMore = true;
  bool loading = false;
  bool loaded = false;
}

enum ConnectionStatus { offline, connecting, online }

/// A call ringing on this device.
class IncomingCall {
  IncomingCall({required this.from, required this.room, required this.video, this.group});

  final int from;
  final String room;
  final bool video;
  final int? group;
}

const ringTimeout = Duration(seconds: 30);

/// Holds the session, the directory sent by the server and the open conversations.
class AppState extends ChangeNotifier {
  AppState(this._prefs) : server = _prefs.getString('server') ?? defaultServer {
    final token = _prefs.getString('token');
    if (token != null) api = Api(server, token: token);
    call = CallEngine(
      sendEvent,
      onError: _notice,
      sendBinary: sendBinary,
      otherMembers: () => membersOf(call.room ?? '').map((m) => m.userId).where((id) => id != me?.id).toList(),
    );
  }

  late final CallEngine call;
  late final UpdateService updates = UpdateService(() => api);

  /// Short messages for the user (call errors, declined calls…), shown as snack bars by the app shell.
  final StreamController<String> notices = StreamController.broadcast();

  /// Members of every voice room this user can see, keyed by room (`v:1`, `d:1:2`, `g:3`).
  final Map<String, List<VoiceMember>> voiceRooms = {};
  IncomingCall? ringing;
  int? outgoingTo;

  /// True while [startCall] opens the microphone and camera: nobody has been rung yet, so being alone is expected.
  bool _startingCall = false;
  Timer? _ringTimer;
  Timer? _outgoingTimer;

  void _notice(String message) => notices.add(message);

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

  List<Channel> get voiceChannels =>
      channels.where((c) => c.isCall).toList()..sort((a, b) => a.position.compareTo(b.position));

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
      case 'v':
        return channels.where((c) => c.id == id).map((c) => c.name).firstOrNull ?? 'Canal de voz';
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
    _endCall();
    _disconnect();
    api = null;
    me = null;
    users.clear();
    channels.clear();
    groups.clear();
    online.clear();
    conversations.clear();
    voiceRooms.clear();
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
          _ping = Timer.periodic(const Duration(seconds: 25), (_) => sendEvent({'type': 'ping'}));
          socket.listen(
            (data) {
              if (data is String) {
                _onEvent(jsonDecode(data) as Map<String, dynamic>);
              } else if (data is List<int>) {
                call.onBinary(data is Uint8List ? data : Uint8List.fromList(data));
              }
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
    // The server drops voice membership with the socket, so a call cannot survive a reconnect.
    if (call.active) {
      call.cleanup();
      _notice('Se perdió la conexión y la llamada terminó.');
    }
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

  void sendEvent(Map<String, dynamic> event) => _socket?.add(jsonEncode(event));

  void sendBinary(Uint8List frame) => _socket?.add(frame);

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
        call.iceServers = (event['iceServers'] as List<dynamic>? ?? const []).cast<Map<String, dynamic>>();
        voiceRooms.clear();
        (event['voice'] as Map<String, dynamic>? ?? const {}).forEach((room, members) {
          voiceRooms[room] = _members(members as List<dynamic>);
        });
        // Messages may have been missed while offline: reload what is open.
        for (final entry in conversations.entries) {
          if (entry.value.loaded) loadLatest(entry.key);
        }
        updates.check();
      case 'presence':
        final id = event['userId'] as int;
        event['online'] == true ? online.add(id) : online.remove(id);
      case 'user_new' || 'user_update':
        final user = User.fromJson(event['user'] as Map<String, dynamic>);
        users[user.id] = user;
        if (user.id == me?.id) me = user;
      case 'message':
        final message = Message.fromJson(event['message'] as Map<String, dynamic>);
        _upsert(message);
        updates.consider(message);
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
        _endCall();
        _disconnect();
      case 'voice_room':
        final members = _members(event['members'] as List<dynamic>);
        members.isEmpty ? voiceRooms.remove(event['room']) : voiceRooms[event['room'] as String] = members;
        // The callee picked up: stop the outgoing ring.
        if (outgoingTo != null && members.any((m) => m.userId == outgoingTo) && event['room'] == call.room) {
          _clearOutgoing();
        }
        if (event['room'] == call.room) _hangUpIfAlone();
      case 'voice_joined':
        call.onJoined(event['room'] as String, (event['peers'] as List<dynamic>).cast<int>());
      case 'voice_peer_left':
        call.onPeerLeft(event['room'] as String, event['userId'] as int);
        _hangUpIfAlone();
      case 'voice_kicked':
        call.cleanup();
        _clearOutgoing();
        _notice(
          event['reason'] == 'deleted'
              ? 'El canal de voz se eliminó.'
              : 'Te uniste a la voz desde otro dispositivo o pestaña.',
        );
      case 'rtc':
        call.onSignal(event['room'] as String? ?? '', event['from'] as int, event['data'] as Map<String, dynamic>);
        return;
      case 'ring':
        _onRing(event);
      case 'ring_cancel' || 'ring_handled':
        if (ringing?.from == event['from']) _dismissRing();
      case 'ring_decline':
        if (outgoingTo == event['from']) {
          _clearOutgoing();
          _notice('${userById(event['from'] as int).displayName} rechazó la llamada.');
          _hangUpIfAlone();
        }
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

  List<VoiceMember> _members(List<dynamic> list) =>
      list.map((m) => VoiceMember.fromJson(m as Map<String, dynamic>)).toList();

  List<VoiceMember> membersOf(String room) => voiceRooms[room] ?? const [];

  // ---- Calls ----

  void _onRing(Map<String, dynamic> event) {
    final room = event['room'] as String;
    if (call.room == room) return;
    _ringTimer?.cancel();
    _ringTimer = Timer(ringTimeout, _dismissRing);
    ringing = IncomingCall(
      from: event['from'] as int,
      room: room,
      video: event['video'] == true,
      group: event['group'] as int?,
    );
  }

  void _dismissRing() {
    _ringTimer?.cancel();
    if (ringing == null) return;
    ringing = null;
    notifyListeners();
  }

  /// Answers the ringing call: `ring_cancel` tells the caller (and this user's other devices) it was picked up.
  Future<String?> acceptRing({bool audioOnly = false}) async {
    final ring = ringing;
    if (ring == null) return null;
    _dismissRing();
    sendEvent({'type': 'ring_cancel', 'to': ring.from});
    final joined = await call.join(ring.room, video: ring.video && !audioOnly);
    return joined ? ring.room : null;
  }

  void declineRing() {
    final ring = ringing;
    if (ring == null) return;
    sendEvent({'type': 'ring_decline', 'to': ring.from});
    _dismissRing();
  }

  /// Calls a user (direct key) or starts a group call; voice channels are joined without ringing anyone.
  Future<bool> startCall(String room, {bool video = false}) async {
    final wasEmpty = membersOf(room).isEmpty;
    _startingCall = true;
    try {
      if (!await call.join(room, video: video)) return false;
    } finally {
      _startingCall = false;
    }
    // The call may have ended while the camera was opening (hung up, kicked or disconnected): do not ring anyone.
    if (call.room != room) return false;
    final parts = room.split(':');
    if (parts.first == 'g' && wasEmpty) {
      sendEvent({'type': 'ring', 'group': int.parse(parts[1]), 'video': video});
    } else if (parts.first == 'd') {
      final other = parts.skip(1).map(int.parse).firstWhere((id) => id != me?.id, orElse: () => 0);
      if (other == 0 || membersOf(room).any((m) => m.userId == other)) return true;
      sendEvent({'type': 'ring', 'to': other, 'video': video});
      _clearOutgoing();
      outgoingTo = other;
      _outgoingTimer = Timer(ringTimeout, () {
        if (outgoingTo != other) return;
        sendEvent({'type': 'ring_cancel', 'to': other});
        _clearOutgoing();
        _notice('${userById(other).displayName} no respondió.');
        _hangUpIfAlone();
      });
      notifyListeners();
    }
    return true;
  }

  void hangUp() {
    final outgoing = outgoingTo;
    if (outgoing != null) sendEvent({'type': 'ring_cancel', 'to': outgoing});
    _clearOutgoing();
    call.leave();
    notifyListeners();
  }

  void _endCall() {
    if (call.active) hangUp();
    _dismissRing();
  }

  void _clearOutgoing() {
    _outgoingTimer?.cancel();
    _outgoingTimer = null;
    outgoingTo = null;
  }

  /// A direct call ends when the other person leaves or never picks up.
  void _hangUpIfAlone() {
    final room = call.room;
    if (room == null || !room.startsWith('d:') || outgoingTo != null || _startingCall) return;
    if (membersOf(room).every((m) => m.userId == me?.id) && call.peers.isEmpty) hangUp();
  }

  void typing(String key) => sendEvent({'type': 'typing', 'channel': key});

  @override
  void dispose() {
    _endCall();
    call.dispose();
    notices.close();
    _disconnect();
    super.dispose();
  }
}
