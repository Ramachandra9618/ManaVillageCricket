import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../api/repositories.dart';
import '../state/session.dart';
import '../widgets/common.dart';

/// An obscured, numeric 4-digit PIN field.
class PinField extends StatelessWidget {
  final TextEditingController controller;
  final String label;
  final bool newPin;
  const PinField({super.key, required this.controller, required this.label, this.newPin = true});

  @override
  Widget build(BuildContext context) {
    return TextField(
      controller: controller,
      obscureText: true,
      keyboardType: TextInputType.number,
      maxLength: 4,
      autofillHints: [newPin ? AutofillHints.newPassword : AutofillHints.password],
      inputFormatters: [FilteringTextInputFormatter.digitsOnly],
      decoration: InputDecoration(labelText: label, counterText: ''),
    );
  }
}

/// Create a login PIN after signing up with an OTP (or when an existing account has none),
/// or choose a new one after "Forgot PIN". The router then continues to profile completion or home.
class SetPinScreen extends StatefulWidget {
  const SetPinScreen({super.key});

  @override
  State<SetPinScreen> createState() => _SetPinScreenState();
}

class _SetPinScreenState extends State<SetPinScreen> {
  final _pin = TextEditingController();
  final _confirm = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    for (final c in [_pin, _confirm]) {
      c.addListener(() => setState(() {}));
    }
  }

  @override
  void dispose() {
    _pin.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_pin.text != _confirm.text) {
      setState(() => _error = 'The two PINs do not match');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await context.read<AuthRepository>().setPin(_pin.text);
      if (!mounted) return;
      context.read<SessionController>().pinSaved(); // router redirects
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = context.watch<SessionController>();
    final reset = session.resettingPin;
    final ready = _pin.text.length == 4 && _confirm.text.length == 4;
    return Scaffold(
      appBar: AppBar(title: Text(reset ? 'Choose a new PIN' : 'Create your login PIN'), automaticallyImplyLeading: false),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            InfoBanner(
              '${reset ? 'Your new PIN replaces the old one, and your other devices are logged out.' : 'From now on you log in with your mobile number and this PIN. No code by SMS needed.'}'
              ' Avoid easy PINs like 1111 or 1234.',
            ),
            const SizedBox(height: 8),
            PinField(key: const Key('newPinField'), controller: _pin, label: 'New 4-digit PIN'),
            const SizedBox(height: 16),
            PinField(key: const Key('confirmPinField'), controller: _confirm, label: 'Confirm PIN'),
            ErrorBanner(_error),
            const SizedBox(height: 8),
            FilledButton(onPressed: _busy || !ready ? null : _save, child: Text(_busy ? 'Saving…' : 'Save PIN')),
            const SizedBox(height: 8),
            if (!reset) TextButton(onPressed: _busy ? null : session.skipPinPrompt, child: const Text('Not now')),
            TextButton(onPressed: _busy ? null : session.logout, child: const Text('Log out')),
          ],
        ),
      ),
    );
  }
}
