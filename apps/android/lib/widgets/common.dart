import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../theme.dart';
import '../api/api_client.dart';
import '../config.dart';

String errorText(Object e) => e is ApiException ? e.userMessage : 'Something went wrong. Please try again.';

class ErrorBanner extends StatelessWidget {
  final String? message;
  const ErrorBanner(this.message, {super.key});

  @override
  Widget build(BuildContext context) {
    if (message == null) return const SizedBox.shrink();
    final scheme = Theme.of(context).colorScheme;
    return _Alert(icon: Icons.error_outline, message: message!, bg: scheme.errorContainer, fg: scheme.onErrorContainer);
  }
}

/// Bordered message box like the website's alerts.
class _Alert extends StatelessWidget {
  final IconData icon;
  final String message;
  final Color bg, fg;
  const _Alert({required this.icon, required this.message, required this.bg, required this.fg});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.symmetric(vertical: 8),
      padding: const EdgeInsets.fromLTRB(12, 11, 14, 11),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(10), border: Border.all(color: fg.withValues(alpha: 0.25))),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(icon, size: 19, color: fg),
        const SizedBox(width: 10),
        Expanded(child: Text(message, style: TextStyle(color: fg, height: 1.35))),
      ]),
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
    return _Alert(icon: warning ? Icons.warning_amber_rounded : Icons.info_outline, message: message, bg: bg, fg: fg);
  }
}

/// Small rounded label like the website's badges.
class StatusChip extends StatelessWidget {
  final String label;
  final Color? color;
  const StatusChip(this.label, {super.key, this.color});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final dark = Theme.of(context).brightness == Brightness.dark;
    final fg = color == null ? scheme.onSurfaceVariant : (dark ? Color.lerp(color, Colors.white, 0.45)! : Color.lerp(color, Colors.black, 0.25)!);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
      decoration: BoxDecoration(
        color: color?.withValues(alpha: dark ? 0.22 : 0.12) ?? scheme.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: color?.withValues(alpha: 0.45) ?? scheme.outline),
      ),
      child: Text(label, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: fg, letterSpacing: 0.1)),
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

Widget roleChip(String? role) => role == null ? const SizedBox.shrink() : StatusChip(role == 'OWNER' ? 'Owner' : 'Admin', color: role == 'OWNER' ? Brand.gold : Brand.ok);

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

/// Round avatar: the person's photo when they added one, otherwise the jersey number or initials.
class JerseyAvatar extends StatelessWidget {
  final int? number;
  final String name;
  final String? photoUrl;
  const JerseyAvatar({super.key, required this.number, required this.name, this.photoUrl});

  @override
  Widget build(BuildContext context) {
    if (photoUrl != null) return PersonAvatar(name: name, photoUrl: photoUrl);
    final scheme = Theme.of(context).colorScheme;
    return CircleAvatar(
      backgroundColor: number != null ? scheme.primaryContainer : scheme.surfaceContainerHighest,
      foregroundColor: number != null ? scheme.onPrimaryContainer : scheme.onSurfaceVariant,
      child: Text(number != null ? '#$number' : _initials(name), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
    );
  }
}

String _initials(String name) => name.trim().split(RegExp(r'\s+')).where((w) => w.isNotEmpty).take(2).map((w) => w[0].toUpperCase()).join();

/// A person's photo (from the API), or their initials when there is none or it cannot load.
class PersonAvatar extends StatelessWidget {
  final String name;
  final String? photoUrl;
  final double radius;
  const PersonAvatar({super.key, required this.name, this.photoUrl, this.radius = 20});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final initials = CircleAvatar(
      radius: radius,
      backgroundColor: scheme.primaryContainer,
      foregroundColor: scheme.onPrimaryContainer,
      child: Text(_initials(name), style: TextStyle(fontWeight: FontWeight.w800, fontSize: radius * 0.7)),
    );
    if (photoUrl == null) return initials;
    return ClipOval(
      child: Image.network(
        apiPhotoUrl(photoUrl!),
        key: Key('photo-$photoUrl'),
        width: radius * 2,
        height: radius * 2,
        fit: BoxFit.cover,
        errorBuilder: (_, _, _) => initials,
      ),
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
      padding: const EdgeInsets.only(top: 18, bottom: 6),
      child: Row(children: [
        Expanded(child: Text(title, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontSize: 17, fontWeight: FontWeight.w800))),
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
