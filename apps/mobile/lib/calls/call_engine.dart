import 'dart:async';

import 'package:flutter_webrtc/flutter_webrtc.dart';
import 'package:material_ui/material_ui.dart';

/// Someone in a voice room, as the server reports it in `voice_room` events.
class VoiceMember {
  VoiceMember({required this.userId, required this.muted, required this.deafened, required this.video});

  final int userId;
  final bool muted;
  final bool deafened;
  final bool video;

  factory VoiceMember.fromJson(Map<String, dynamic> json) => VoiceMember(
    userId: json['userId'] as int,
    muted: json['muted'] as bool? ?? false,
    deafened: json['deafened'] as bool? ?? false,
    video: json['video'] as bool? ?? false,
  );
}

class Peer {
  Peer(this.pc, {required this.initiator});

  final RTCPeerConnection pc;
  final bool initiator;
  final List<RTCIceCandidate> pending = [];
  final RTCVideoRenderer renderer = RTCVideoRenderer();
  bool rendererReady = false;
  RTCRtpTransceiver? videoTx;
  RTCPeerConnectionState state = RTCPeerConnectionState.RTCPeerConnectionStateConnecting;

  bool get connected => state == RTCPeerConnectionState.RTCPeerConnectionStateConnected;
}

enum CallStatus { idle, connecting, connected }

/// Peer-to-peer voice and video for one room, wire-compatible with the web client's VoiceEngine:
/// whoever joins sends the offers, every peer connection carries a sendrecv video transceiver from the start,
/// and turning the camera on or off only swaps the outgoing track.
class CallEngine extends ChangeNotifier {
  CallEngine(this._send, {required this.onError});

  final void Function(Map<String, dynamic> event) _send;
  final void Function(String message) onError;

  String? room;
  CallStatus status = CallStatus.idle;
  bool muted = false;
  bool videoOn = false;
  bool speaker = false;
  bool frontCamera = true;
  final Map<int, Peer> peers = {};
  final RTCVideoRenderer localRenderer = RTCVideoRenderer();
  bool _localRendererReady = false;

  MediaStream? _mic;
  MediaStream? _camera;
  bool _videoBusy = false;
  Future<void> _signals = Future.value();

  bool get active => room != null;

  MediaStreamTrack? get _cameraTrack {
    final tracks = _camera?.getVideoTracks();
    return tracks == null || tracks.isEmpty ? null : tracks.first;
  }

  Future<bool> join(String target, {bool video = false}) async {
    if (room == target) {
      if (video && !videoOn) await setVideo(true);
      return true;
    }
    if (room != null) leave();
    room = target;
    status = CallStatus.connecting;
    notifyListeners();
    try {
      _mic = await navigator.mediaDevices.getUserMedia({'audio': true, 'video': false});
    } catch (_) {
      room = null;
      status = CallStatus.idle;
      notifyListeners();
      onError('No se pudo usar el micrófono. Revisa el permiso en los ajustes del teléfono.');
      return false;
    }
    if (room != target) {
      await _stopStream(_mic);
      _mic = null;
      return false;
    }
    _applyMute();
    speaker = video;
    await Helper.setSpeakerphoneOn(speaker).catchError((_) {});
    _send({'type': 'voice_join', 'room': target});
    if (video) await setVideo(true);
    return true;
  }

  /// `voice_joined`: the server lists who was already in the room; this client offers to each of them.
  Future<void> onJoined(String joinedRoom, List<int> existing) async {
    if (joinedRoom != room) return;
    status = CallStatus.connected;
    notifyListeners();
    for (final id in existing) {
      await _createPeer(id, initiator: true);
    }
    syncState();
  }

