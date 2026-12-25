import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import '../api/repositories.dart';
import '../state/session.dart';
import '../widgets/common.dart';

/// Picks a photo from the camera or gallery, already shrunk by the picker (the server stores it as is).
typedef PhotoSource = Future<List<int>?> Function(ImageSource source);

/// Where photos come from; tests replace it.
PhotoSource photoSource = pickShrunkPhoto;

Future<List<int>?> pickShrunkPhoto(ImageSource source) async {
  final file = await ImagePicker().pickImage(source: source, maxWidth: 320, maxHeight: 320, imageQuality: 85, preferredCameraDevice: CameraDevice.front);
  return file?.readAsBytes();
}

/// Add, change or remove your own profile photo. Optional everywhere.
class ProfilePhotoPicker extends StatefulWidget {
  const ProfilePhotoPicker({super.key});

  @override
  State<ProfilePhotoPicker> createState() => _ProfilePhotoPickerState();
}

class _ProfilePhotoPickerState extends State<ProfilePhotoPicker> {
  bool _busy = false;
  String? _error;

  Future<void> _choose() async {
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          ListTile(key: const Key('photoCamera'), leading: const Icon(Icons.photo_camera), title: const Text('Take a photo'), onTap: () => Navigator.pop(ctx, ImageSource.camera)),
          ListTile(key: const Key('photoGallery'), leading: const Icon(Icons.photo_library), title: const Text('Choose from gallery'), onTap: () => Navigator.pop(ctx, ImageSource.gallery)),
        ]),
      ),
    );
    if (source == null || !mounted) return;
    final auth = context.read<AuthRepository>();
    final session = context.read<SessionController>();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final bytes = await photoSource(source);
      if (bytes == null) return;
      await auth.setPhoto(bytes);
      await session.reloadMe();
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _remove() async {
    final auth = context.read<AuthRepository>();
    final session = context.read<SessionController>();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await auth.removePhoto();
      await session.reloadMe();
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = context.watch<SessionController>().me?.user;
    if (user == null) return const SizedBox.shrink();
    final photo = user.profileImageUrl;
    return Column(mainAxisSize: MainAxisSize.min, children: [
      PersonAvatar(name: user.fullName ?? '?', photoUrl: photo, radius: 44),
      const SizedBox(height: 12),
      Wrap(spacing: 8, alignment: WrapAlignment.center, children: [
        FilledButton.icon(
          key: const Key('choosePhoto'),
          style: FilledButton.styleFrom(minimumSize: const Size(0, 44)),
          icon: _busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.add_a_photo),
          label: Text(photo == null ? 'Add a photo' : 'Change photo'),
          onPressed: _busy ? null : _choose,
        ),
        if (photo != null) OutlinedButton(key: const Key('removePhoto'), onPressed: _busy ? null : _remove, child: const Text('Remove')),
      ]),
      ErrorBanner(_error),
    ]);
  }
}

/// Shown once after sign-up: an optional photo so teammates recognise you, with Skip.
class WelcomePhotoScreen extends StatelessWidget {
  const WelcomePhotoScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final hasPhoto = context.watch<SessionController>().me?.user.profileImageUrl != null;
    void done() {
      context.read<SessionController>().photoOfferDone();
      context.go('/home');
    }

    return Scaffold(
      appBar: AppBar(title: const Text('Add a photo?'), automaticallyImplyLeading: false),
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.all(24), children: [
          Text('A photo helps teammates and scorers recognise you.', style: Theme.of(context).textTheme.titleMedium, textAlign: TextAlign.center),
          const SizedBox(height: 6),
          Text('It is optional. You can add or change it later from your profile.', textAlign: TextAlign.center, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
          const SizedBox(height: 24),
          const ProfilePhotoPicker(),
          const SizedBox(height: 24),
          hasPhoto
              ? FilledButton(key: const Key('photoContinue'), onPressed: done, child: const Text('Continue'))
              : OutlinedButton(key: const Key('photoSkip'), onPressed: done, child: const Text('Skip for now')),
        ]),
      ),
    );
  }
}
