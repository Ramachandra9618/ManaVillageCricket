import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../api/repositories.dart';
import '../state/session.dart';
import '../widgets/common.dart';

class OtpScreen extends StatefulWidget {
  final String phone;
  final String? devOtp;
  final int resendAfter;

  /// "Forgot PIN": after verifying, the user chooses a new PIN.
  final bool forgot;
  const OtpScreen({super.key, required this.phone, this.devOtp, this.resendAfter = 30, this.forgot = false});

  @override
  State<OtpScreen> createState() => _OtpScreenState();
}

class _OtpScreenState extends State<OtpScreen> {
  final _code = TextEditingController();
  Timer? _timer;
  late int _cooldown = widget.resendAfter;
  String? _devOtp;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _devOtp = widget.devOtp;
    _startTimer();
  }

  void _startTimer() {
    _timer?.cancel();
    _timer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (_cooldown <= 0) return t.cancel();
      setState(() => _cooldown--);
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _code.dispose();
    super.dispose();
  }

  Future<void> _verify() async {
    if (_code.text.length != 6) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await context.read<AuthRepository>().verifyOtp(widget.phone, _code.text);
      if (!mounted) return;
      // The router continues: create/choose a PIN if needed, then profile completion or home.
      await context.read<SessionController>().completeLogin(resetPin: widget.forgot);
    } catch (e) {
      setState(() {
        _error = errorText(e);
        _code.clear();
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _resend() async {
    setState(() => _error = null);
    try {
      final sent = await context.read<AuthRepository>().sendOtp(widget.phone);
      setState(() {
        _devOtp = sent.devOtp;
        _cooldown = sent.resendAfterSeconds;
      });
      _startTimer();
    } on ApiException catch (e) {
      setState(() => _error = e.userMessage);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(widget.forgot ? 'Reset your PIN' : 'Verify your number')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Text('Enter the code sent to ${widget.phone}', style: Theme.of(context).textTheme.titleMedium),
            if (_devOtp != null) InfoBanner('Development mode: your code is $_devOtp'),
            const SizedBox(height: 16),
            TextField(
              key: const Key('otpField'),
              controller: _code,
              keyboardType: TextInputType.number,
              maxLength: 6,
              autofillHints: const [AutofillHints.oneTimeCode],
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 28, letterSpacing: 12),
              decoration: const InputDecoration(counterText: '', hintText: '••••••'),
              onChanged: (v) {
                setState(() {});
                if (v.length == 6) _verify();
              },
            ),
            ErrorBanner(_error),
            const SizedBox(height: 16),
            FilledButton(onPressed: _busy || _code.text.length != 6 ? null : _verify, child: Text(_busy ? 'Verifying…' : 'Verify and continue')),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: _cooldown > 0 ? null : _resend,
              child: Text(_cooldown > 0 ? 'Resend code in ${_cooldown}s' : 'Resend code'),
            ),
          ],
        ),
      ),
    );
  }
}