  Future<Peer> _createPeer(int userId, {required bool initiator}) async {
    await _closePeer(userId);
    final pc = await createPeerConnection({'iceServers': [], 'sdpSemantics': 'unified-plan'});
    final peer = Peer(pc, initiator: initiator);
    peers[userId] = peer;
    final mic = _mic;
    if (mic != null) {
      for (final track in mic.getAudioTracks()) {
        await pc.addTrack(track, mic);
      }
    }
    if (initiator) {
      peer.videoTx = await pc.addTransceiver(
        kind: RTCRtpMediaType.RTCRtpMediaTypeVideo,
        init: RTCRtpTransceiverInit(direction: TransceiverDirection.SendRecv),
      );
      await _attachCamera(peer);
    }
    pc.onIceCandidate = (candidate) {
      if (candidate.candidate == null) return;
      _send({
        'type': 'rtc',
        'to': userId,
        'data': {
          'candidate': {
            'candidate': candidate.candidate,
            'sdpMid': candidate.sdpMid,
            'sdpMLineIndex': candidate.sdpMLineIndex,
          },
        },
      });
    };
    pc.onTrack = (event) => _onTrack(userId, peer, event);
    pc.onConnectionState = (state) {
      peer.state = state;
      if (state == RTCPeerConnectionState.RTCPeerConnectionStateFailed && initiator) _restart(userId);
      notifyListeners();
    };
    // A single explicit offer: the camera only swaps tracks on the existing transceiver, so the session never needs
    // renegotiating (the native stack's onRenegotiationNeeded could otherwise send a second, conflicting offer).
    if (initiator) unawaited(_offer(userId, peer));
    notifyListeners();
    return peer;
  }

  Future<void> _offer(int userId, Peer peer, {bool restartIce = false}) async {
    if (peers[userId] != peer) return;
    try {
      final offer = await peer.pc.createOffer(restartIce ? {'iceRestart': true} : {});
      await peer.pc.setLocalDescription(offer);
      _send({
        'type': 'rtc',
        'to': userId,
        'data': {
          'sdp': {'type': offer.type, 'sdp': offer.sdp},
        },
      });
    } catch (e) {
      debugPrint('offer to $userId failed: $e');
    }
  }

  void _restart(int userId) {
    final peer = peers[userId];
    if (peer != null) _offer(userId, peer, restartIce: true);
  }

  Future<void> _onTrack(int userId, Peer peer, RTCTrackEvent event) async {
    // Remote audio plays by itself on Android and iOS; only video needs a renderer.
    if (event.track.kind != 'video') return;
    if (!peer.rendererReady) {
      await peer.renderer.initialize();
      peer.rendererReady = true;
    }
    if (event.streams.isNotEmpty) {
      peer.renderer.srcObject = event.streams.first;
    } else {
      // The web client sends video on a transceiver without a stream.
      final stream = await createLocalMediaStream('remote-$userId');
      await stream.addTrack(event.track);
      peer.renderer.srcObject = stream;
    }
    notifyListeners();
  }

  /// `rtc` signals are applied one at a time, in arrival order.
  void onSignal(String signalRoom, int from, Map<String, dynamic> data) {
    _signals = _signals.then((_) => _handleSignal(signalRoom, from, data)).catchError((Object e) {
      debugPrint('signal from $from failed: $e');
    });
  }

  Future<void> _handleSignal(String signalRoom, int from, Map<String, dynamic> data) async {
    if (signalRoom != room || _mic == null) return;
    var peer = peers[from];
    final sdp = data['sdp'] as Map<String, dynamic>?;
    final candidate = data['candidate'] as Map<String, dynamic>?;
    if (sdp != null) {
      final description = RTCSessionDescription(sdp['sdp'] as String?, sdp['type'] as String?);
      if (description.type == 'offer') {
        if (peer == null || peer.initiator) peer = await _createPeer(from, initiator: false);
        await peer.pc.setRemoteDescription(description);
        if (peer.videoTx == null) {
          for (final tx in await peer.pc.getTransceivers()) {
            if (tx.receiver.track?.kind == 'video') {
              await tx.setDirection(TransceiverDirection.SendRecv);
              peer.videoTx = tx;
              await _attachCamera(peer);
              break;
            }
          }
        }
        final answer = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(answer);
        _send({
          'type': 'rtc',
          'to': from,
          'data': {
            'sdp': {'type': answer.type, 'sdp': answer.sdp},
          },
        });
      } else if (peer != null) {
        await peer.pc.setRemoteDescription(description);
      }
      if (peer != null) {
        for (final queued in peer.pending) {
          await peer.pc.addCandidate(queued).catchError((_) {});
        }
        peer.pending.clear();
      }
    } else if (candidate != null && peer != null) {
      final ice = RTCIceCandidate(
        candidate['candidate'] as String?,
        candidate['sdpMid'] as String?,
        candidate['sdpMLineIndex'] as int?,
      );
      if (await peer.pc.getRemoteDescription() != null) {
        await peer.pc.addCandidate(ice).catchError((_) {});
      } else {
        peer.pending.add(ice);
      }
    }
  }

