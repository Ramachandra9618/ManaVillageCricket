import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../api/repositories.dart';
import '../state/session.dart';
import '../widgets/common.dart';
import 'profile_photo.dart';
import 'set_pin_screen.dart';

/// Profile completion (after first login) and profile/settings screen.
class ProfileScreen extends StatefulWidget {
  final bool welcome;
  const ProfileScreen({super.key, this.welcome = false});

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  final _form = GlobalKey<FormState>();
  late final TextEditingController _name;
  late final TextEditingController _email;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final user = context.read<SessionController>().me?.user;
    _name = TextEditingController(text: user?.fullName ?? '');
    _email = TextEditingController(text: user?.email ?? '');
  }

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await context.read<AuthRepository>().updateProfile(fullName: _name.text, email: _email.text);
      if (!mounted) return;
      final session = context.read<SessionController>();
      await session.reloadMe();
      if (!mounted) return;
      if (widget.welcome) {
        context.go('/home');
      } else {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Profile saved')));
      }
    } catch (e) {
      setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = context.watch<SessionController>();
    final user = session.me?.user;
    return Scaffold(
      appBar: AppBar(title: Text(widget.welcome ? 'Welcome!' : 'Profile & settings'), automaticallyImplyLeading: !widget.welcome),
      body: SafeArea(
        child: Form(
          key: _form,
          child: ListView(
            padding: const EdgeInsets.all(20),
            children: [
              if (widget.welcome) const InfoBanner('Tell us your name. It is shown to village admins and members. Your phone number is never shown to other users.'),
              const SizedBox(height: 8),
              TextFormField(
                key: const Key('nameField'),
                controller: _name,
                textCapitalization: TextCapitalization.words,
                decoration: const InputDecoration(labelText: 'Full name'),
                validator: (v) => (v ?? '').trim().length < 2 ? 'Enter your name' : null,
              ),
              const SizedBox(height: 16),
              TextFormField(
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(labelText: 'Email (optional)'),
                validator: (v) => (v ?? '').isEmpty || RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(v!.trim()) ? null : 'Enter a valid email',
              ),
              if (user != null) ...[
                const SizedBox(height: 16),
                ListTile(contentPadding: EdgeInsets.zero, leading: const Icon(Icons.phone_android), title: const Text('Mobile number'), subtitle: Text(user.phone)),
              ],
              ErrorBanner(_error),
              const SizedBox(height: 8),
              FilledButton(onPressed: _busy ? null : _save, child: Text(_busy ? 'Saving…' : (widget.welcome ? 'Save and continue' : 'Save profile'))),
              if (!widget.welcome) ...[
                const Divider(height: 40),
                Text('Profile photo (optional)', style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 12),
                const ProfilePhotoPicker(),
                const Divider(height: 40),
                ChangePinSection(hasPin: session.pinSet),
                const Divider(height: 40),
                OutlinedButton.icon(
                  icon: const Icon(Icons.logout),
                  label: const Text('Log out'),
                  onPressed: () => session.logout(),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// "Change PIN" (current, new, confirm), or "Create a login PIN" when the account has none.
class ChangePinSection extends StatefulWidget {
  final bool hasPin;
  const ChangePinSection({super.key, required this.hasPin});

  @override
  State<ChangePinSection> createState() => _ChangePinSectionState();
}

class _ChangePinSectionState extends State<ChangePinSection> {
  final _current = TextEditingController();
  final _pin = TextEditingController();
  final _confirm = TextEditingController();
  bool _busy = false;
  String? _error;
  String? _done;

  @override
  void initState() {
    super.initState();
    for (final c in [_current, _pin, _confirm]) {
      c.addListener(() => setState(() {}));
    }
  }

  @override
  void dispose() {
    _current.dispose();
    _pin.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final changing = widget.hasPin;
    if (_pin.text != _confirm.text) {
      setState(() {
        _error = 'The two new PINs do not match';
        _done = null;
      });
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _done = null;
    });
    try {
      await context.read<AuthRepository>().setPin(_pin.text, currentPin: changing ? _current.text : null);
      if (!mounted) return;
      context.read<SessionController>().pinSaved();
      setState(() {
        _done = changing ? 'PIN changed. Your other devices were logged out.' : 'PIN created. Log in with your mobile number and this PIN from now on.';
        for (final c in [_current, _pin, _confirm]) {
          c.clear();
        }
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final hasPin = widget.hasPin;
    final ready = _pin.text.length == 4 && _confirm.text.length == 4 && (!hasPin || _current.text.length == 4);
    return Column(
      key: const Key('changePin'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(hasPin ? 'Change PIN' : 'Create a login PIN', style: Theme.of(context).textTheme.titleMedium),
        const SizedBox(height: 12),
        if (hasPin) ...[
          PinField(key: const Key('currentPinField'), controller: _current, label: 'Current PIN', newPin: false),
          const SizedBox(height: 12),
        ],
        PinField(key: const Key('profileNewPinField'), controller: _pin, label: 'New PIN'),
        const SizedBox(height: 12),
        PinField(key: const Key('profileConfirmPinField'), controller: _confirm, label: 'Confirm new PIN'),
        ErrorBanner(_error),
        if (_done != null) InfoBanner(_done!),
        const SizedBox(height: 8),
        OutlinedButton(
          key: const Key('savePinButton'),
          onPressed: _busy || !ready ? null : _save,
          child: Text(_busy ? 'Saving…' : (hasPin ? 'Change PIN' : 'Create PIN')),
        ),
      ],
    );
  }
}
