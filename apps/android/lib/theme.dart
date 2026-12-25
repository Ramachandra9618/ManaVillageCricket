import 'package:flutter/material.dart';

/// The website's design tokens (apps/web/src/app/globals.css): pitch greens for structure,
/// cricket-ball red as the accent, trophy gold for highlights.
class Brand {
  static const pitch900 = Color(0xFF0D3520);
  static const pitch800 = Color(0xFF124A2C);
  static const pitch700 = Color(0xFF19603A);
  static const onPitch = Color(0xFFF1F7F2);
  static const onPitchMuted = Color(0xFFB9D3C1);
  static const accent = Color(0xFFC8102E);
  static const gold = Color(0xFFD99A1C);
  static const goldSoft = Color(0xFFFBF0D6);
  static const goldText = Color(0xFF6E4A00);
  static const highlight = Color(0xFFFFD36B);
  static const ok = Color(0xFF1D7445);
  static const info = Color(0xFF2F5FA8);
  static const warn = Color(0xFFB7791F);
  static const muted = Color(0xFF5B6659);

  /// The striped pitch gradient used by the website's hero and banners.
  static const pitchGradient = LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [pitch700, pitch900]);
}

class _Palette {
  final Color bg, surface, surface2, text, muted, border, primary, primarySoft, onPrimary;
  final Color okBg, okText, warnBg, warnText, dangerBg, dangerText, infoBg, infoText;
  const _Palette({
    required this.bg,
    required this.surface,
    required this.surface2,
    required this.text,
    required this.muted,
    required this.border,
    required this.primary,
    required this.primarySoft,
    required this.onPrimary,
    required this.okBg,
    required this.okText,
    required this.warnBg,
    required this.warnText,
    required this.dangerBg,
    required this.dangerText,
    required this.infoBg,
    required this.infoText,
  });
}

const _light = _Palette(
  bg: Color(0xFFF4F5EF),
  surface: Color(0xFFFFFFFF),
  surface2: Color(0xFFEEF1E8),
  text: Color(0xFF17201A),
  muted: Color(0xFF5B6659),
  border: Color(0xFFD8DED0),
  primary: Color(0xFF1D7445),
  primarySoft: Color(0xFFE2F1E7),
  onPrimary: Color(0xFFFFFFFF),
  okBg: Color(0xFFE7F5EC),
  okText: Color(0xFF185A36),
  warnBg: Color(0xFFFFF6E0),
  warnText: Color(0xFF6B4E00),
  dangerBg: Color(0xFFFDECEC),
  dangerText: Color(0xFF8A1C1C),
  infoBg: Color(0xFFE8F0FB),
  infoText: Color(0xFF1D4380),
);

const _dark = _Palette(
  bg: Color(0xFF0F1410),
  surface: Color(0xFF171E18),
  surface2: Color(0xFF1F2820),
  text: Color(0xFFE7EDE5),
  muted: Color(0xFF9EAB9B),
  border: Color(0xFF2F3A30),
  primary: Color(0xFF3FAA6C),
  primarySoft: Color(0xFF183323),
  onPrimary: Color(0xFF08110B),
  okBg: Color(0xFF15301F),
  okText: Color(0xFF9FD9B3),
  warnBg: Color(0xFF332A12),
  warnText: Color(0xFFF0D58C),
  dangerBg: Color(0xFF3A1717),
  dangerText: Color(0xFFF5B5B5),
  infoBg: Color(0xFF16243A),
  infoText: Color(0xFFADC8F0),
);

