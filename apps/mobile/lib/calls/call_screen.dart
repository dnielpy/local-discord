import 'package:flutter_webrtc/flutter_webrtc.dart';
import 'package:material_ui/material_ui.dart';

import '../app_state.dart';
import '../widgets/avatar.dart';
import 'call_engine.dart';

/// The call in progress: one tile per participant plus the controls. Closes itself when the call ends.
class CallScreen extends StatefulWidget {
  const CallScreen({super.key, required this.state});

  final AppState state;

  static bool visible = false;

  static Future<void> open(BuildContext context, AppState state) {
    if (visible) return Future.value();
    return Navigator.of(context).push(MaterialPageRoute(builder: (_) => CallScreen(state: state)));
  }

  @override
  State<CallScreen> createState() => _CallScreenState();
}

class _CallScreenState extends State<CallScreen> {
  AppState get state => widget.state;
  CallEngine get call => state.call;

  @override
  void initState() {
    super.initState();
    CallScreen.visible = true;
    call.addListener(_onCall);
  }

  @override
  void dispose() {
    CallScreen.visible = false;
    call.removeListener(_onCall);
    super.dispose();
  }

  void _onCall() {
    if (!call.active && mounted) Navigator.of(context).maybePop();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Listenable.merge([state, call]),
      builder: (context, _) {
        final room = call.room;
        if (room == null) return const Scaffold(backgroundColor: Colors.black);
        final meId = state.me?.id;
        final members = state.membersOf(room);
        final others = members.where((m) => m.userId != meId).toList();
        final tiles = <Widget>[for (final member in others) _remoteTile(member), _localTile()];
        return Scaffold(
          backgroundColor: const Color(0xFF111214),
          appBar: AppBar(
            backgroundColor: Colors.transparent,
            title: Text(state.titleFor(room)),
            leading: IconButton(
              icon: const Icon(Icons.keyboard_arrow_down),
              tooltip: 'Minimizar',
              onPressed: () => Navigator.of(context).maybePop(),
            ),
          ),
          body: SafeArea(
            child: Column(
              children: [
                if (_status(others) case final status?)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Text(status, style: const TextStyle(color: Colors.white70)),
                  ),
                Expanded(child: _grid(tiles)),
                _controls(),
              ],
            ),
          ),
        );
      },
    );
  }

  String? _status(List<VoiceMember> others) {
    if (call.status == CallStatus.connecting) return 'Conectando…';
    final outgoing = state.outgoingTo;
    if (outgoing != null) return 'Llamando a ${state.userById(outgoing).displayName}…';
    if (others.isEmpty) return 'Esperando a que alguien se una';
    return null;
  }

  Widget _grid(List<Widget> tiles) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final columns = tiles.length <= 2 ? 1 : 2;
        final rows = (tiles.length / columns).ceil();
        final height = (constraints.maxHeight - 8 * (rows - 1)) / rows;
        final width = (constraints.maxWidth - 16 - 8 * (columns - 1)) / columns;
        return Padding(
          padding: const EdgeInsets.symmetric(horizontal: 8),
          child: Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [for (final tile in tiles) SizedBox(width: width, height: height, child: tile)],
          ),
        );
      },
    );
  }

  Widget _remoteTile(VoiceMember member) {
    final user = state.userById(member.userId);
    final peer = call.peers[member.userId];
    final showVideo =
        member.video && peer != null && peer.connected && peer.rendererReady && peer.renderer.srcObject != null;
    // Without a direct connection, audio and camera frames arrive through the server relay.
    final relayed = member.video && !showVideo ? call.relayedVideo(member.userId) : null;
    final relaying = call.relayNeeded && !(peer?.connected ?? false);
    return _Tile(
      name: user.displayName,
      muted: member.muted,
      connecting: peer != null && !peer.connected && !relaying,
      child: showVideo
          ? RTCVideoView(peer.renderer, objectFit: RTCVideoViewObjectFit.RTCVideoViewObjectFitCover)
          : relayed != null
          ? Image.memory(relayed, fit: BoxFit.cover, gaplessPlayback: true)
          : Center(
              child: Avatar(user: user, state: state, size: 88),
            ),
    );
  }

  Widget _localTile() {
    final me = state.me;
    return _Tile(
      name: '${me?.displayName ?? ''} (tú)',
      muted: call.muted,
      connecting: false,
      child: call.videoOn
          ? RTCVideoView(
              call.localRenderer,
              mirror: call.frontCamera,
              objectFit: RTCVideoViewObjectFit.RTCVideoViewObjectFitCover,
            )
          : Center(
              child: me == null ? const SizedBox() : Avatar(user: me, state: state, size: 88),
            ),
    );
  }

  Widget _controls() {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceEvenly,
        children: [
          _RoundButton(
            icon: call.muted ? Icons.mic_off : Icons.mic,
            label: call.muted ? 'Activar micro' : 'Silenciar',
            active: call.muted,
            onPressed: call.toggleMute,
          ),
          _RoundButton(
            icon: call.videoOn ? Icons.videocam : Icons.videocam_off,
            label: call.videoOn ? 'Apagar cámara' : 'Encender cámara',
            onPressed: () => call.setVideo(!call.videoOn),
          ),
          if (call.videoOn) _RoundButton(icon: Icons.cameraswitch, label: 'Cambiar cámara', onPressed: call.flipCamera),
          _RoundButton(
            icon: call.speaker ? Icons.volume_up : Icons.phone_in_talk,
            label: call.speaker ? 'Altavoz' : 'Auricular',
            onPressed: () => call.setSpeaker(!call.speaker),
          ),
          _RoundButton(icon: Icons.call_end, label: 'Colgar', color: const Color(0xFFDA373C), onPressed: state.hangUp),
        ],
      ),
    );
  }
}

class _Tile extends StatelessWidget {
  const _Tile({required this.name, required this.muted, required this.connecting, required this.child});

  final String name;
  final bool muted;
  final bool connecting;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(12),
      child: ColoredBox(
        color: const Color(0xFF2B2D31),
        child: Stack(
          fit: StackFit.expand,
          children: [
            child,
            Positioned(
              left: 8,
              bottom: 8,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(color: Colors.black54, borderRadius: BorderRadius.circular(6)),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (muted)
                      const Padding(
                        padding: EdgeInsets.only(right: 4),
                        child: Icon(Icons.mic_off, size: 16, color: Color(0xFFF23F43)),
                      ),
                    Text(name, style: const TextStyle(color: Colors.white)),
                    if (connecting) const Text('  · conectando…', style: TextStyle(color: Colors.white60)),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _RoundButton extends StatelessWidget {
  const _RoundButton({
    required this.icon,
    required this.label,
    required this.onPressed,
    this.color,
    this.active = false,
  });

  final IconData icon;
  final String label;
  final VoidCallback onPressed;
  final Color? color;
  final bool active;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: label,
      child: RawMaterialButton(
        onPressed: onPressed,
        shape: const CircleBorder(),
        constraints: const BoxConstraints.tightFor(width: 56, height: 56),
        fillColor: color ?? (active ? Colors.white : const Color(0xFF2B2D31)),
        child: Icon(icon, color: color != null ? Colors.white : (active ? Colors.black : Colors.white)),
      ),
    );
  }
}
