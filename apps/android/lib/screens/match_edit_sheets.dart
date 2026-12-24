import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../api/match_models.dart';
import '../api/models.dart';
import '../api/repositories.dart';
import '../widgets/common.dart';
import '../widgets/match_widgets.dart';
import 'match_create_screen.dart' show oversPresets;

/// Search active teams by name (GET /teams?q=); pops the chosen team.
class TeamSearchSheet extends StatefulWidget {
  final TeamRepository teams;
  final Set<String> excludeIds;
  const TeamSearchSheet({super.key, required this.teams, this.excludeIds = const {}});

  @override
  State<TeamSearchSheet> createState() => _TeamSearchSheetState();
}

class _TeamSearchSheetState extends State<TeamSearchSheet> {
  final _q = TextEditingController();
  Timer? _debounce;
  List<TeamSummary>? _items;
  String? _error;

  @override
  void dispose() {
    _debounce?.cancel();
    _q.dispose();
    super.dispose();
  }

  void _search() {
    _debounce?.cancel();
    final q = _q.text.trim();
    if (q.length < 2) {
      setState(() => _items = null);
      return;
    }
    _debounce = Timer(const Duration(milliseconds: 350), () async {
      try {
        final page = await widget.teams.search(q: q);
        if (mounted && _q.text.trim() == q) {
          setState(() {
            _items = page.items.where((t) => !widget.excludeIds.contains(t.id)).toList();
            _error = null;
          });
        }
      } catch (e) {
        if (mounted) setState(() => _error = errorText(e));
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final items = _items;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SizedBox(
        height: MediaQuery.of(context).size.height * 0.7,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 0), child: Text('Invite another team', style: Theme.of(context).textTheme.titleLarge)),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
            child: TextField(
              key: const Key('teamSearch'),
              controller: _q,
              autofocus: true,
              onChanged: (_) => _search(),
              decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search teams by name'),
            ),
          ),
          if (_error != null) Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: ErrorBanner(_error)),
          Expanded(
            child: items == null
                ? const Center(child: Text('Type at least 2 letters.'))
                : items.isEmpty
                    ? const Center(child: Text('No teams match your search.'))
                    : ListView(
                        children: items
                            .map((t) => ListTile(
                                  key: Key('teamResult-${t.id}'),
                                  leading: const Icon(Icons.groups),
                                  title: Text(t.name),
                                  subtitle: Text(t.villageName),
                                  onTap: () => Navigator.pop(context, t),
                                ))
                            .toList(),
                      ),
          ),
        ]),
      ),
    );
  }
}

/// Edit title, start time, venue, overs, players per side and guests. Pops only the changed fields.
class EditMatchSheet extends StatefulWidget {
  final MatchDetail match;
  const EditMatchSheet({super.key, required this.match});

  @override
  State<EditMatchSheet> createState() => _EditMatchSheetState();
}

class _EditMatchSheetState extends State<EditMatchSheet> {
  final _form = GlobalKey<FormState>();
  late final MatchDetail m = widget.match;
  late final _title = TextEditingController(text: m.title);
  late final _venue = TextEditingController(text: m.venue);
  late final _overs = TextEditingController(text: '${m.overs}');
  late final _players = TextEditingController(text: '${m.playersPerSide}');
  late int _guests = m.maxGuestsPerTeam;
  late DateTime? _when = m.scheduledAt;

  @override
  void dispose() {
    for (final c in [_title, _venue, _overs, _players]) {
      c.dispose();
    }
    super.dispose();
  }

  Map<String, dynamic> get _changes {
    final c = <String, dynamic>{};
    if (_title.text.trim() != m.title && _title.text.trim().isNotEmpty) c['title'] = _title.text.trim();
    if (_when != null && _when != m.scheduledAt) c['scheduledAt'] = _when!.toUtc().toIso8601String();
    if (_venue.text.trim() != m.venue) c['venue'] = _venue.text.trim();
    final overs = int.tryParse(_overs.text.trim());
    if (overs != null && overs != m.overs) c['overs'] = overs;
    final players = int.tryParse(_players.text.trim());
    if (players != null && players != m.playersPerSide) c['playersPerSide'] = players;
    if (_guests != m.maxGuestsPerTeam) c['maxGuestsPerTeam'] = _guests;
    return c;
  }

