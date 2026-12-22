import 'dart:typed_data';

import 'package:charla/calls/relay_media.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('parses the sender, kind and payload of relayed frames', () {
    final frame = parseRelayFrame(Uint8List.fromList([0, 0, 1, 2, relayAudioKind, 9, 8]))!;
    expect(frame.from, 258);
    expect(frame.kind, relayAudioKind);
    expect(frame.payload, [9, 8]);
    expect(parseRelayFrame(Uint8List.fromList([0, 0, 0, 1, 1])), isNull);
  });

  test('reads little-endian PCM16 samples', () {
    expect(pcmSamples(Uint8List.fromList([1, 0, 0xff, 0xff, 7])), [1, -1]);
  });

  test('mixes speakers, clamps and consumes the queues', () {
    final a = [30000, 5, 1];
    final b = [10000, -5];
    expect(mixQueues([a, b], 2), [32767, 0]);
    expect(a, [1]);
    expect(b, isEmpty);
  });
}
