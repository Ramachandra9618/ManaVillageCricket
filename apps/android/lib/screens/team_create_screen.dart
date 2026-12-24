import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../api/repositories.dart';
import '../widgets/common.dart';

/// Creates a team in a village. The creator becomes the team owner.
class TeamCreateScreen extends StatefulWidget {
  final String villageId;
  const TeamCreateScreen({super.key, required this.villageId});

  @override
  State<TeamCreateScreen> createState() => _TeamCreateScreenState();
}

class _TeamCreateScreenState extends State<TeamCreateScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _desc = TextEditingController();
  bool _busy = false;
  String? _error;
  String? _nameError;

  @override
  void dispose() {
    _name.dispose();
    _desc.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() => _nameError = null);
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final team = await context.read<TeamRepository>().create(widget.villageId, name: _name.text, description: _desc.text);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Team "${team.name}" created. You are its owner.')));
      context.pushReplacement('/teams/${team.id}');
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        if (e.code == 'TEAM_NAME_TAKEN') {
          _nameError = e.message;
        } else {
          _error = errorText(e);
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
    return Scaffold(
      appBar: AppBar(title: const Text('Create a team')),
      body: SafeArea(
        child: Form(
          key: _form,
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              const Text('You will be the team owner and can pick its squad from the village player list.'),
              const SizedBox(height: 16),
              TextFormField(
                key: const Key('teamName'),
                controller: _name,
                maxLength: 60,
                textCapitalization: TextCapitalization.words,
                decoration: InputDecoration(labelText: 'Team name *', errorText: _nameError, errorMaxLines: 3),
                onChanged: (_) {
                  if (_nameError != null) setState(() => _nameError = null);
                },
                validator: (v) => (v ?? '').trim().length < 2 ? 'Enter a team name (at least 2 characters)' : null,
              ),
              const SizedBox(height: 12),
              TextFormField(
                key: const Key('teamDescription'),
                controller: _desc,
                maxLines: 3,
                maxLength: 1000,
                decoration: const InputDecoration(labelText: 'About the team'),
              ),
              ErrorBanner(_error),
              const SizedBox(height: 12),
              FilledButton(
                key: const Key('createTeamButton'),
                onPressed: _busy ? null : _submit,
                child: Text(_busy ? 'Creating…' : 'Create team'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