  /// Changing the terms of an accepted inter-village match re-opens the invitation.
  bool get _reopens {
    final b = m.side('B');
    if (!m.isInterVillage || b.invitation.status != 'ACCEPTED') return false;
    return _changes.keys.any((k) => k != 'title');
  }

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final cur = _when ?? now;
    final d = await showDatePicker(context: context, firstDate: DateTime(now.year, now.month, now.day), lastDate: now.add(const Duration(days: 365)), initialDate: cur.isBefore(now) ? now : cur);
    if (d != null) setState(() => _when = DateTime(d.year, d.month, d.day, cur.hour, cur.minute));
  }

  Future<void> _pickTime() async {
    final cur = _when ?? DateTime.now();
    final t = await showTimePicker(context: context, initialTime: TimeOfDay.fromDateTime(cur));
    if (t != null) setState(() => _when = DateTime(cur.year, cur.month, cur.day, t.hour, t.minute));
  }

  String? _range(String? v, int min, int max, String what) {
    final n = int.tryParse((v ?? '').trim());
    return n == null || n < min || n > max ? '$what must be between $min and $max' : null;
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: Form(
        key: _form,
        onChanged: () => setState(() {}),
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.all(16),
          children: [
            Text('Edit match', style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 12),
            TextFormField(
              key: const Key('editTitle'),
              controller: _title,
              decoration: const InputDecoration(labelText: 'Title'),
              validator: (v) => (v ?? '').trim().length < 3 ? 'Title must be at least 3 characters' : null,
            ),
            const SizedBox(height: 12),
            Text(formatMatchTime(_when)),
            Row(children: [
              Expanded(child: OutlinedButton.icon(key: const Key('editDate'), icon: const Icon(Icons.calendar_today), label: const Text('Change date'), onPressed: _pickDate)),
              const SizedBox(width: 8),
              Expanded(child: OutlinedButton.icon(key: const Key('editTime'), icon: const Icon(Icons.schedule), label: const Text('Change time'), onPressed: _pickTime)),
            ]),
            const SizedBox(height: 12),
            TextFormField(
              key: const Key('editVenue'),
              controller: _venue,
              decoration: const InputDecoration(labelText: 'Venue'),
              validator: (v) => (v ?? '').trim().length < 2 ? 'Enter the venue' : null,
            ),
            const SizedBox(height: 12),
            Wrap(spacing: 6, children: [
              for (final o in oversPresets)
                ChoiceChip(
                  label: Text('$o'),
                  selected: _overs.text.trim() == '$o',
                  onSelected: (_) => setState(() => _overs.text = '$o'),
                ),
            ]),
            const SizedBox(height: 8),
            Row(children: [
              Expanded(
                child: TextFormField(
                  key: const Key('editOvers'),
                  controller: _overs,
                  keyboardType: TextInputType.number,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  decoration: const InputDecoration(labelText: 'Overs'),
                  validator: (v) => _range(v, 1, 50, 'Overs'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextFormField(
                  key: const Key('editPlayers'),
                  controller: _players,
                  keyboardType: TextInputType.number,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  decoration: const InputDecoration(labelText: 'Players per side'),
                  validator: (v) => _range(v, 2, 15, 'Players per side'),
                ),
              ),
            ]),
            const SizedBox(height: 12),
            DropdownButtonFormField<int>(
              key: const Key('editGuests'),
              initialValue: _guests,
              decoration: const InputDecoration(labelText: 'Guests per team'),
              items: [for (var i = 0; i <= 4; i++) DropdownMenuItem(value: i, child: Text('$i'))],
              onChanged: (v) => setState(() => _guests = v ?? _guests),
            ),
            if (_reopens)
              InfoBanner(
                '${m.side('B').teamName} will have to accept again: changing the time, venue or format re-opens the invitation.',
                key: const Key('reacceptWarning'),
                warning: true,
              ),
            const SizedBox(height: 12),
            Row(children: [
              Expanded(child: OutlinedButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel'))),
              const SizedBox(width: 8),
              Expanded(
                child: FilledButton(
                  key: const Key('saveMatchEdit'),
                  style: FilledButton.styleFrom(minimumSize: const Size(0, 44)),
                  onPressed: _changes.isEmpty
                      ? null
                      : () {
                          if (_form.currentState!.validate()) Navigator.pop(context, _changes);
                        },
                  child: const Text('Save changes'),
                ),
              ),
            ]),
          ],
        ),
      ),
    );
  }
}

/// Umpire 1, Umpire 2 and Referee names. Pops the officials list (empty names left out).
class OfficialsDialog extends StatefulWidget {
  final MatchDetail match;
  const OfficialsDialog({super.key, required this.match});

  @override
  State<OfficialsDialog> createState() => _OfficialsDialogState();
}

class _OfficialsDialogState extends State<OfficialsDialog> {
  late final List<MatchOfficial> _umpires = widget.match.officials.where((o) => o.role == 'UMPIRE').toList();
  late final _u1 = TextEditingController(text: _umpires.isNotEmpty ? _umpires[0].displayName : '');
  late final _u2 = TextEditingController(text: _umpires.length > 1 ? _umpires[1].displayName : '');
  late final _ref = TextEditingController(text: widget.match.officials.where((o) => o.role == 'REFEREE').firstOrNull?.displayName ?? '');
  String? _error;

  @override
  void dispose() {
    for (final c in [_u1, _u2, _ref]) {
      c.dispose();
    }
    super.dispose();
  }

  void _save() {
    final entries = [('UMPIRE', _u1.text.trim()), ('UMPIRE', _u2.text.trim()), ('REFEREE', _ref.text.trim())].where((e) => e.$2.isNotEmpty).toList();
    if (entries.any((e) => e.$2.length < 2)) {
      setState(() => _error = 'Names must be at least 2 characters');
      return;
    }
    // Keep the third umpire, which this dialog does not edit.
    final third = widget.match.officials.where((o) => o.role == 'THIRD_UMPIRE').map((o) => {'role': o.role, 'displayName': o.displayName, 'userId': ?o.userId});
    Navigator.pop(context, [...entries.map((e) => {'role': e.$1, 'displayName': e.$2}), ...third]);
  }

  @override
  Widget build(BuildContext context) {
    Widget field(String key, String label, TextEditingController c) => Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: TextField(key: Key(key), controller: c, maxLength: 100, decoration: InputDecoration(labelText: label, counterText: '')),
        );
    return AlertDialog(
      title: const Text('Umpires and referee'),
      content: SingleChildScrollView(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Officials are recorded by name only. They get no scoring permission.'),
          const SizedBox(height: 12),
          field('umpire1', 'Umpire 1', _u1),
          field('umpire2', 'Umpire 2', _u2),
          field('referee', 'Referee', _ref),
          if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
        ]),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        TextButton(key: const Key('saveOfficials'), onPressed: _save, child: const Text('Save')),
      ],
    );
  }
}
