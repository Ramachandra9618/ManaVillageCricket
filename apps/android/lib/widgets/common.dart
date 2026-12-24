import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../api/api_client.dart';

String errorText(Object e) => e is ApiException ? e.userMessage : 'Something went wrong. Please try again.';

class ErrorBanner extends StatelessWidget {
  final String? message;
  const ErrorBanner(this.message, {super.key});

  @override
  Widget build(BuildContext context) {
    if (message == null) return const SizedBox.shrink();
    final scheme = Theme.of(context).colorScheme;
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.symmetric(vertical: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: scheme.errorContainer, borderRadius: BorderRadius.circular(8)),
      child: Text(message!, style: TextStyle(color: scheme.onErrorContainer)),
    );
  }
}

class InfoBanner extends StatelessWidget {
  final String message;
  final bool warning;
  const InfoBanner(this.message, {super.key, this.warning = false});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final bg = warning ? scheme.tertiaryContainer : scheme.secondaryContainer;
    final fg = warning ? scheme.onTertiaryContainer : scheme.onSecondaryContainer;
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.symmetric(vertical: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(8)),
      child: Text(message, style: TextStyle(color: fg)),
    );
  }
}

class StatusChip extends StatelessWidget {
  final String label;
  final Color? color;
  const StatusChip(this.label, {super.key, this.color});

  @override
  Widget build(BuildContext context) {
    return Chip(
      label: Text(label, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
      visualDensity: VisualDensity.compact,
      backgroundColor: color?.withValues(alpha: 0.15),
      side: BorderSide(color: color ?? Theme.of(context).dividerColor),
    );
  }
}

const villageStatusLabels = {
  'ACTIVE': 'Active',
  'PENDING_REVIEW': 'Awaiting verification',
  'SUSPENDED': 'Suspended',
  'REJECTED_DUPLICATE': 'Duplicate (closed)',
};

const membershipLabels = {
  'APPROVED': 'Member',
  'PENDING': 'Request pending',
  'REJECTED': 'Request rejected',
  'SUSPENDED': 'Suspended',
  'LEFT': 'Left',
};

Widget roleChip(String? role) => role == null ? const SizedBox.shrink() : StatusChip(role == 'OWNER' ? 'Owner' : 'Admin', color: Colors.blue);

String formatDate(DateTime? d) => d == null ? '' : DateFormat.yMMMd().format(d);

/// "C" badge shown next to a team's captain.
class CaptainBadge extends StatelessWidget {
  const CaptainBadge({super.key});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Tooltip(
      message: 'Captain',
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
        decoration: BoxDecoration(color: scheme.primary, borderRadius: BorderRadius.circular(12)),
        child: Text('Captain', style: TextStyle(color: scheme.onPrimary, fontSize: 12, fontWeight: FontWeight.w600)),
      ),
    );
  }
}

/// Round avatar with the jersey number, or the player's initials when there is none.
class JerseyAvatar extends StatelessWidget {
  final int? number;
  final String name;
  const JerseyAvatar({super.key, required this.number, required this.name});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final initials = name.trim().split(RegExp(r'\s+')).where((w) => w.isNotEmpty).take(2).map((w) => w[0].toUpperCase()).join();
    return CircleAvatar(
      backgroundColor: number != null ? scheme.primaryContainer : scheme.surfaceContainerHighest,
      foregroundColor: number != null ? scheme.onPrimaryContainer : scheme.onSurfaceVariant,
      child: Text(number != null ? '#$number' : initials, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
    );
  }
}

/// Section header with an optional trailing action.
class SectionHeader extends StatelessWidget {
  final String title;
  final Widget? action;
  const SectionHeader(this.title, {super.key, this.action});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 16, bottom: 4),
      child: Row(children: [
        Expanded(child: Text(title, style: Theme.of(context).textTheme.titleMedium)),
        ?action,
      ]),
    );
  }
}

Future<bool> confirmDialog(BuildContext context, {required String title, required String message, required String confirm}) async {
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(title),
      content: Text(message),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text(confirm)),
      ],
    ),
  );
  return ok ?? false;
}
