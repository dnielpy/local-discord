import 'package:charla/models.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('directKey orders user ids like the API', () {
    expect(directKey(7, 3), 'd:3:7');
    expect(directKey(3, 7), 'd:3:7');
  });

  test('attachments are images only for image extensions', () {
    Attachment of(String url) => Attachment.fromJson({'url': url, 'name': 'x', 'size': 1});
    expect(of('/uploads/abc.JPG').isImage, isTrue);
    expect(of('/uploads/abc.apk').isImage, isFalse);
  });

  test('message parses camelCase API payload', () {
    final message = Message.fromJson({
      'id': 1,
      'channel': 'c:1',
      'authorId': 2,
      'content': 'hola',
      'attachment': null,
      'createdAt': 1000,
      'editedAt': null,
    });
    expect(message.channel, 'c:1');
    expect(message.attachment, isNull);
  });
}
