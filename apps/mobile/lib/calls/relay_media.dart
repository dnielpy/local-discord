import 'dart:async';
import 'dart:typed_data';

import 'package:flutter_pcm_sound/flutter_pcm_sound.dart';
import 'package:record/record.dart' hide IosAudioCategory;

/// Wire format shared with the web client and the API's media relay (apps/api/app/realtime/hub.py):
/// client → server `[kind][payload]`, server → client `[uint32 big-endian sender id][kind][payload]`.
const relayAudioKind = 1;
const relayVideoKind = 2;

/// 16 kHz mono PCM16 in 20 ms frames, like the web's capture worklet (RELAY_RATE / RELAY_FRAME).
const relayRate = 16000;
const relayFrameSamples = 320;
const _maxQueuedSamples = relayRate * 4 ~/ 10; // drop backlog beyond 400 ms, as the web player does
const _feedSamples = relayFrameSamples * 3;

/// A parsed frame from the server: who sent it, what it is and its payload.
typedef RelayFrame = ({int from, int kind, Uint8List payload});

RelayFrame? parseRelayFrame(Uint8List data) {
  if (data.length < 6) return null;
  final from = ByteData.sublistView(data).getUint32(0, Endian.big);
  return (from: from, kind: data[4], payload: Uint8List.sublistView(data, 5));
}

/// Little-endian PCM16 bytes to samples, copying so the samples are 2-byte aligned.
Int16List pcmSamples(Uint8List bytes) {
  final even = bytes.length - bytes.length % 2;
  return Uint8List.fromList(Uint8List.sublistView(bytes, 0, even)).buffer.asInt16List();
}

/// Mixes the queued frames of every speaker into [count] samples, clamped to 16 bits.
Int16List mixQueues(Iterable<List<int>> queues, int count) {
  final mixed = Int32List(count);
  for (final queue in queues) {
    final n = queue.length < count ? queue.length : count;
    for (var i = 0; i < n; i++) {
      mixed[i] += queue[i];
    }
    queue.removeRange(0, n);
  }
  final out = Int16List(count);
  for (var i = 0; i < count; i++) {
    out[i] = mixed[i].clamp(-32768, 32767);
  }
  return out;
}

/// Audio (and incoming video) through the server when a peer cannot be reached directly.
class RelayMedia {
  RelayMedia(this._sendBinary);

  final void Function(Uint8List frame) _sendBinary;
  final AudioRecorder _recorder = AudioRecorder();
  StreamSubscription<Uint8List>? _capture;
  final BytesBuilder _pending = BytesBuilder(copy: false);
  bool _capturing = false;
  bool muted = false;

  final Map<int, List<int>> _queues = {};
  bool _playerReady = false;

  /// Last relayed camera frame (JPEG) per user, with when it arrived.
  final Map<int, ({Uint8List jpeg, DateTime at})> video = {};

  // ---- Sending ----

  Future<void> startCapture() async {
    if (_capturing) return;
    _capturing = true;
    try {
      final stream = await _recorder.startStream(
        const RecordConfig(
          encoder: AudioEncoder.pcm16bits,
          sampleRate: relayRate,
          numChannels: 1,
          echoCancel: true,
          noiseSuppress: true,
          androidConfig: AndroidRecordConfig(audioSource: AndroidAudioSource.voiceCommunication),
        ),
      );
      _capture = stream.listen(_onCaptured);
    } catch (_) {
      _capturing = false;
    }
  }

  void _onCaptured(Uint8List chunk) {
    _pending.add(chunk);
    const frameBytes = relayFrameSamples * 2;
    if (_pending.length < frameBytes) return;
    final bytes = _pending.takeBytes();
    var offset = 0;
    for (; offset + frameBytes <= bytes.length; offset += frameBytes) {
      final frame = Uint8List(frameBytes + 1)..[0] = relayAudioKind;
      if (!muted) frame.setRange(1, frameBytes + 1, bytes, offset);
      _sendBinary(frame);
    }
    if (offset < bytes.length) _pending.add(Uint8List.sublistView(bytes, offset));
  }

  Future<void> stopCapture() async {
    if (!_capturing) return;
    _capturing = false;
    await _capture?.cancel();
    _capture = null;
    _pending.clear();
    await _recorder.stop().catchError((_) => null);
  }

  // ---- Receiving ----

  Future<void> onAudio(int from, Uint8List payload) async {
    final queue = _queues.putIfAbsent(from, () => []);
    queue.addAll(pcmSamples(payload));
    if (queue.length > _maxQueuedSamples) queue.removeRange(0, queue.length - relayFrameSamples * 6);
    if (!_playerReady) {
      _playerReady = true;
      await FlutterPcmSound.setup(
        sampleRate: relayRate,
        channelCount: 1,
        iosAudioCategory: IosAudioCategory.playAndRecord,
      );
      await FlutterPcmSound.setFeedThreshold(relayFrameSamples * 4);
      FlutterPcmSound.setFeedCallback(_feed);
      FlutterPcmSound.start();
    }
  }

  /// Called by the player when its buffer runs low: keeps it fed, with silence when nobody is relayed.
  void _feed(int remaining) {
    if (!_playerReady) return;
    FlutterPcmSound.feed(PcmArrayInt16(bytes: mixQueues(_queues.values, _feedSamples).buffer.asByteData()));
  }

  void onVideo(int from, Uint8List jpeg) => video[from] = (jpeg: Uint8List.fromList(jpeg), at: DateTime.now());

  void forget(int userId) {
    _queues.remove(userId);
    video.remove(userId);
  }

  Future<void> stop() async {
    await stopCapture();
    _queues.clear();
    video.clear();
    if (_playerReady) {
      _playerReady = false;
      FlutterPcmSound.setFeedCallback(null);
      await FlutterPcmSound.release().catchError((_) {});
    }
  }

  Future<void> dispose() async {
    await stop();
    await _recorder.dispose();
  }
}
