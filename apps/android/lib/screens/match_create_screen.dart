import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../api/match_models.dart';
import '../api/match_repositories.dart';
import '../api/models.dart';
import '../api/repositories.dart';
import '../widgets/common.dart';

const oversPresets = [5, 6, 10, 15, 20];

/// Create a match: your team (side A), an opponent (side B), when and where, format and rules.
/// Same village: scheduled at once. Another village: the opponent is invited (the server needs 2 h notice).
class MatchCreateScreen extends StatefulWidget {
  /// Preselect this team as "your team".
  final String? teamId;
  const MatchCreateScreen({super.key, this.teamId});

  @override
  State<MatchCreateScreen> createState() => _MatchCreateScreenState();
}

class _MatchCreateScreenState extends State<MatchCreateScreen> {
  final _form = GlobalKey<FormState>();
  final _venue = TextEditingController();
  final _title = TextEditingController();
  final _customOvers = TextEditingController();
  final _playersPerSide = TextEditingController(text: '11');
  final _maxBowlerOvers = TextEditingController();
  final _opponentQ = TextEditingController();
  Timer? _debounce;

  List<TeamSummary>? _myTeams;
  TeamSummary? _teamA;
  TeamSummary? _teamB;
  List<TeamSummary>? _results;
  bool _searching = false;

  DateTime? _date;
  TimeOfDay? _time;
  int? _overs = 10;
  bool _customOversOn = false;
  int _guests = 2;
  String _visibility = 'PUBLIC';
  MatchRules _rules = const MatchRules();

  bool _busy = false;
  String? _error;
  String? _whenError;
  String? _opponentError;

