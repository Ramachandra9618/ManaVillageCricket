import 'package:flutter/foundation.dart';

import '../api/api_client.dart';
import '../api/models.dart';
import '../api/repositories.dart';

enum SessionStatus { unknown, signedOut, signedIn }

/// App-wide authentication state. Screens read it; the router redirects on changes.
class SessionController extends ChangeNotifier {
  final AuthRepository auth;
  SessionStatus status = SessionStatus.unknown;
  Me? me;

  SessionController(this.auth) {
    auth.api.onSessionExpired = () {
      if (status == SessionStatus.signedIn) {
        me = null;
        status = SessionStatus.signedOut;
        notifyListeners();
      }
    };
  }

  bool get profileComplete => me?.user.profileComplete ?? false;

  /// True after an OTP login from "Forgot PIN": the user is asked to choose a new PIN.
  bool resettingPin = false;
  bool _pinPromptSkipped = false;

  bool get pinSet => me?.user.pinSet ?? false;

  /// Signed-in users without a login PIN (or resetting it) are sent to the create-PIN screen.
  /// "Not now" skips the prompt for the rest of this app session, so nobody is trapped there.
  bool get needsPin => status == SessionStatus.signedIn && me != null && (resettingPin || (!pinSet && !_pinPromptSkipped));

  /// Restores a session from the stored refresh token (called by the splash screen).
  Future<void> restore() async {
    try {
      if (await auth.api.refresh()) {
        me = await auth.me();
        status = SessionStatus.signedIn;
      } else {
        status = SessionStatus.signedOut;
      }
    } on ApiException {
      status = SessionStatus.signedOut;
    }
    notifyListeners();
  }

  /// Right after sign-up the app offers an (optional) profile photo once.
  bool offerPhoto = false;

  /// Loads the user after a login. [resetPin] marks a "Forgot PIN" OTP login; [newAccount] offers a photo next.
  Future<void> completeLogin({bool resetPin = false, bool newAccount = false}) async {
    me = await auth.me();
    resettingPin = resetPin;
    offerPhoto = newAccount;
    _pinPromptSkipped = false;
    status = SessionStatus.signedIn;
    notifyListeners();
  }

  Future<void> reloadMe() async {
    me = await auth.me();
    notifyListeners();
  }

  /// Called after POST /auth/pin succeeded: the router then continues to profile completion or home.
  void pinSaved() {
    final current = me;
    if (current != null) me = Me(user: current.user.withPinSet(), isPlatformAdmin: current.isPlatformAdmin, permissions: current.permissions);
    resettingPin = false;
    notifyListeners();
  }

  void photoOfferDone() {
    offerPhoto = false;
    notifyListeners();
  }

  void skipPinPrompt() {
    _pinPromptSkipped = true;
    resettingPin = false;
    notifyListeners();
  }

  Future<void> logout() async {
    try {
      await auth.logout();
    } catch (_) {
      // Local sign-out always succeeds even if the server is unreachable.
    }
    me = null;
    resettingPin = false;
    offerPhoto = false;
    status = SessionStatus.signedOut;
    notifyListeners();
  }
}
