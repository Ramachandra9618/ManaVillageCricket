import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../state/session.dart';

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
    final scheme = Theme.of(context).colorScheme;
    return Scaffold(
      backgroundColor: scheme.primary,
      body: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.sports_cricket, size: 72, color: scheme.onPrimary),
            const SizedBox(height: 16),
            Text('Mana Village Cricket', style: Theme.of(context).textTheme.headlineSmall?.copyWith(color: scheme.onPrimary, fontWeight: FontWeight.bold)),
            const SizedBox(height: 24),
            CircularProgressIndicator(color: scheme.onPrimary),
          ],
        ),
      ),
    );
  }
}