ThemeData appTheme(Brightness brightness) {
  final p = brightness == Brightness.dark ? _dark : _light;
  const radius = 14.0;
  const smallRadius = 10.0;
  final scheme = ColorScheme.fromSeed(seedColor: p.primary, brightness: brightness).copyWith(
    primary: p.primary,
    onPrimary: p.onPrimary,
    primaryContainer: p.primarySoft,
    onPrimaryContainer: p.okText,
    secondary: Brand.pitch700,
    onSecondary: Colors.white,
    secondaryContainer: p.infoBg,
    onSecondaryContainer: p.infoText,
    tertiary: Brand.accent,
    onTertiary: Colors.white,
    tertiaryContainer: p.warnBg,
    onTertiaryContainer: p.warnText,
    error: brightness == Brightness.dark ? const Color(0xFFF5B5B5) : Brand.accent,
    errorContainer: p.dangerBg,
    onErrorContainer: p.dangerText,
    surface: p.surface,
    onSurface: p.text,
    onSurfaceVariant: p.muted,
    surfaceContainerLowest: p.surface,
    surfaceContainerLow: p.surface,
    surfaceContainer: p.surface2,
    surfaceContainerHigh: p.surface2,
    surfaceContainerHighest: p.surface2,
    outline: p.border,
    outlineVariant: p.border,
  );
  final base = ThemeData(colorScheme: scheme, useMaterial3: true, brightness: brightness);
  final text = base.textTheme.apply(bodyColor: p.text, displayColor: p.text).copyWith(
        headlineMedium: base.textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w800, letterSpacing: -0.4, color: p.text),
        headlineSmall: base.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800, letterSpacing: -0.3, color: p.text),
        titleLarge: base.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800, color: p.text),
        titleMedium: base.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700, color: p.text),
        titleSmall: base.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700, color: p.text),
        labelLarge: base.textTheme.labelLarge?.copyWith(fontWeight: FontWeight.w700),
      );
  final buttonShape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(smallRadius));

  return base.copyWith(
    scaffoldBackgroundColor: p.bg,
    canvasColor: p.bg,
    textTheme: text,
    dividerColor: p.border,
    dividerTheme: DividerThemeData(color: p.border, space: 1, thickness: 1),
    appBarTheme: AppBarTheme(
      backgroundColor: brightness == Brightness.dark ? const Color(0xFF0A2516) : Brand.pitch900,
      foregroundColor: Brand.onPitch,
      elevation: 0,
      scrolledUnderElevation: 2,
      centerTitle: false,
      titleTextStyle: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: Brand.onPitch, letterSpacing: -0.2),
      iconTheme: const IconThemeData(color: Brand.onPitch),
      actionsIconTheme: const IconThemeData(color: Brand.onPitch),
    ),
    tabBarTheme: const TabBarThemeData(
      labelColor: Colors.white,
      unselectedLabelColor: Brand.onPitchMuted,
      indicatorColor: Brand.highlight,
      indicatorSize: TabBarIndicatorSize.label,
      dividerColor: Colors.transparent,
      labelStyle: TextStyle(fontWeight: FontWeight.w800),
      unselectedLabelStyle: TextStyle(fontWeight: FontWeight.w600),
    ),
    cardTheme: CardThemeData(
      color: p.surface,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      margin: const EdgeInsets.symmetric(vertical: 5),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(radius), side: BorderSide(color: p.border)),
      clipBehavior: Clip.antiAlias,
    ),
    listTileTheme: ListTileThemeData(
      iconColor: p.primary,
      titleTextStyle: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: p.text),
      subtitleTextStyle: TextStyle(fontSize: 13.5, color: p.muted, height: 1.3),
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 2),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: p.primary,
        foregroundColor: p.onPrimary,
        minimumSize: const Size.fromHeight(48),
        shape: buttonShape,
        textStyle: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
      ),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(backgroundColor: p.primary, foregroundColor: p.onPrimary, elevation: 0, shape: buttonShape),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: p.text,
        backgroundColor: p.surface,
        minimumSize: const Size(0, 44),
        side: BorderSide(color: p.border),
        shape: buttonShape,
        textStyle: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(foregroundColor: p.primary, textStyle: const TextStyle(fontWeight: FontWeight.w700)),
    ),
    floatingActionButtonTheme: const FloatingActionButtonThemeData(
      backgroundColor: Brand.accent,
      foregroundColor: Colors.white,
      elevation: 3,
      extendedTextStyle: TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: p.surface,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(smallRadius), borderSide: BorderSide(color: p.border)),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(smallRadius), borderSide: BorderSide(color: p.border)),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(smallRadius), borderSide: BorderSide(color: p.primary, width: 2)),
      labelStyle: TextStyle(color: p.muted),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: p.surface2,
      side: BorderSide(color: p.border),
      shape: const StadiumBorder(),
      labelStyle: TextStyle(color: p.text, fontWeight: FontWeight.w600),
      selectedColor: p.primarySoft,
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: p.surface,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(radius + 4)),
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: p.surface,
      surfaceTintColor: Colors.transparent,
      showDragHandle: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: Brand.pitch900,
      contentTextStyle: const TextStyle(color: Brand.onPitch),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(smallRadius)),
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: p.primary),
    popupMenuTheme: PopupMenuThemeData(color: p.surface, surfaceTintColor: Colors.transparent, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(smallRadius))),
  );
}

/// Pitch-green banner like the website's hero and village/team banners.
class PitchBanner extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  final BorderRadius? borderRadius;
  const PitchBanner({super.key, required this.child, this.padding = const EdgeInsets.fromLTRB(20, 20, 20, 22), this.borderRadius});

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(gradient: Brand.pitchGradient, borderRadius: borderRadius),
      child: CustomPaint(
        painter: const _StripesPainter(),
        child: Padding(padding: padding, child: DefaultTextStyle.merge(style: const TextStyle(color: Brand.onPitch), child: child)),
      ),
    );
  }
}

/// The mown-grass stripes from the website hero.
class _StripesPainter extends CustomPainter {
  const _StripesPainter();

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()..color = Colors.white.withValues(alpha: 0.035);
    for (double x = 0; x < size.width; x += 96) {
      canvas.drawRect(Rect.fromLTWH(x, 0, 48, size.height), paint);
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// Red cricket-ball logo with the seam, as in the website header.
class BallLogo extends StatelessWidget {
  final double size;
  const BallLogo({super.key, this.size = 36});

  @override
  Widget build(BuildContext context) => SizedBox(width: size, height: size, child: const CustomPaint(painter: _BallPainter()));
}

class _BallPainter extends CustomPainter {
  const _BallPainter();

  @override
  void paint(Canvas canvas, Size size) {
    final r = size.width / 2;
    final c = Offset(r, r);
    canvas.drawCircle(c, r, Paint()..shader = const RadialGradient(center: Alignment(-0.35, -0.4), colors: [Color(0xFFE4344F), Brand.accent, Color(0xFF8E0A20)], stops: [0, 0.55, 1]).createShader(Rect.fromCircle(center: c, radius: r)));
    final seam = Paint()
      ..color = Colors.white.withValues(alpha: 0.85)
      ..style = PaintingStyle.stroke
      ..strokeWidth = size.width * 0.045;
    final rect = Rect.fromCircle(center: c, radius: r * 0.82);
    canvas.drawArc(rect.translate(-r * 0.22, 0), -0.9, 1.8, false, seam);
    canvas.drawArc(rect.translate(r * 0.22, 0), 2.24, 1.8, false, seam);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
