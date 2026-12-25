import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../theme.dart';
import '../api/match_models.dart';
import 'common.dart';

String formatMatchTime(DateTime? d) => d == null ? '' : DateFormat('EEE, d MMM yyyy · h:mm a').format(d);

Color matchStatusColor(String status) {
  switch (status) {
    case 'LIVE':
      return Brand.accent;
    case 'DRAFT':
    case 'INTERRUPTED':
      return Brand.warn;
    case 'SCHEDULED':
    case 'TOSS_COMPLETED':
      return Brand.info;
    case 'COMPLETED':
      return Brand.ok;
    default:
      return Brand.muted;
  }
}

class MatchStatusChip extends StatelessWidget {
  final String status;
  const MatchStatusChip(this.status, {super.key});

  @override
  Widget build(BuildContext context) => StatusChip(matchStatusLabel(status), color: matchStatusColor(status));
}

/// Small "Guest" badge, optionally with the guest's village.
class GuestBadge extends StatelessWidget {
  final String? villageName;
  const GuestBadge({super.key, this.villageName});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(color: scheme.tertiaryContainer, borderRadius: BorderRadius.circular(10)),
      child: Text(
        villageName == null || villageName!.isEmpty ? 'Guest' : 'Guest · $villageName',
        style: TextStyle(color: scheme.onTertiaryContainer, fontSize: 11, fontWeight: FontWeight.w600),
      ),
    );
  }
}

/// Short text badge such as "C" (captain) or "WK" (wicket-keeper).
class TagBadge extends StatelessWidget {
  final String label;
  final String tooltip;
  const TagBadge(this.label, {super.key, required this.tooltip});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Tooltip(
      message: tooltip,
      child: Container(
        margin: const EdgeInsets.only(left: 4),
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
        decoration: BoxDecoration(color: scheme.primary, borderRadius: BorderRadius.circular(10)),
        child: Text(label, style: TextStyle(color: scheme.onPrimary, fontSize: 11, fontWeight: FontWeight.w700)),
      ),
    );
  }
}

/// A match in a list: teams, time, venue and status. Highlighted when the viewer must answer an invitation.
class MatchCard extends StatelessWidget {
  final MatchSummary match;
  final VoidCallback? onTap;
  const MatchCard({super.key, required this.match, this.onTap});

  @override
  Widget build(BuildContext context) {
    final m = match;
    final scheme = Theme.of(context).colorScheme;
    final text = Theme.of(context).textTheme;
    final a = m.teams.where((t) => t.side == 'A').firstOrNull;
    final b = m.teams.where((t) => t.side == 'B').firstOrNull;
    return Card(
      key: Key('match-${m.id}'),
      color: m.awaitingMyResponse ? scheme.tertiaryContainer : null,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Expanded(child: Text(m.title.isNotEmpty ? m.title : '${m.teamName('A')} vs ${m.teamName('B')}', style: text.titleMedium)),
              MatchStatusChip(m.status),
            ]),
            if (m.awaitingMyResponse)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Row(key: Key('awaiting-${m.id}'), children: [
                  Icon(Icons.mail_outline, size: 18, color: scheme.onTertiaryContainer),
                  const SizedBox(width: 6),
                  Text('Invitation — respond', style: TextStyle(fontWeight: FontWeight.w700, color: scheme.onTertiaryContainer)),
                ]),
              ),
            const SizedBox(height: 4),
            Text('${a?.teamName ?? 'Team A'} (${a?.villageName ?? ''})  vs  ${b?.teamName ?? 'Team B'} (${b?.villageName ?? ''})'),
            Text('${formatMatchTime(m.scheduledAt)} · ${m.venue}', style: text.bodySmall),
            Text('${m.overs} overs${m.isInterVillage ? ' · Inter-village' : ''}', style: text.bodySmall),
            if (m.statusReason != null && m.statusReason!.isNotEmpty) Text('Reason: ${m.statusReason}', style: text.bodySmall),
          ]),
        ),
      ),
    );
  }
}

/// Asks for a short text (e.g. a reason). Returns null when cancelled.
Future<String?> askText(
  BuildContext context, {
  required String title,
  required String label,
  required String confirm,
  bool required = true,
  String? message,
}) {
  final controller = TextEditingController();
  return showDialog<String>(
    context: context,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setState) => AlertDialog(
        title: Text(title),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (message != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Text(message)),
          TextField(
            key: const Key('reasonField'),
            controller: controller,
            autofocus: true,
            maxLength: 500,
            maxLines: 3,
            minLines: 1,
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(labelText: label),
          ),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Back')),
          FilledButton(
            key: const Key('reasonConfirm'),
            onPressed: required && controller.text.trim().isEmpty ? null : () => Navigator.pop(ctx, controller.text.trim()),
            child: Text(confirm),
          ),
        ],
      ),
    ),
  );
}
