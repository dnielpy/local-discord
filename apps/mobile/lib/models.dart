class User {
  User({
    required this.id,
    required this.username,
    required this.displayName,
    required this.avatarColor,
    required this.avatar,
    required this.isAdmin,
  });

  final int id;
  final String username;
  final String displayName;
  final String avatarColor;
  final String? avatar;
  final bool isAdmin;

  factory User.fromJson(Map<String, dynamic> json) => User(
    id: json['id'] as int,
    username: json['username'] as String? ?? '',
    displayName: (json['displayName'] as String?)?.trim().isNotEmpty == true
        ? json['displayName'] as String
        : json['username'] as String? ?? '?',
    avatarColor: json['avatarColor'] as String? ?? '#5865f2',
    avatar: json['avatar'] as String?,
    isAdmin: json['isAdmin'] as bool? ?? false,
  );
}

class Channel {
  Channel({required this.id, required this.name, required this.kind, required this.topic, required this.position});

  final int id;
  final String name;
  final String kind;
  final String topic;
  final int position;

  bool get isText => kind == 'text';

  /// Voice and video channels share the `v:<id>` call rooms; video channels join with the camera on.
  bool get isCall => kind == 'voice' || kind == 'video';
  bool get isVideo => kind == 'video';
  String get key => 'c:$id';

  factory Channel.fromJson(Map<String, dynamic> json) => Channel(
    id: json['id'] as int,
    name: json['name'] as String? ?? '',
    kind: json['kind'] as String? ?? 'text',
    topic: json['topic'] as String? ?? '',
    position: json['position'] as int? ?? 0,
  );
}

class Group {
  Group({required this.id, required this.name, required this.members});

  final int id;
  final String name;
  final List<int> members;

  String get key => 'g:$id';

  factory Group.fromJson(Map<String, dynamic> json) => Group(
    id: json['id'] as int,
    name: json['name'] as String? ?? '',
    members: (json['members'] as List<dynamic>? ?? const []).cast<int>(),
  );
}

class Attachment {
  Attachment({required this.url, required this.name, required this.size, this.width, this.height});

  final String url;
  final String name;
  final int size;
  final int? width;
  final int? height;

  static final _imageUrl = RegExp(r'\.(png|jpe?g|gif|webp|avif)$', caseSensitive: false);

  bool get isImage => _imageUrl.hasMatch(url);

  factory Attachment.fromJson(Map<String, dynamic> json) => Attachment(
    url: json['url'] as String,
    name: json['name'] as String? ?? 'archivo',
    size: json['size'] as int? ?? 0,
    width: json['width'] as int?,
    height: json['height'] as int?,
  );
}

class Message {
  Message({
    required this.id,
    required this.channel,
    required this.authorId,
    required this.content,
    required this.attachment,
    required this.createdAt,
    required this.editedAt,
  });

  final int id;
  final String channel;
  final int authorId;
  final String content;
  final Attachment? attachment;
  final int createdAt;
  final int? editedAt;

  factory Message.fromJson(Map<String, dynamic> json) => Message(
    id: json['id'] as int,
    channel: json['channel'] as String,
    authorId: json['authorId'] as int,
    content: json['content'] as String? ?? '',
    attachment: json['attachment'] == null ? null : Attachment.fromJson(json['attachment'] as Map<String, dynamic>),
    createdAt: json['createdAt'] as int,
    editedAt: json['editedAt'] as int?,
  );
}

/// Conversation key for a direct message, as the API builds it: `d:<lower id>:<higher id>`.
String directKey(int a, int b) => a < b ? 'd:$a:$b' : 'd:$b:$a';
