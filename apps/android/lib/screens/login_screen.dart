import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../api/repositories.dart';
import '../state/session.dart';
import '../theme.dart';
import '../widgets/common.dart';

enum _Mode { pin, signUp, forgot, otp }

/// Everyday login is mobile number + PIN.
///
/// The server decides how new accounts and forgotten PINs work (GET /auth/options):
/// - "none" (no SMS): sign up with name + PIN directly; a forgotten PIN is reset with a one-time code from a village admin.
/// - "sms": an OTP is used to sign up and to reset a forgotten PIN; after the OTP the router asks for a (new) PIN.
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _phone = TextEditingController();
  final _pin = TextEditingController();
  final _confirm = TextEditingController();
  final _name = TextEditingController();
  final _code = TextEditingController();
  final _form = GlobalKey<FormState>();
  _Mode _mode = _Mode.pin;
  bool _busy = false;
  bool _locked = false;
  String? _error;

  /// Null until GET /auth/options answers; a failure falls back to "sms".
  bool? _noSms;

  @override
  void initState() {
    super.initState();
    _loadOptions();
  }

  Future<void> _loadOptions() async {
    var noSms = false;
    try {
      noSms = await context.read<AuthRepository>().phoneVerification() == 'none';
    } catch (_) {
      // Fall back to the SMS flows.
    }
    if (mounted) setState(() => _noSms = noSms);
  }

  @override
  void dispose() {
    for (final c in [_phone, _pin, _confirm, _name, _code]) {
      c.dispose();
    }
    super.dispose();
  }

  void _switchTo(_Mode mode) {
    setState(() {
      _mode = mode;
      _error = null;
      _locked = false;
      for (final c in [_pin, _confirm, _code]) {
        c.clear();
      }
    });
  }

  /// "none" mode: create the account with a PIN, or set a new PIN with an admin's reset code.
  /// The account is then complete and has a PIN, so the router goes straight home.
  Future<void> _submitWithoutSms() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final auth = context.read<AuthRepository>();
      if (_mode == _Mode.signUp) {
        await auth.signUp(phone: _phone.text, fullName: _name.text, pin: _pin.text);
      } else {
        await auth.resetPinWithCode(phone: _phone.text, code: _code.text, pin: _pin.text);
      }
      if (!mounted) return;
      // A new account is offered an optional photo next; the router redirects.
      await context.read<SessionController>().completeLogin(newAccount: _mode == _Mode.signUp);
    } catch (e) {
      setState(() {
        _error = errorText(e);
        _pin.clear();
        _confirm.clear();
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _pinField(String key, TextEditingController c, String label, String? Function(String?) validator) => TextFormField(
        key: Key(key),
        controller: c,
        obscureText: true,
        keyboardType: TextInputType.number,
        maxLength: 4,
        autofillHints: const [AutofillHints.newPassword],
        inputFormatters: [FilteringTextInputFormatter.digitsOnly],
        decoration: InputDecoration(labelText: label, counterText: ''),
        validator: validator,
      );

  /// Fields below the mobile number for "Create your account" / "Forgot your PIN?" without SMS.
  List<Widget> _noSmsFields() {
    final signUp = _mode == _Mode.signUp;
    return [
      const SizedBox(height: 16),
      if (signUp)
        TextFormField(
          key: const Key('signupNameField'),
          controller: _name,
          textCapitalization: TextCapitalization.words,
          autofillHints: const [AutofillHints.name],
          decoration: const InputDecoration(labelText: 'Full name'),
          validator: (v) => (v ?? '').trim().length < 2 ? 'Enter your full name' : null,
        )
      else
        TextFormField(
          key: const Key('resetCodeField'),
          controller: _code,
          keyboardType: TextInputType.number,
          maxLength: 6,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          decoration: const InputDecoration(labelText: 'Reset code from your admin', counterText: ''),
          validator: (v) => (v ?? '').length != 6 ? 'Enter the 6-digit code' : null,
        ),
      const SizedBox(height: 16),
      _pinField('choosePinField', _pin, signUp ? 'Choose a 4-digit PIN' : 'New 4-digit PIN', (v) => (v ?? '').length != 4 ? 'Enter 4 digits' : null),
      const SizedBox(height: 16),
      _pinField('repeatPinField', _confirm, 'Confirm PIN', (v) => v != _pin.text ? 'The two PINs do not match' : null),
    ];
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
    final noSms = _noSms == true;
    if (noSms && (_mode == _Mode.signUp || _mode == _Mode.forgot)) return _buildWithoutSms(context);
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
            if (pinMode) ...[
              PitchBanner(
                borderRadius: BorderRadius.circular(18),
                padding: const EdgeInsets.fromLTRB(20, 24, 20, 24),
                child: Row(children: [
                  const BallLogo(size: 52),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      const Text('Mana Village Cricket', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Colors.white, letterSpacing: -0.3)),
                      const SizedBox(height: 2),
                      RichText(
                        text: const TextSpan(style: TextStyle(fontSize: 14, color: Brand.onPitchMuted), children: [
                          TextSpan(text: 'Cricket for every '),
                          TextSpan(text: 'village', style: TextStyle(color: Brand.highlight, fontWeight: FontWeight.w800)),
                          TextSpan(text: '.'),
                        ]),
                      ),
                    ]),
                  ),
                ]),
              ),
              const SizedBox(height: 24),
            ],
            Text('Enter your mobile number', style: Theme.of(context).textTheme.titleLarge, textAlign: pinMode ? TextAlign.start : TextAlign.center),
            const SizedBox(height: 6),
            Text(hint, textAlign: pinMode ? TextAlign.start : TextAlign.center, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
            const SizedBox(height: 20),
            Form(
              key: _form,
              child: Column(
                children: [
                  _phoneField(onSubmitted: pinMode ? null : _send),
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
            if (_locked && !noSms)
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
              // The links wait for GET /auth/options so they open the right flow.
              if (_noSms != null)
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    TextButton(onPressed: () => _switchTo(_Mode.forgot), child: const Text('Forgot PIN?')),
                    Flexible(
                      child: TextButton(
                        onPressed: () => _switchTo(_Mode.signUp),
                        child: Text(noSms ? 'New here? Create an account' : 'New here? Sign up with OTP'),
                      ),
                    ),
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

  Widget _phoneField({VoidCallback? onSubmitted}) => TextFormField(
        key: const Key('phoneField'),
        controller: _phone,
        keyboardType: TextInputType.phone,
        autofillHints: const [AutofillHints.telephoneNumber],
        decoration: const InputDecoration(labelText: 'Mobile number', prefixText: '+91 ', helperText: 'Include the country code for numbers outside India'),
        validator: (v) {
          final digits = (v ?? '').replaceAll(RegExp(r'\D'), '');
          return digits.length < 10 ? 'Enter a valid mobile number' : null;
        },
        onFieldSubmitted: (_) => onSubmitted?.call(),
      );

  /// "Create your account" and "Forgot your PIN?" when the server sends no SMS.
  Widget _buildWithoutSms(BuildContext context) {
    final signUp = _mode == _Mode.signUp;
    return Scaffold(
      appBar: AppBar(title: Text(signUp ? 'Create your account' : 'Forgot your PIN?')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            if (signUp)
              const InfoBanner('You will log in with your mobile number and this PIN. Avoid easy PINs like 1111 or 1234.')
            else
              const InfoBanner(
                'Ask your village admin to open your village → Manage → Members and tap Reset PIN next to your name. '
                'They will give you a 6-digit code. Enter it here with a new PIN.',
              ),
            const SizedBox(height: 8),
            Form(key: _form, child: Column(children: [_phoneField(), ..._noSmsFields()])),
            ErrorBanner(_error),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: _busy ? null : _submitWithoutSms,
              child: Text(_busy ? 'Saving…' : (signUp ? 'Create account' : 'Set new PIN')),
            ),
            const SizedBox(height: 8),
            TextButton(onPressed: () => _switchTo(_Mode.pin), child: const Text('Already have a PIN? Log in')),
          ],
        ),
      ),
    );
  }
}
