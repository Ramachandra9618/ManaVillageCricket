import 'package:flutter/material.dart';

import '../api/scoring_models.dart';

/// A wicket and the runs completed on the ball (run-outs).
typedef WicketChoice = ({WicketInput wicket, int runs});

/// Asks how the batter was out. The kinds offered follow the Laws for the ball type:
/// off a wide only stumped / run out / hit wicket / obstructing; off a no-ball or a free hit only
/// run out / obstructing / hit the ball twice.
class WicketDialog extends StatefulWidget {
  final String extraType;
  final bool freeHit;
  final LiveBatter striker;
  final LiveBatter? nonStriker;
  final List<FielderOption> fielders;
  const WicketDialog({super.key, required this.extraType, required this.freeHit, required this.striker, required this.nonStriker, required this.fielders});

  @override
  State<WicketDialog> createState() => _WicketDialogState();
}

class _WicketDialogState extends State<WicketDialog> {
  String? _kind;
  late String _out = widget.striker.playerId;
  String? _fielder;
  int _runs = 0;

  List<String> get _kinds => allowedWicketKinds(widget.extraType, freeHit: widget.freeHit);
  bool get _eitherEnd => _kind != null && !strikerOnlyWickets.contains(_kind);
  bool get _hasFielder => _kind != null && fielderWickets.contains(_kind);
  bool get _valid => _kind != null && (_kind != 'CAUGHT' || _fielder != null);

  @override
  Widget build(BuildContext context) {
    final ns = widget.nonStriker;
    return AlertDialog(
      title: const Text('Wicket'),
      content: SingleChildScrollView(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (widget.extraType != 'NONE' || widget.freeHit)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(
                widget.extraType == 'WIDE'
                    ? 'Off a wide: stumped, run out, hit wicket or obstructing only.'
                    : widget.extraType == 'NO_BALL'
                        ? 'Off a no-ball: run out, obstructing or hit the ball twice only.'
                        : widget.freeHit
                            ? 'Free hit: run out, obstructing or hit the ball twice only.'
                            : 'With byes or leg-byes: run out or obstructing only.',
                key: const Key('wicketLawHint'),
              ),
            ),
          Wrap(spacing: 6, runSpacing: 6, children: [
            for (final k in _kinds)
              ChoiceChip(
                key: Key('wicketKind-$k'),
                label: Text(wicketKindLabels[k] ?? k),
                selected: _kind == k,
                onSelected: (_) => setState(() {
                  _kind = k;
                  if (strikerOnlyWickets.contains(k)) _out = widget.striker.playerId;
                  if (!fielderWickets.contains(k)) _fielder = null;
                  if (k != 'RUN_OUT') _runs = 0;
                }),
              ),
          ]),
          if (_kind != null) ...[
            const SizedBox(height: 12),
            const Text('Who is out?'),
            if (_eitherEnd && ns != null)
              SegmentedButton<String>(
                key: const Key('wicketWho'),
                segments: [
                  ButtonSegment(value: widget.striker.playerId, label: Text('${widget.striker.name} (striker)')),
                  ButtonSegment(value: ns.playerId, label: Text(ns.name)),
                ],
                selected: {_out},
                onSelectionChanged: (v) => setState(() => _out = v.first),
              )
            else
              Text(widget.striker.name, key: const Key('wicketWhoStriker'), style: const TextStyle(fontWeight: FontWeight.w600)),
          ],
          if (_hasFielder) ...[
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              key: const Key('wicketFielder'),
              initialValue: _fielder,
              isExpanded: true,
              decoration: InputDecoration(
                labelText: _kind == 'CAUGHT' ? 'Caught by (required)' : _kind == 'STUMPED' ? 'Wicket-keeper (optional)' : 'Fielder (optional)',
              ),
              items: [
                for (final f in widget.fielders)
                  DropdownMenuItem(value: f.playerId, child: Text(f.substitute ? '${f.name} (sub)' : f.name)),
              ],
              onChanged: (v) => setState(() => _fielder = v),
            ),
          ],
          if (_kind == 'RUN_OUT') ...[
            const SizedBox(height: 12),
            DropdownButtonFormField<int>(
              key: const Key('wicketRuns'),
              initialValue: _runs,
              decoration: const InputDecoration(labelText: 'Runs completed'),
              items: [for (var r = 0; r <= 7; r++) DropdownMenuItem(value: r, child: Text('$r'))],
              onChanged: (v) => setState(() => _runs = v ?? 0),
            ),
          ],
        ]),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton(
          key: const Key('wicketConfirm'),
          onPressed: _valid
              ? () => Navigator.pop<WicketChoice>(context, (wicket: WicketInput(kind: _kind!, dismissedPlayerId: _out, fielderId: _fielder), runs: _runs))
              : null,
          child: const Text('Out'),
        ),
      ],
    );
  }
}

/// Which batter retires, and how (RETIRED_HURT may bat again; RETIRED_OUT is a wicket).
typedef RetireChoice = ({String playerId, String kind});

class RetireDialog extends StatefulWidget {
  final List<LiveBatter> batters;
  const RetireDialog({super.key, required this.batters});

  @override
  State<RetireDialog> createState() => _RetireDialogState();
}

