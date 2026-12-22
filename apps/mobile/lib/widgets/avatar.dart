import 'package:material_ui/material_ui.dart';

import '../app_state.dart';
import '../models.dart';

Color parseColor(String hex, [Color fallback = const Color(0xFF5865F2)]) {
  final value = int.tryParse(hex.replaceFirst('#', ''), radix: 16);
  return value == null ? fallback : Color(0xFF000000 | value);
}

class Avatar extends StatelessWidget {
  const Avatar({super.key, required this.user, required this.state, this.size = 40, this.online = false});

  final User user;
  final AppState state;
  final double size;
  final bool online;

  @override
  Widget build(BuildContext context) {
    final api = state.api;
    final avatar = user.avatar;
    final initial = user.displayName.isEmpty ? '?' : user.displayName.characters.first.toUpperCase();
    final circle = CircleAvatar(
      radius: size / 2,
      backgroundColor: parseColor(user.avatarColor),
      foregroundImage: avatar != null && api != null
          ? NetworkImage(api.resolve(avatar), headers: api.authHeaders)
          : null,
      child: Text(
        initial,
        style: TextStyle(color: Colors.white, fontSize: size * 0.42),
      ),
    );
    if (!online) return circle;
    return Stack(
      children: [
        circle,
        Positioned(
          right: 0,
          bottom: 0,
          child: Container(
            width: size * 0.3,
            height: size * 0.3,
            decoration: BoxDecoration(
              color: const Color(0xFF23A55A),
              shape: BoxShape.circle,
              border: Border.all(color: Theme.of(context).scaffoldBackgroundColor, width: 2),
            ),
          ),
        ),
      ],
    );
  }
}
