import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import 'models.dart';

const cookieName = 'charla_session';

class ApiException implements Exception {
  ApiException(this.message, [this.status]);

  final String message;
  final int? status;

  bool get unauthorized => status == 401;

  @override
  String toString() => message;
}

/// The LAN server uses a self-signed certificate. Trust it only for the server the user configured.
class LanCertificateOverrides extends HttpOverrides {
  String? trustedHost;

  @override
  HttpClient createHttpClient(SecurityContext? context) {
    return super.createHttpClient(context)
      ..badCertificateCallback = (cert, host, port) => trustedHost != null && host == trustedHost;
  }
}

final certificateOverrides = LanCertificateOverrides();

class Api {
  Api(String baseUrl, {this.token}) : baseUri = Uri.parse(baseUrl.replaceAll(RegExp(r'/+$'), '')) {
    certificateOverrides.trustedHost = baseUri.host;
  }

  final Uri baseUri;
  String? token;
  final http.Client _http = http.Client();

  Map<String, String> get authHeaders => token == null ? {} : {'Cookie': '$cookieName=$token'};

  Uri url(String path, [Map<String, String>? query]) =>
      baseUri.replace(path: '${baseUri.path}$path', queryParameters: query);

  /// Absolute URL for paths the API returns, such as `/uploads/<file>`.
  String resolve(String path) => path.startsWith('http') ? path : '$baseUri$path';

  Uri get socketUri => baseUri.replace(scheme: baseUri.scheme == 'https' ? 'wss' : 'ws', path: '${baseUri.path}/ws');

  Future<User> login(String username, String password) => _authenticate('/api/login', username, password);

  Future<User> register(String username, String password) => _authenticate('/api/register', username, password);

  Future<User> _authenticate(String path, String username, String password) async {
    final response = await _send(
      () => _http.post(
        url(path),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'username': username.trim(), 'password': password}),
      ),
    );
    final cookie = RegExp('$cookieName=([^;]+)').firstMatch(response.headers['set-cookie'] ?? '');
    if (cookie == null) throw ApiException('El servidor no devolvió una sesión.');
    token = cookie.group(1);
    return User.fromJson(_json(response)['user'] as Map<String, dynamic>);
  }

  Future<void> logout() async {
    try {
      await _send(() => _http.post(url('/api/logout'), headers: authHeaders));
    } catch (_) {
      // The session is dropped locally even if the server cannot be reached.
    }
    token = null;
  }

  Future<User> me() async {
    final response = await _send(() => _http.get(url('/api/me'), headers: authHeaders));
    return User.fromJson(_json(response)['user'] as Map<String, dynamic>);
  }

  Future<({List<Message> messages, bool hasMore})> messages(String channel, {int? before}) async {
    final response = await _send(
      () => _http.get(
        url('/api/messages', {'channel': channel, if (before != null) 'before': '$before'}),
        headers: authHeaders,
      ),
    );
    final body = _json(response);
    final list = (body['messages'] as List<dynamic>).map((m) => Message.fromJson(m as Map<String, dynamic>)).toList();
    return (messages: list, hasMore: body['hasMore'] as bool? ?? false);
  }

  Future<Message> send(String channel, {String content = '', Map<String, dynamic>? attachment, String? nonce}) async {
    final response = await _send(
      () => _http.post(
        url('/api/messages'),
        headers: {...authHeaders, 'Content-Type': 'application/json'},
        body: jsonEncode({'channel': channel, 'content': content, 'attachment': ?attachment, 'nonce': ?nonce}),
      ),
    );
    return Message.fromJson(_json(response)['message'] as Map<String, dynamic>);
  }

  /// Uploads a file and returns the attachment payload for [send].
  Future<Map<String, dynamic>> upload(File file, String name, String contentType, {int? width, int? height}) async {
    final bytes = await file.readAsBytes();
    final response = await _send(
      () => _http.post(
        url('/api/upload', {'name': name}),
        headers: {...authHeaders, 'Content-Type': contentType},
        body: bytes,
      ),
    );
    final body = _json(response);
    return {'file': body['file'], 'name': name, 'size': body['size'], 'width': width, 'height': height};
  }

  Future<http.Response> download(String path) => _send(() => _http.get(Uri.parse(resolve(path)), headers: authHeaders));

  /// Streams a large file (such as an update APK) to disk, reporting progress; no overall timeout.
  Future<void> downloadTo(String path, File file, void Function(int received, int total) onProgress) async {
    final request = http.Request('GET', Uri.parse(resolve(path)))..headers.addAll(authHeaders);
    final http.StreamedResponse response;
    try {
      response = await _http.send(request).timeout(const Duration(seconds: 30));
    } on Exception {
      throw ApiException('No se puede conectar con el servidor.');
    }
    if (response.statusCode >= 400) throw ApiException('Error ${response.statusCode}', response.statusCode);
    final total = response.contentLength ?? 0;
    final sink = file.openWrite();
    var received = 0;
    try {
      await for (final chunk in response.stream.timeout(const Duration(seconds: 30))) {
        sink.add(chunk);
        received += chunk.length;
        onProgress(received, total);
      }
    } on Exception {
      throw ApiException('La descarga se interrumpió.');
    } finally {
      await sink.close();
    }
  }

  Future<http.Response> _send(Future<http.Response> Function() request) async {
    final http.Response response;
    try {
      response = await request().timeout(const Duration(seconds: 30));
    } on SocketException {
      throw ApiException('No se puede conectar con el servidor.');
    } on HandshakeException {
      throw ApiException('No se pudo establecer una conexión segura con el servidor.');
    } on Exception {
      throw ApiException('El servidor no responde.');
    }
    if (response.statusCode >= 400) {
      String message = 'Error ${response.statusCode}';
      try {
        message = (jsonDecode(utf8.decode(response.bodyBytes)) as Map<String, dynamic>)['error'] as String? ?? message;
      } catch (_) {}
      throw ApiException(message, response.statusCode);
    }
    return response;
  }

  Map<String, dynamic> _json(http.Response response) =>
      jsonDecode(utf8.decode(response.bodyBytes)) as Map<String, dynamic>;
}
