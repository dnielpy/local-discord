import 'dart:convert';
import 'dart:io';

import 'package:charla/app_state.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _room = 'd:1:2';
const _cameraDelay = Duration(milliseconds: 300);

/// Answers the call events in the same order as the API's hub, which announces the room before the camera is open.
class _FakeServer {
  _FakeServer(this._http) {
    _http.listen(_onRequest);
  }

  static Future<_FakeServer> start() async => _FakeServer(await HttpServer.bind('127.0.0.1', 0));

  final HttpServer _http;
  final List<String> received = [];

  String get url => 'http://127.0.0.1:${_http.port}';

  Future<void> stop() => _http.close(force: true);

  Future<void> _onRequest(HttpRequest request) async {
    if (request.uri.path != '/ws') {
      request.response.write(jsonEncode({'messages': <Object>[], 'hasMore': false}));
      await request.response.close();
      return;
    }
    final socket = await WebSocketTransformer.upgrade(request);
    void send(Map<String, dynamic> event) => socket.add(jsonEncode(event));
    Map<String, dynamic> user(int id) => {'id': id, 'username': 'user$id'};
    send({
      'type': 'hello',
      'me': user(1),
      'users': [user(1), user(2)],
      'channels': <Object>[],
      'groups': <Object>[],
      'online': [1, 2],
    });
    socket.listen((data) {
      final type = (jsonDecode(data as String) as Map<String, dynamic>)['type'] as String;
      received.add(type);
      if (type == 'voice_join') {
        send({'type': 'voice_joined', 'room': _room, 'peers': <int>[]});
        send({
          'type': 'voice_room',
          'room': _room,
          'members': [
            {'userId': 1},
          ],
        });
      } else if (type == 'voice_leave') {
        send({'type': 'voice_room', 'room': _room, 'members': <Object>[]});
      }
    });
  }
}

Future<Object?> _webrtc(MethodCall call) async {
  if (call.method == 'createVideoRenderer') return {'textureId': 1};
  if (call.method != 'getUserMedia') return null;
  final constraints = (call.arguments as Map<Object?, Object?>)['constraints'] as Map<Object?, Object?>;
  final video = constraints['video'] != false;
  if (video) await Future<void>.delayed(_cameraDelay);
  final kind = video ? 'video' : 'audio';
  final tracks = [
    {'id': kind, 'label': kind, 'kind': kind, 'enabled': true},
  ];
  return {
    'streamId': 'local-$kind',
    'audioTracks': video ? <Object>[] : tracks,
    'videoTracks': video ? tracks : <Object>[],
  };
}

void main() {
  final messenger = TestWidgetsFlutterBinding.ensureInitialized().defaultBinaryMessenger;
  late _FakeServer server;
  late AppState state;

  setUp(() async {
    HttpOverrides.global = null;
    messenger.setMockMethodCallHandler(const MethodChannel('FlutterWebRTC.Method'), _webrtc);
    for (final plugin in ['com.llfbandit.record/messages', 'flutter_pcm_sound/methods']) {
      messenger.setMockMethodCallHandler(MethodChannel(plugin), (_) async => null);
    }
    server = await _FakeServer.start();
    SharedPreferences.setMockInitialValues({'server': server.url, 'token': 'token'});
    state = AppState(await SharedPreferences.getInstance())..connect();
    while (state.status != ConnectionStatus.online) {
      await Future<void>.delayed(const Duration(milliseconds: 10));
    }
  });

  tearDown(() async {
    state.hangUp();
    await server.stop();
  });

  for (final video in [false, true]) {
    test('the caller stays in the room while ringing (video: $video)', () async {
      expect(await state.startCall(_room, video: video), isTrue);
      await Future<void>.delayed(const Duration(milliseconds: 100));

      expect(server.received, contains('ring'));
      expect(server.received, isNot(contains('voice_leave')));
      expect(state.call.room, _room);
      expect(state.outgoingTo, 2);
    });
  }

  test('hanging up while the camera opens does not ring the other person', () async {
    final started = state.startCall(_room, video: true);
    await Future<void>.delayed(_cameraDelay ~/ 2);
    state.hangUp();

    expect(await started, isFalse);
    await Future<void>.delayed(const Duration(milliseconds: 100));
    expect(server.received, isNot(contains('ring')));
    expect(state.outgoingTo, isNull);
  });
}
