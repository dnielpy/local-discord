import 'package:charla/models.dart';
import 'package:charla/updates/update_service.dart';
import 'package:flutter_test/flutter_test.dart';

Message _message(String? attachmentName) => Message.fromJson({
  'id': 1,
  'channel': releaseChannel,
  'authorId': 1,
  'content': 'app mobile lista',
  'attachment': attachmentName == null ? null : {'url': '/uploads/abc.apk', 'name': attachmentName, 'size': 10},
  'createdAt': 0,
  'editedAt': null,
});

void main() {
  test('reads version and build from published APK names', () {
    final update = AppUpdate.fromMessage(_message('charla-0.2.0+12.apk'))!;
    expect(update.version, '0.2.0');
    expect(update.build, 12);
  });

  test('ignores other attachments and plain messages', () {
    expect(AppUpdate.fromMessage(_message('charla.apk')), isNull);
    expect(AppUpdate.fromMessage(_message('foto.png')), isNull);
    expect(AppUpdate.fromMessage(_message(null)), isNull);
  });
}
