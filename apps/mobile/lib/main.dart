import 'dart:async';
import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'app_state.dart';
import 'calls/call_screen.dart';
import 'calls/incoming_call_screen.dart';
import 'screens/home_screen.dart';
import 'screens/login_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  HttpOverrides.global = certificateOverrides;
  final state = AppState(await SharedPreferences.getInstance());
  runApp(CharlaApp(state: state));
  state.resume();
}

class CharlaApp extends StatefulWidget {
  const CharlaApp({super.key, required this.state});

  final AppState state;

  @override
  State<CharlaApp> createState() => _CharlaAppState();
}

class _CharlaAppState extends State<CharlaApp> with WidgetsBindingObserver {
  final _navigator = GlobalKey<NavigatorState>();
  final _messenger = GlobalKey<ScaffoldMessengerState>();
  StreamSubscription<String>? _notices;
  int _promptedBuild = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    widget.state.addListener(_onState);
    widget.state.updates.addListener(_onUpdate);
    _notices = widget.state.notices.stream.listen(
      (message) => _messenger.currentState?.showSnackBar(SnackBar(content: Text(message))),
    );
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.state.removeListener(_onState);
    widget.state.updates.removeListener(_onUpdate);
    _notices?.cancel();
    super.dispose();
  }

  /// Shows the ringing screen over whatever is open when a call comes in.
  void _onState() {
    final ring = widget.state.ringing;
    if (ring == null || IncomingCallScreen.visible) return;
    _navigator.currentState?.push(
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (_) => IncomingCallScreen(state: widget.state, ring: ring),
      ),
    );
  }

  /// Asks once per new build whether to install it; the banner on the home screen stays as a reminder.
  void _onUpdate() {
    final updates = widget.state.updates;
    final update = updates.available;
    final context = _navigator.currentContext;
    if (update == null || update.build <= _promptedBuild || context == null) return;
    _promptedBuild = update.build;
    showDialog<void>(
      context: context,
      builder: (dialog) => AlertDialog(
        icon: const Icon(Icons.system_update),
        title: const Text('Nueva versión disponible'),
        content: Text(
          'Charla ${update.label} está lista (tienes ${updates.installedVersion}+${updates.installedBuild}). '
          '¿Quieres instalarla ahora?',
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dialog), child: const Text('Más tarde')),
          FilledButton(
            onPressed: () {
              Navigator.pop(dialog);
              updates.install();
            },
            child: const Text('Actualizar'),
          ),
        ],
      ),
    );
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState lifecycle) {
    // Android may drop the socket while the app is in the background.
    if (lifecycle == AppLifecycleState.resumed) widget.state.connect();
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      navigatorKey: _navigator,
      scaffoldMessengerKey: _messenger,
      title: 'Charla',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF5865F2), brightness: Brightness.dark),
        scaffoldBackgroundColor: const Color(0xFF313338),
        useMaterial3: true,
      ),
      builder: (context, child) => _ActiveCallBar(state: widget.state, navigator: _navigator, child: child!),
      home: ListenableBuilder(
        listenable: widget.state,
        builder: (context, _) {
          if (widget.state.banned) return const BannedScreen();
          return widget.state.signedIn ? HomeScreen(state: widget.state) : LoginScreen(state: widget.state);
        },
      ),
    );
  }
}

class BannedScreen extends StatelessWidget {
  const BannedScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return const Scaffold(
      body: Center(
        child: Padding(
          padding: EdgeInsets.all(32),
          child: Text(
            'Un administrador ha bloqueado tu acceso.',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 18),
          ),
        ),
      ),
    );
  }
}

/// A strip above every screen while a call is running and its screen is closed, to go back to it.
class _ActiveCallBar extends StatelessWidget {
  const _ActiveCallBar({required this.state, required this.navigator, required this.child});

  final AppState state;
  final GlobalKey<NavigatorState> navigator;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Listenable.merge([state, state.call]),
      builder: (context, _) {
        final room = state.call.room;
        if (room == null || CallScreen.visible) return child;
        return Column(
          children: [
            Material(
              color: const Color(0xFF23A55A),
              child: InkWell(
                onTap: () {
                  final nav = navigator.currentState;
                  if (nav != null) CallScreen.open(nav.context, state);
                },
                child: SafeArea(
                  bottom: false,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                    child: Row(
                      children: [
                        const Icon(Icons.call, color: Colors.white, size: 18),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'En llamada · ${state.titleFor(room)}',
                            style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        const Text('Volver', style: TextStyle(color: Colors.white)),
                      ],
                    ),
                  ),
                ),
              ),
            ),
            Expanded(
              child: MediaQuery.removePadding(context: context, removeTop: true, child: child),
            ),
          ],
        );
      },
    );
  }
}
