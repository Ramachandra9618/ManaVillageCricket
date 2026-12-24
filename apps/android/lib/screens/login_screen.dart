import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../api/repositories.dart';
import '../state/session.dart';
import '../widgets/common.dart';

enum _Mode { pin, signUp, forgot, otp }

/// Everyday login is mobile number + PIN. An OTP is used to sign up and to reset a forgotten PIN;
/// after the OTP the router asks the user to create (or choose a new) PIN.
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _phone = TextEditingController();
  final _pin = TextEditingController();
  final _form = GlobalKey<FormState>();
  _Mode _mode = _Mode.pin;
  bool _busy = false;
  bool _locked = false;
  String? _error;

  @override
  void dispose() {
    _phone.dispose();
    _pin.dispose();
    super.dispose();
  }

  void _switchTo(_Mode mode) {
    setState(() {
      _mode = mode;
      _error = null;
      _locked = false;
      _pin.clear();
    });
  }

  Future<void> _logIn() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
      _locked = false;
    });
    try {
      await context.read<AuthRepository>().loginWithPin(_phone.text, _pin.text);
      if (!mounted) return;
      await context.read<SessionController>().completeLogin(); // router redirects
    } catch (e) {
      setState(() {
        _error = errorText(e);
        _locked = e is ApiException && e.code == 'PIN_LOCKED';
        _pin.clear();
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _send() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final sent = await context.read<AuthRepository>().sendOtp(_phone.text);
      if (!mounted) return;
      context.push('/otp', extra: {'phone': sent.phone, 'devOtp': sent.devOtp, 'resendAfter': sent.resendAfterSeconds, 'forgot': _mode == _Mode.forgot});
    } catch (e) {
      setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final pinMode = _mode == _Mode.pin;
    final title = switch (_mode) { _Mode.pin => 'Log in', _Mode.signUp => 'Sign up', _Mode.forgot => 'Reset your PIN', _Mode.otp => 'Log in with OTP' };
    final hint = switch (_mode) {
      _Mode.pin => 'Log in with your mobile number and 4-digit PIN.',
      _Mode.signUp => "We'll send a 6-digit code by SMS to verify your number. Then you'll create a 4-digit PIN for logging in.",
      _Mode.forgot => "We'll send a 6-digit code by SMS. After verifying, you'll choose a new PIN.",
      _Mode.otp => "We'll send a 6-digit code by SMS.",
    };
    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            const Icon(Icons.sports_cricket, size: 56),
            const SizedBox(height: 12),
            Text('Enter your mobile number', style: Theme.of(context).textTheme.titleLarge, textAlign: TextAlign.center),
            const SizedBox(height: 8),
            Text(hint, textAlign: TextAlign.center),
            const SizedBox(height: 24),
            Form(
              key: _form,
              child: Column(
                children: [
                  TextFormField(
                    key: const Key('phoneField'),
                    controller: _phone,
                    keyboardType: TextInputType.phone,
                    autofillHints: const [AutofillHints.telephoneNumber],
                    decoration: const InputDecoration(labelText: 'Mobile number', prefixText: '+91 ', helperText: 'Include the country code for numbers outside India'),
                    validator: (v) {
                      final digits = (v ?? '').replaceAll(RegExp(r'\D'), '');
                      return digits.length < 10 ? 'Enter a valid mobile number' : null;
                    },
                    onFieldSubmitted: (_) => pinMode ? null : _send(),
                  ),
                  if (pinMode) ...[
                    const SizedBox(height: 16),
                    TextFormField(
                      key: const Key('pinField'),
                      controller: _pin,
                      obscureText: true,
                      keyboardType: TextInputType.number,
                      maxLength: 4,
                      autofillHints: const [AutofillHints.password],
                      inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                      decoration: const InputDecoration(labelText: '4-digit PIN', counterText: ''),
                      validator: (v) => (v ?? '').length != 4 ? 'Enter your 4-digit PIN' : null,
                      onFieldSubmitted: (_) => _logIn(),
                    ),
                  ],
                ],
              ),
            ),
            ErrorBanner(_error),
            if (_locked)
              OutlinedButton.icon(
                key: const Key('useOtpButton'),
                icon: const Icon(Icons.sms_outlined),
                label: const Text('Log in with OTP instead'),
                onPressed: () => _switchTo(_Mode.otp),
              ),
            const SizedBox(height: 16),
            if (pinMode) ...[
              FilledButton(onPressed: _busy ? null : _logIn, child: Text(_busy ? 'Logging in…' : 'Log in')),
              const SizedBox(height: 8),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  TextButton(onPressed: () => _switchTo(_Mode.forgot), child: const Text('Forgot PIN?')),
                  Flexible(child: TextButton(onPressed: () => _switchTo(_Mode.signUp), child: const Text('New here? Sign up with OTP'))),
                ],
              ),
            ] else ...[
              FilledButton(onPressed: _busy ? null : _send, child: Text(_busy ? 'Sending…' : 'Send code')),
              const SizedBox(height: 8),
              TextButton(onPressed: () => _switchTo(_Mode.pin), child: const Text('Already have a PIN? Log in')),
            ],
            const SizedBox(height: 4),
            TextButton(onPressed: () => context.push('/villages'), child: const Text('Browse villages without logging in')),
          ],
        ),
      ),
    );
  }
}