  @override
  void initState() {
    super.initState();
    _loadMyTeams();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    for (final c in [_venue, _title, _customOvers, _playersPerSide, _maxBowlerOvers, _opponentQ]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _loadMyTeams() async {
    final repo = context.read<TeamRepository>();
    try {
      final mine = (await repo.mine()).where((t) => t.status == 'ACTIVE').toList();
      // A village admin may open this from a team they don't own or play for.
      if (widget.teamId != null && !mine.any((t) => t.id == widget.teamId)) {
        try {
          mine.insert(0, await repo.get(widget.teamId!));
        } catch (_) {}
      }
      if (!mounted) return;
      setState(() {
        _myTeams = mine;
        _teamA = mine.where((t) => t.id == widget.teamId).firstOrNull ?? (mine.length == 1 ? mine.first : null);
      });
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    }
  }

  void _searchOpponents() {
    _debounce?.cancel();
    final q = _opponentQ.text.trim();
    if (q.length < 2) {
      setState(() => _results = null);
      return;
    }
    _debounce = Timer(const Duration(milliseconds: 350), () async {
      setState(() => _searching = true);
      try {
        final page = await context.read<TeamRepository>().search(q: q);
        if (mounted && _opponentQ.text.trim() == q) setState(() => _results = page.items.where((t) => t.id != _teamA?.id).toList());
      } catch (e) {
        if (mounted) setState(() => _opponentError = errorText(e));
      } finally {
        if (mounted) setState(() => _searching = false);
      }
    });
  }

  DateTime? get _scheduledAt {
    if (_date == null || _time == null) return null;
    return DateTime(_date!.year, _date!.month, _date!.day, _time!.hour, _time!.minute);
  }

  bool get _sameVillage => _teamA != null && _teamB != null && _teamA!.villageId == _teamB!.villageId;

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final d = await showDatePicker(context: context, firstDate: DateTime(now.year, now.month, now.day), lastDate: now.add(const Duration(days: 365)), initialDate: _date ?? now);
    if (d != null) setState(() => _date = d);
  }

  Future<void> _pickTime() async {
    final t = await showTimePicker(context: context, initialTime: _time ?? const TimeOfDay(hour: 9, minute: 0));
    if (t != null) setState(() => _time = t);
  }

  Future<void> _submit() async {
    setState(() {
      _error = null;
      _whenError = _scheduledAt == null ? 'Choose the date and time' : (_scheduledAt!.isBefore(DateTime.now()) ? 'The start time must be in the future' : null);
      _opponentError = _teamB == null ? 'Choose the opponent team' : null;
    });
    final formOk = _form.currentState!.validate();
    if (!formOk || _whenError != null || _opponentError != null || _teamA == null) return;
    final overs = _customOversOn ? int.tryParse(_customOvers.text.trim()) : _overs;
    final input = MatchInput(
      teamAId: _teamA!.id,
      teamBId: _teamB!.id,
      scheduledAt: _scheduledAt!,
      venue: _venue.text,
      overs: overs!,
      title: _title.text,
      playersPerSide: int.parse(_playersPerSide.text.trim()),
      maxGuestsPerTeam: _guests,
      rules: _rules.copyWith(maxOversPerBowler: () => int.tryParse(_maxBowlerOvers.text.trim())),
      visibility: _visibility,
    );
    setState(() => _busy = true);
    try {
      final m = await context.read<MatchRepository>().create(input);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(
        content: Text(m.status == 'DRAFT' ? 'Invitation sent to ${_teamB!.name}' : 'Match scheduled'),
      ));
      context.pushReplacement('/matches/${m.id}');
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String? _intRange(String? v, int min, int max, String what) {
    final n = int.tryParse((v ?? '').trim());
    if (n == null || n < min || n > max) return '$what must be between $min and $max';
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final teams = _myTeams;
    return Scaffold(
      appBar: AppBar(title: const Text('Create match')),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text('Your team', style: text.titleMedium),
            const SizedBox(height: 8),
            if (teams == null && _error == null)
              const LinearProgressIndicator()
            else if (teams != null && teams.isEmpty)
              const InfoBanner('You are not in any team yet. Create a team in your village first.', warning: true)
            else if (teams != null)
              DropdownButtonFormField<String>(
                key: const Key('teamAField'),
                initialValue: _teamA?.id,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Your team (side A)', helperText: 'You must be its owner, captain or a village admin'),
                items: teams.map((t) => DropdownMenuItem(value: t.id, child: Text('${t.name} · ${t.villageName}', overflow: TextOverflow.ellipsis))).toList(),
                validator: (v) => v == null ? 'Choose your team' : null,
                onChanged: (id) => setState(() {
                  _teamA = teams.firstWhere((t) => t.id == id);
                  if (_teamB?.id == id) _teamB = null;
                }),
              ),
            const SizedBox(height: 20),
            Text('Opponent', style: text.titleMedium),
            const SizedBox(height: 8),
            if (_teamB != null)
              Card(
                key: const Key('selectedOpponent'),
                child: ListTile(
                  leading: const Icon(Icons.shield_outlined),
                  title: Text(_teamB!.name),
                  subtitle: Text(_teamB!.villageName),
                  trailing: TextButton(onPressed: () => setState(() => _teamB = null), child: const Text('Change')),
                ),
              )
            else ...[
              TextField(
                key: const Key('opponentSearch'),
                controller: _opponentQ,
                onChanged: (_) => _searchOpponents(),
                decoration: InputDecoration(
                  prefixIcon: const Icon(Icons.search),
                  labelText: 'Search teams by name',
                  errorText: _opponentError,
                  suffixIcon: _searching ? const Padding(padding: EdgeInsets.all(12), child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))) : null,
                ),
              ),
              if (_results != null && _results!.isEmpty) const Padding(padding: EdgeInsets.all(8), child: Text('No teams match your search.')),
              ...?_results?.map((t) => ListTile(
                    key: Key('opponent-${t.id}'),
                    leading: const Icon(Icons.groups),
                    title: Text(t.name),
                    subtitle: Text('${t.villageName}${t.villageMandal != null ? ' · ${t.villageMandal}' : ''}'),
                    onTap: () => setState(() {
                      _teamB = t;
                      _opponentError = null;
                    }),
                  )),
            ],
            if (_teamA != null && _teamB != null)
              InfoBanner(
                _sameVillage
                    ? 'Both teams are from ${_teamA!.villageName}: the match is scheduled at once.'
                    : '${_teamB!.name} is from another village: they will get an invitation to accept. Inter-village matches need at least 2 hours notice.',
                key: const Key('matchTypeInfo'),
              ),
            const SizedBox(height: 20),
            Text('When and where', style: text.titleMedium),
            const SizedBox(height: 8),
            Row(children: [
              Expanded(
                child: OutlinedButton.icon(
                  key: const Key('pickDate'),
                  icon: const Icon(Icons.calendar_today),
                  label: Text(_date == null ? 'Date' : formatDate(_date)),
                  onPressed: _pickDate,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: OutlinedButton.icon(
                  key: const Key('pickTime'),
                  icon: const Icon(Icons.schedule),
                  label: Text(_time == null ? 'Time' : _time!.format(context)),
                  onPressed: _pickTime,
                ),
              ),
            ]),
            if (_whenError != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text(_whenError!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
            const SizedBox(height: 12),
            TextFormField(
              key: const Key('venueField'),
              controller: _venue,
              decoration: const InputDecoration(labelText: 'Venue', hintText: 'e.g. ZP High School Ground'),
              validator: (v) => (v ?? '').trim().length < 2 ? 'Enter the venue' : null,
            ),
            const SizedBox(height: 20),
            Text('Format', style: text.titleMedium),
            const SizedBox(height: 8),
            Wrap(spacing: 8, runSpacing: 4, children: [
              for (final o in oversPresets)
                ChoiceChip(
                  key: Key('overs-$o'),
                  label: Text('$o overs'),
                  selected: !_customOversOn && _overs == o,
                  onSelected: (_) => setState(() {
                    _overs = o;
                    _customOversOn = false;
                  }),
                ),
              ChoiceChip(key: const Key('overs-custom'), label: const Text('Custom'), selected: _customOversOn, onSelected: (_) => setState(() => _customOversOn = true)),
            ]),
            if (_customOversOn)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: TextFormField(
                  key: const Key('customOvers'),
                  controller: _customOvers,
                  keyboardType: TextInputType.number,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  decoration: const InputDecoration(labelText: 'Overs per innings'),
                  validator: (v) => _intRange(v, 1, 50, 'Overs'),
                ),
              ),
            const SizedBox(height: 12),
            Row(children: [
              Expanded(
                child: TextFormField(
                  key: const Key('playersPerSide'),
                  controller: _playersPerSide,
                  keyboardType: TextInputType.number,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  decoration: const InputDecoration(labelText: 'Players per side'),
                  validator: (v) => _intRange(v, 2, 15, 'Players per side'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: DropdownButtonFormField<int>(
                  key: const Key('guestsField'),
                  initialValue: _guests,
                  decoration: const InputDecoration(labelText: 'Guests per team'),
                  items: [for (var i = 0; i <= 4; i++) DropdownMenuItem(value: i, child: Text('$i'))],
                  onChanged: (v) => setState(() => _guests = v ?? 2),
                ),
              ),
            ]),
            const SizedBox(height: 12),
            TextFormField(
              key: const Key('matchTitle'),
              controller: _title,
              decoration: const InputDecoration(labelText: 'Title (optional)', hintText: 'e.g. Sankranti Cup final'),
              validator: (v) {
                final t = (v ?? '').trim();
                return t.isNotEmpty && (t.length < 3 || t.length > 120) ? 'Title must be 3 to 120 characters' : null;
              },
            ),
            const SizedBox(height: 12),
            SegmentedButton<String>(
              key: const Key('visibility'),
              segments: const [
                ButtonSegment(value: 'PUBLIC', label: Text('Public'), icon: Icon(Icons.public)),
                ButtonSegment(value: 'PRIVATE', label: Text('Private'), icon: Icon(Icons.lock_outline)),
              ],
              selected: {_visibility},
              onSelectionChanged: (s) => setState(() => _visibility = s.first),
            ),
            Text(
              _visibility == 'PUBLIC' ? 'Anyone can see this match.' : 'Only members of both villages can see this match.',
              style: text.bodySmall,
            ),
            const SizedBox(height: 8),
            _advancedRules(),
            ErrorBanner(_error),
            const SizedBox(height: 8),
            FilledButton(
              key: const Key('createMatchSubmit'),
              onPressed: _busy || (teams?.isEmpty ?? true) ? null : _submit,
              child: _busy
                  ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                  : Text(_teamB != null && !_sameVillage && _teamA != null ? 'Send invitation' : 'Create match'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _runsDropdown(String key, String label, int value, void Function(int) onChanged) => DropdownButtonFormField<int>(
        key: Key(key),
        initialValue: value,
        decoration: InputDecoration(labelText: label),
        items: [for (var i = 0; i <= 5; i++) DropdownMenuItem(value: i, child: Text('$i'))],
        onChanged: (v) => setState(() => onChanged(v ?? 1)),
      );

  Widget _advancedRules() => Card(
        child: ExpansionTile(
          key: const Key('advancedRules'),
          title: const Text('Advanced rules'),
          subtitle: Text(_rules.summary.take(2).join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis),
          childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
          children: [
            Row(children: [
              Expanded(child: _runsDropdown('wideRuns', 'Runs for a wide', _rules.wideRuns, (v) => _rules = _rules.copyWith(wideRuns: v))),
              const SizedBox(width: 8),
              Expanded(child: _runsDropdown('noBallRuns', 'Runs for a no-ball', _rules.noBallRuns, (v) => _rules = _rules.copyWith(noBallRuns: v))),
            ]),
            SwitchListTile(
              key: const Key('wideIsReball'),
              contentPadding: EdgeInsets.zero,
              title: const Text('Wide is re-bowled'),
              value: _rules.wideIsReball,
              onChanged: (v) => setState(() => _rules = _rules.copyWith(wideIsReball: v)),
            ),
            SwitchListTile(
              key: const Key('noBallIsReball'),
              contentPadding: EdgeInsets.zero,
              title: const Text('No-ball is re-bowled'),
              value: _rules.noBallIsReball,
              onChanged: (v) => setState(() => _rules = _rules.copyWith(noBallIsReball: v)),
            ),
            SwitchListTile(
              key: const Key('freeHitOnNoBall'),
              contentPadding: EdgeInsets.zero,
              title: const Text('Free hit after a no-ball'),
              value: _rules.freeHitOnNoBall,
              onChanged: (v) => setState(() => _rules = _rules.copyWith(freeHitOnNoBall: v)),
            ),
            SwitchListTile(
              key: const Key('lastManStands'),
              contentPadding: EdgeInsets.zero,
              title: const Text('Last man stands'),
              subtitle: const Text('The last batter may bat on alone'),
              value: _rules.lastManStands,
              onChanged: (v) => setState(() => _rules = _rules.copyWith(lastManStands: v)),
            ),
            TextFormField(
              key: const Key('maxOversPerBowler'),
              controller: _maxBowlerOvers,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              decoration: const InputDecoration(labelText: 'Max overs per bowler', helperText: 'Leave empty for no limit'),
              validator: (v) => (v ?? '').trim().isEmpty ? null : _intRange(v, 1, 50, 'Max overs per bowler'),
            ),
          ],
        ),
      );
}
