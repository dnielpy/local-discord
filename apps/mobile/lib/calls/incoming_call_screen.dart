import 'package:flutter_ringtone_player/flutter_ringtone_player.dart';
import 'package:material_ui/material_ui.dart';

import '../app_state.dart';
import '../widgets/avatar.dart';
import 'call_screen.dart';

/// Full-screen ringing call with the phone's ringtone. Closes itself when the caller hangs up or the ring times out.
class IncomingCallScreen extends StatefulWidget {
  const IncomingCallScreen({super.key, required this.state, required this.ring});

  final AppState state;
  final IncomingCall ring;

  static bool visible = false;

  @override
  State<IncomingCallScreen> createState() => _IncomingCallScreenState();
}

class _IncomingCallScreenState extends State<IncomingCallScreen> {
  final _ringtone = FlutterRingtonePlayer();
  bool _answered = false;

  AppState get state => widget.state;

  @override
  void initState() {
    super.initState();
    IncomingCallScreen.visible = true;
    _ringtone.playRingtone(looping: true);
    state.addListener(_onState);
  }

  @override
  void dispose() {
    IncomingCallScreen.visible = false;
    _ringtone.stop();
    state.removeListener(_onState);
    super.dispose();
  }

  void _onState() {
    if (!_answered && state.ringing != widget.ring && mounted) Navigator.of(context).maybePop();
  }

  Future<void> _accept({required bool audioOnly}) async {
    _answered = true;
    _ringtone.stop();
    final navigator = Navigator.of(context);
    final room = await state.acceptRing(audioOnly: audioOnly);
    if (!mounted) return;
    if (room == null) {
      navigator.maybePop();
      return;
    }
    navigator.pushReplacement(MaterialPageRoute(builder: (_) => CallScreen(state: state)));
  }

  void _decline() {
    _answered = true;
    state.declineRing();
    Navigator.of(context).maybePop();
  }

  @override
  Widget build(BuildContext context) {
    final ring = widget.ring;
    final caller = state.userById(ring.from);
    final group = ring.group == null ? null : state.groups[ring.group];
    final what = ring.video ? 'videollamada' : 'llamada';
    return PopScope(
      canPop: false,
      child: Scaffold(
        backgroundColor: const Color(0xFF111214),
        body: SafeArea(
          child: Column(
            children: [
              const Spacer(),
              Avatar(user: caller, state: state, size: 120),
              const SizedBox(height: 24),
              Text(caller.displayName, style: const TextStyle(fontSize: 28, color: Colors.white)),
              const SizedBox(height: 8),
              Text(
                group == null ? 'Te está llamando · $what' : '$what en ${group.name}',
                style: const TextStyle(color: Colors.white70, fontSize: 16),
              ),
              const Spacer(),
              Padding(
                padding: const EdgeInsets.fromLTRB(32, 0, 32, 48),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceAround,
                  children: [
                    _Action(icon: Icons.call_end, label: 'Rechazar', color: const Color(0xFFDA373C), onTap: _decline),
                    if (ring.video)
                      _Action(
                        icon: Icons.call,
                        label: 'Solo voz',
                        color: const Color(0xFF4E5058),
                        onTap: () => _accept(audioOnly: true),
                      ),
                    _Action(
                      icon: ring.video ? Icons.videocam : Icons.call,
                      label: 'Aceptar',
                      color: const Color(0xFF23A55A),
                      onTap: () => _accept(audioOnly: false),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Action extends StatelessWidget {
  const _Action({required this.icon, required this.label, required this.color, required this.onTap});

  final IconData icon;
  final String label;
  final Color color;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        RawMaterialButton(
          onPressed: onTap,
          shape: const CircleBorder(),
          constraints: const BoxConstraints.tightFor(width: 72, height: 72),
          fillColor: color,
          child: Icon(icon, color: Colors.white, size: 32),
        ),
        const SizedBox(height: 8),
        Text(label, style: const TextStyle(color: Colors.white70)),
      ],
    );
  }
}
