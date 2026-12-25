/// Build-time configuration.
///
/// Override with: flutter run --dart-define=API_BASE_URL=https://api.example.com/api/v1
/// The default reaches a backend on the development machine from the Android emulator.
class AppConfig {
  static const apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://10.0.2.2:4000/api/v1',
  );

  /// The public website; share links are `{webBaseUrl}/m/{shareSlug}`.
  /// Override with: --dart-define=WEB_BASE_URL=https://manavillagecricket.example
  static const webBaseUrl = String.fromEnvironment(
    'WEB_BASE_URL',
    defaultValue: 'http://localhost:3000',
  );
}

/// Full address of a photo path from the API (users/{id}/photo?v=...).
String apiPhotoUrl(String path) => '${AppConfig.apiBaseUrl}/${path.replaceFirst(RegExp('^/'), '')}';
