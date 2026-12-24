import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../api/models.dart';
import '../api/repositories.dart';
import '../state/session.dart';
import '../widgets/common.dart';

/// Dropdown value meaning "no value" (no batting style given / does not bowl).
const _none = '';

/// Adds a player to a village's player list ([villageId]), registers yourself ([self]),
/// or edits an existing player ([playerId]).
class PlayerFormScreen extends StatefulWidget {
  final String? villageId;
  final bool self;
  final String? playerId;
  const PlayerFormScreen({super.key, this.villageId, this.self = false, this.playerId}) : assert(villageId != null || playerId != null);

  @override
  State<PlayerFormScreen> createState() => _PlayerFormScreenState();
}

class _PlayerFormScreenState extends State<PlayerFormScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _jersey = TextEditingController();
  String _role = 'BATTER';
  String _batting = _none;
  String _bowling = _none;
  String? _dob;

  PlayerDetail? _existing;
  bool _loading = false;
  bool _busy = false;
  String? _error;
  List<PlayerDuplicateCandidate>? _candidates;
  bool _confirmed = false;
  PlayerAlreadyExists? _alreadyExists;

  bool get _editing => widget.playerId != null;

  @override
  void initState() {
    super.initState();
    _name.addListener(_identityChanged);
    if (_editing) _loadPlayer();
  }

  @override
  void dispose() {
    _name.dispose();
    _jersey.dispose();
    super.dispose();
  }

  Future<void> _loadPlayer() async {
    setState(() => _loading = true);
    try {
      final p = await context.read<PlayerRepository>().get(widget.playerId!);
      if (!mounted) return;
      setState(() {
        _existing = p;
        _name.text = p.displayName;
        _role = p.primaryRole;
        _batting = p.battingStyle ?? _none;
        _bowling = p.bowlingStyle ?? _none;
        _jersey.text = p.jerseyNumber?.toString() ?? '';
        _dob = p.dateOfBirth;
        _candidates = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  /// A changed name or date of birth needs a fresh duplicate check.
  void _identityChanged() {
    if (_candidates != null) {
      setState(() {
        _candidates = null;
        _confirmed = false;
      });
    }
  }

  PlayerInput _input() => PlayerInput(
        self: widget.self && !_editing,
        displayName: widget.self && !_editing ? null : _name.text,
        primaryRole: _role,
        battingStyle: _batting == _none ? null : _batting,
        bowlingStyle: _bowling == _none ? null : _bowling,
        jerseyNumber: int.tryParse(_jersey.text.trim()),
        dateOfBirth: _dob,
      );

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (_editing) {
        final p = await context.read<PlayerRepository>().update(widget.playerId!, _input(), includeDateOfBirth: _existing?.dateOfBirthVisible ?? false);
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Player updated')));
        context.pop(p);
        return;
      }
      final result = await context.read<PlayerRepository>().create(widget.villageId!, _input(), confirmNotDuplicate: _candidates != null && _confirmed);
      if (!mounted) return;
      switch (result) {
        case PlayerCreated(:final player):
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(widget.self ? 'You are now registered as a player.' : '${player.displayName} added to the player list.')));
          context.pushReplacement('/players/${player.id}');
        case PlayerPossibleDuplicates(:final candidates):
          setState(() {
            _candidates = candidates;
            _confirmed = false;
          });
        case PlayerAlreadyExists():
          setState(() => _alreadyExists = result);
      }
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _pickDob() async {
    final now = DateTime.now();
    final initial = DateTime.tryParse(_dob ?? '') ?? DateTime(now.year - 20, 1, 1);
    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime(now.year - 100),
      lastDate: now,
      helpText: 'Date of birth',
    );
    if (picked != null) {
      setState(() => _dob = '${picked.year.toString().padLeft(4, '0')}-${picked.month.toString().padLeft(2, '0')}-${picked.day.toString().padLeft(2, '0')}');
      _identityChanged();
    }
  }

  String get _title {
    if (_editing) return 'Edit player';
    return widget.self ? 'Register as a player' : 'Add a player';
  }

  @override
  Widget build(BuildContext context) {
    if (_alreadyExists != null) return _alreadyExistsView(_alreadyExists!);
    if (_editing && _existing == null) {
      return Scaffold(appBar: AppBar(title: Text(_title)), body: Center(child: _loading ? const CircularProgressIndicator() : ErrorBanner(_error)));
    }
    final myName = context.watch<SessionController>().me?.user.fullName;
    final selfCreate = widget.self && !_editing;
    final dobEditable = !_editing || (_existing?.dateOfBirthVisible ?? false);

    return Scaffold(
      appBar: AppBar(title: Text(_title)),
      body: SafeArea(
        child: Form(
          key: _form,
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              if (!_editing)
                Text(selfCreate
                    ? 'Your player profile is shared by all teams of this village. Each person has one profile per village.'
                    : 'Players are registered once in the village player list and can then play for any of its teams.'),
              const SizedBox(height: 16),
              if (selfCreate)
                Card(
                  child: ListTile(
                    leading: const Icon(Icons.person),
                    title: Text(myName ?? 'Your profile name'),
                    subtitle: const Text('Your name comes from your profile'),
                  ),
                )
              else
                TextFormField(
                  key: const Key('playerName'),
                  controller: _name,
                  decoration: const InputDecoration(labelText: 'Player name *'),
                  textCapitalization: TextCapitalization.words,
                  maxLength: 100,
                  validator: (v) {
                    final s = (v ?? '').trim();
                    if (s.length < 2) return 'Enter the player\'s name';
                    if (!RegExp(r"^[\p{L}\p{M}][\p{L}\p{M} .'-]*$", unicode: true).hasMatch(s)) return "Use letters, spaces and . ' - only";
                    return null;
                  },
                ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                key: const Key('playerRole'),
                initialValue: _role,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Role *'),
                items: playerRoles.map((r) => DropdownMenuItem(value: r, child: Text(roleLabel(r)))).toList(),
                onChanged: (v) => setState(() => _role = v ?? 'BATTER'),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                key: const Key('playerBatting'),
                initialValue: _batting,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Batting'),
                items: [
                  const DropdownMenuItem(value: _none, child: Text('Not specified')),
                  ...battingStyles.map((s) => DropdownMenuItem(value: s, child: Text(battingLabel(s)))),
                ],
                onChanged: (v) => setState(() => _batting = v ?? _none),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                key: const Key('playerBowling'),
                initialValue: _bowling,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Bowling'),
                items: [
                  const DropdownMenuItem(value: _none, child: Text("Doesn't bowl")),
                  ...bowlingStyles.map((s) => DropdownMenuItem(value: s, child: Text(bowlingLabel(s)))),
                ],
                onChanged: (v) => setState(() => _bowling = v ?? _none),
              ),
              const SizedBox(height: 12),
              TextFormField(
                key: const Key('playerJersey'),
                controller: _jersey,
                keyboardType: TextInputType.number,
                maxLength: 3,
                decoration: const InputDecoration(labelText: 'Jersey number', counterText: '', helperText: 'Optional, 0–999'),
                validator: (v) {
                  final s = (v ?? '').trim();
                  if (s.isEmpty) return null;
                  final n = int.tryParse(s);
                  return n == null || n < 0 || n > 999 ? 'Enter a number from 0 to 999' : null;
                },
              ),
              const SizedBox(height: 12),
              if (dobEditable)
                InputDecorator(
                  key: const Key('playerDob'),
                  decoration: InputDecoration(
                    labelText: 'Date of birth',
                    helperText: 'Optional. Only village admins and the player can see it.',
                    helperMaxLines: 2,
                    suffixIcon: _dob == null
                        ? const Icon(Icons.calendar_today)
                        : IconButton(
                            tooltip: 'Clear date of birth',
                            icon: const Icon(Icons.clear),
                            onPressed: () {
                              setState(() => _dob = null);
                              _identityChanged();
                            },
                          ),
                  ),
                  child: InkWell(
                    onTap: _pickDob,
                    child: Text(_dob == null ? 'Not given' : formatDate(DateTime.tryParse(_dob!))),
                  ),
                ),
              if (_candidates != null) _candidateList(),
              ErrorBanner(_error),
              const SizedBox(height: 12),
              FilledButton(
                key: const Key('savePlayerButton'),
                onPressed: _busy || (_candidates != null && !_confirmed) ? null : _submit,
                child: Text(_busy
                    ? 'Saving…'
                    : _editing
                        ? 'Save changes'
                        : _candidates != null
                            ? 'Add as a new player'
                            : (selfCreate ? 'Register me' : 'Add player')),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _candidateList() {
    return Column(
      key: const Key('possiblePlayerDuplicates'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SizedBox(height: 12),
        const InfoBanner('Is this player already in the list? Players with similar names are registered in this village. Please check them first.', warning: true),
        ..._candidates!.map((c) => Card(
              child: ListTile(
                title: Text(c.displayName),
                subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('${roleLabel(c.primaryRole)}${c.isLinked ? ' · Has an account' : ''}${c.status == 'INACTIVE' ? ' · Inactive' : ''}'),
                  Wrap(spacing: 4, children: c.reasons.map((r) => StatusChip(playerDuplicateReasonLabels[r] ?? r)).toList()),
                ]),
                trailing: TextButton(onPressed: () => context.push('/players/${c.playerId}'), child: const Text('View')),
              ),
            )),
        CheckboxListTile(
          key: const Key('confirmNotDuplicatePlayer'),
          contentPadding: EdgeInsets.zero,
          value: _confirmed,
          onChanged: (v) => setState(() => _confirmed = v ?? false),
          title: const Text('None of these is the same person'),
          controlAffinity: ListTileControlAffinity.leading,
        ),
      ],
    );
  }

  Widget _alreadyExistsView(PlayerAlreadyExists r) {
    return Scaffold(
      appBar: AppBar(title: Text(_title), leading: BackButton(onPressed: () => setState(() => _alreadyExists = null))),
      body: ListView(
        key: const Key('playerExists'),
        padding: const EdgeInsets.all(16),
        children: [
          InfoBanner('${r.message}. Each person has one player profile per village.'),
          if (r.existingPlayerId != null)
            FilledButton.icon(
              icon: const Icon(Icons.person),
              label: const Text('Open my player profile'),
              onPressed: () => context.pushReplacement('/players/${r.existingPlayerId}'),
            ),
        ],
      ),
    );
  }
}
