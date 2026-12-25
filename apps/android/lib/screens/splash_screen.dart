import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../state/session.dart';
import '../theme.dart';

class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> {
  @override
  void initState() {
    super.initState();
    // The router redirects once the session status is known.
    WidgetsBinding.instance.addPostFrameCallback((_) => context.read<SessionController>().restore());
  }

  @override
  Widget build(BuildContext context) {
    return const Scaffold(
      body: PitchBanner(
        child: SizedBox.expand(
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              BallLogo(size: 84),
              SizedBox(height: 20),
              Text('Mana Village Cricket', style: TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: Colors.white, letterSpacing: -0.4)),
              SizedBox(height: 4),
              Text('EVERY VILLAGE. EVERY MATCH.', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 1.4, color: Brand.onPitchMuted)),
              SizedBox(height: 32),
              SizedBox(width: 26, height: 26, child: CircularProgressIndicator(color: Brand.highlight, strokeWidth: 3)),
            ],
          ),
        ),
      ),
    );
  }
}