class _RetireDialogState extends State<RetireDialog> {
  late String _player = widget.batters.first.playerId;
  String _kind = 'RETIRED_HURT';

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Retire batter'),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Wrap(spacing: 6, children: [
          for (final b in widget.batters)
            ChoiceChip(
              key: Key('retirePlayer-${b.playerId}'),
              label: Text(b.name),
              selected: _player == b.playerId,
              onSelected: (_) => setState(() => _player = b.playerId),
            ),
        ]),
        const SizedBox(height: 8),
        SegmentedButton<String>(
          key: const Key('retireKind'),
          segments: const [
            ButtonSegment(value: 'RETIRED_HURT', label: Text('Retired hurt')),
            ButtonSegment(value: 'RETIRED_OUT', label: Text('Retired out')),
          ],
          selected: {_kind},
          onSelectionChanged: (v) => setState(() => _kind = v.first),
        ),
        const SizedBox(height: 8),
        Text(_kind == 'RETIRED_HURT' ? 'Not out; may bat again when a place is free.' : 'Counts as a wicket (not to the bowler).'),
      ]),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton(
          key: const Key('retireConfirm'),
          onPressed: () => Navigator.pop<RetireChoice>(context, (playerId: _player, kind: _kind)),
          child: const Text('Retire'),
        ),
      ],
    );
  }
}

/// Corrects one ball of the innings in progress. Only the fields the scorer changes are sent; the legality
/// (legal vs wide / no-ball), the batters, the bowler and who was out cannot change (undo for those).
class CorrectionDialog extends StatefulWidget {
  final BallView ball;
  final List<FielderOption> fielders;
  const CorrectionDialog({super.key, required this.ball, required this.fielders});

  @override
  State<CorrectionDialog> createState() => _CorrectionDialogState();
}

class _CorrectionDialogState extends State<CorrectionDialog> {
  String? _extraType;
  int? _runsBat;
  int? _extraRuns;
  String? _wicketKind;
  String? _fielder;
  final _reason = TextEditingController();

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  bool get _changed => _extraType != null || _runsBat != null || _extraRuns != null || _wicketKind != null || _fielder != null;
  bool get _valid => _changed && _reason.text.trim().length >= 3;

  Widget _intField(String key, String label, int? value, ValueChanged<int?> onChanged) => DropdownButtonFormField<int?>(
        key: Key(key),
        initialValue: value,
        decoration: InputDecoration(labelText: label),
        items: [
          const DropdownMenuItem<int?>(value: null, child: Text('Unchanged')),
          for (var r = 0; r <= 7; r++) DropdownMenuItem<int?>(value: r, child: Text('$r')),
        ],
        onChanged: onChanged,
      );

  @override
  Widget build(BuildContext context) {
    final b = widget.ball;
    final types = b.isLegal ? const ['NONE', 'BYE', 'LEG_BYE'] : const ['WIDE', 'NO_BALL'];
    return AlertDialog(
      title: Text('Correct ball ${b.position} (${b.label})'),
      content: SingleChildScrollView(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(
            b.isLegal ? 'A legal ball stays legal. To change it to a wide or no-ball, undo instead.' : 'A wide or no-ball stays illegal. To make it legal, undo instead.',
            style: Theme.of(context).textTheme.bodySmall,
          ),
          const SizedBox(height: 12),
          DropdownButtonFormField<String?>(
            key: const Key('correctExtraType'),
            initialValue: _extraType,
            decoration: const InputDecoration(labelText: 'Extra type'),
            items: [
              const DropdownMenuItem<String?>(value: null, child: Text('Unchanged')),
              for (final t in types) DropdownMenuItem<String?>(value: t, child: Text(extraTypeLabels[t]!)),
            ],
            onChanged: (v) => setState(() => _extraType = v),
          ),
          const SizedBox(height: 12),
          _intField('correctRunsBat', 'Runs off the bat', _runsBat, (v) => setState(() => _runsBat = v)),
          const SizedBox(height: 12),
          _intField('correctExtraRuns', 'Extra runs (byes, leg-byes, runs off a wide)', _extraRuns, (v) => setState(() => _extraRuns = v)),
          if (b.isWicket && b.isDelivery) ...[
            const SizedBox(height: 12),
            DropdownButtonFormField<String?>(
              key: const Key('correctWicketKind'),
              initialValue: _wicketKind,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'How out (same batter)'),
              items: [
                const DropdownMenuItem<String?>(value: null, child: Text('Unchanged')),
                for (final k in wicketKinds) DropdownMenuItem<String?>(value: k, child: Text(wicketKindLabels[k]!)),
              ],
              onChanged: (v) => setState(() => _wicketKind = v),
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String?>(
              key: const Key('correctFielder'),
              initialValue: _fielder,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Fielder'),
              items: [
                const DropdownMenuItem<String?>(value: null, child: Text('Unchanged')),
                for (final f in widget.fielders) DropdownMenuItem<String?>(value: f.playerId, child: Text(f.substitute ? '${f.name} (sub)' : f.name)),
              ],
              onChanged: (v) => setState(() => _fielder = v),
            ),
          ],
          const SizedBox(height: 12),
          TextField(
            key: const Key('correctReason'),
            controller: _reason,
            maxLength: 500,
            decoration: const InputDecoration(labelText: 'Reason (required)'),
            onChanged: (_) => setState(() {}),
          ),
        ]),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton(
          key: const Key('correctConfirm'),
          onPressed: _valid
              ? () => Navigator.pop<CorrectionInput>(
                    context,
                    CorrectionInput(
                      reason: _reason.text,
                      extraType: _extraType,
                      runsBat: _runsBat,
                      extraRuns: _extraRuns,
                      wicketKind: _wicketKind,
                      fielderId: _fielder,
                    ),
                  )
              : null,
          child: const Text('Save correction'),
        ),
      ],
    );
  }
}
