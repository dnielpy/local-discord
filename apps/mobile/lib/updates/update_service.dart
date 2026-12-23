import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:open_filex/open_filex.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:path_provider/path_provider.dart';

import '../api.dart';
import '../models.dart';

/// Channel where new builds are published (`#/c/5` on the LAN server).
const releaseChannel = 'c:5';

/// Published APKs are named `charla-<version>+<build>.apk`, e.g. `charla-0.2.0+2.apk` (see tool/publish_release.py).
final _apkName = RegExp(r'^charla-(\d+\.\d+\.\d+)\+(\d+)\.apk$');

class AppUpdate {
  AppUpdate({required this.version, required this.build, required this.attachment});

  final String version;
  final int build;
  final Attachment attachment;

  /// Builds can share a version name, so the build number is shown too.
  String get label => '$version+$build';

  static AppUpdate? fromMessage(Message message) {
    final attachment = message.attachment;
    final match = attachment == null ? null : _apkName.firstMatch(attachment.name);
    if (match == null) return null;
    return AppUpdate(version: match.group(1)!, build: int.parse(match.group(2)!), attachment: attachment!);
  }
}

/// Finds newer builds in the release channel and hands them to Android's package installer.
/// Android always asks the user to confirm, and only accepts builds signed with the same release key.
class UpdateService extends ChangeNotifier {
  UpdateService(this._api);

  final Api? Function() _api;

  String installedVersion = '';
  int installedBuild = 0;
  AppUpdate? available;
  double? progress;
  String? error;

  bool get supported => Platform.isAndroid;
  bool get downloading => progress != null;

  Future<void> _loadInstalled() async {
    if (installedBuild > 0) return;
    final info = await PackageInfo.fromPlatform();
    installedVersion = info.version;
    installedBuild = int.tryParse(info.buildNumber) ?? 0;
  }

  /// Looks at the latest page of the release channel; called whenever the socket (re)connects.
  Future<void> check() async {
    final api = _api();
    if (!supported || api == null) return;
    try {
      await _loadInstalled();
      final page = await api.messages(releaseChannel);
      for (final message in page.messages.reversed) {
        if (consider(message)) break;
      }
    } catch (e) {
      debugPrint('update check failed: $e');
    }
  }

  /// Returns true if [message] carries a build newer than the installed one (and newer than any already found).
  bool consider(Message message) {
    if (!supported || message.channel != releaseChannel || installedBuild == 0) return false;
    final update = AppUpdate.fromMessage(message);
    if (update == null || update.build <= installedBuild || update.build <= (available?.build ?? 0)) return false;
    available = update;
    notifyListeners();
    return true;
  }

  Future<void> install() async {
    final update = available;
    final api = _api();
    if (update == null || api == null || downloading) return;
    error = null;
    progress = 0;
    notifyListeners();
    try {
      final dir = await getTemporaryDirectory();
      final file = File('${dir.path}/charla-${update.version}+${update.build}.apk');
      await api.downloadTo(update.attachment.url, file, (received, total) {
        progress = total > 0 ? received / total : null;
        notifyListeners();
      });
      final result = await OpenFilex.open(file.path, type: 'application/vnd.android.package-archive');
      if (result.type != ResultType.done) error = 'No se pudo abrir el instalador: ${result.message}';
    } catch (e) {
      error = e is ApiException ? e.message : 'No se pudo descargar la actualización.';
    } finally {
      progress = null;
      notifyListeners();
    }
  }
}