  Future<void> onPeerLeft(String leftRoom, int userId) async {
    if (leftRoom != room) return;
    await _closePeer(userId);
    notifyListeners();
  }

  Future<void> _closePeer(int userId) async {
    final peer = peers.remove(userId);
    if (peer == null) return;
    peer.pc.onConnectionState = null;
    await peer.pc.close();
    if (peer.rendererReady) {
      peer.renderer.srcObject = null;
      await peer.renderer.dispose();
    }
  }

  Future<void> setVideo(bool on) async {
    if (room == null || _videoBusy || on == videoOn) return;
    _videoBusy = true;
    try {
      if (on) {
        final MediaStream stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            'audio': false,
            'video': {
              'facingMode': frontCamera ? 'user' : 'environment',
              'width': {'ideal': 1280},
              'height': {'ideal': 720},
              'frameRate': {'ideal': 30},
            },
          });
        } catch (_) {
          onError('No se pudo usar la cámara. Revisa el permiso en los ajustes del teléfono.');
          return;
        }
        if (room == null) {
          await _stopStream(stream);
          return;
        }
        _camera = stream;
        videoOn = true;
        if (!_localRendererReady) {
          await localRenderer.initialize();
          _localRendererReady = true;
        }
        localRenderer.srcObject = stream;
        for (final peer in peers.values) {
          await _attachCamera(peer);
        }
        if (!speaker) await setSpeaker(true);
      } else {
        for (final peer in peers.values) {
          await peer.videoTx?.sender.replaceTrack(null).catchError((_) {});
        }
        await _stopCamera();
      }
      syncState();
      notifyListeners();
    } finally {
      _videoBusy = false;
    }
  }

  Future<void> _attachCamera(Peer peer) async {
    final tx = peer.videoTx;
    final track = _cameraTrack;
    if (tx == null || track == null) return;
    await tx.sender.replaceTrack(track).catchError((_) {});
  }

  Future<void> flipCamera() async {
    final track = _cameraTrack;
    if (track == null) return;
    await Helper.switchCamera(track).catchError((_) => false);
    frontCamera = !frontCamera;
    notifyListeners();
  }

  Future<void> setSpeaker(bool on) async {
    speaker = on;
    await Helper.setSpeakerphoneOn(on).catchError((_) {});
    notifyListeners();
  }

  void toggleMute() {
    muted = !muted;
    _applyMute();
    syncState();
    notifyListeners();
  }

  void _applyMute() {
    for (final track in _mic?.getAudioTracks() ?? const <MediaStreamTrack>[]) {
      track.enabled = !muted;
    }
  }

  void syncState() {
    if (room != null) _send({'type': 'voice_state', 'muted': muted, 'deafened': false, 'video': videoOn});
  }

  void leave() {
    if (room == null) return;
    _send({'type': 'voice_leave'});
    cleanup();
  }

  /// Drops every local resource; used on leave, on `voice_kicked` and when the socket goes away.
  Future<void> cleanup() async {
    room = null;
    status = CallStatus.idle;
    for (final id in peers.keys.toList()) {
      await _closePeer(id);
    }
    await _stopCamera();
    await _stopStream(_mic);
    _mic = null;
    muted = false;
    notifyListeners();
  }

  Future<void> _stopCamera() async {
    if (_localRendererReady) localRenderer.srcObject = null;
    await _stopStream(_camera);
    _camera = null;
    videoOn = false;
  }

  Future<void> _stopStream(MediaStream? stream) async {
    if (stream == null) return;
    for (final track in stream.getTracks()) {
      await track.stop();
    }
    await stream.dispose();
  }

  @override
  void dispose() {
    cleanup();
    if (_localRendererReady) localRenderer.dispose();
    super.dispose();
  }
}
