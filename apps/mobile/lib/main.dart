import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'app_state.dart';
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
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState lifecycle) {
    // Android may drop the socket while the app is in the background.
    if (lifecycle == AppLifecycleState.resumed) widget.state.connect();
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Charla',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF5865F2), brightness: Brightness.dark),
        scaffoldBackgroundColor: const Color(0xFF313338),
        useMaterial3: true,
      ),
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
