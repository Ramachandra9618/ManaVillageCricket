import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../api/models.dart';
import '../api/repositories.dart';
import '../widgets/common.dart';
import 'village_details_screen.dart' show showAccessRequestSheet;

const _reasonLabels = {
  'SAME_MANDAL': 'Same mandal',
  'NEARBY_GPS': 'Nearby location',
  'SIMILAR_NAME': 'Similar name',
  'PHONETIC_MATCH': 'Sounds the same',
};

class VillageRegisterScreen extends StatefulWidget {
  const VillageRegisterScreen({super.key});

  @override
  State<VillageRegisterScreen> createState() => _VillageRegisterScreenState();
}

class _VillageRegisterScreenState extends State<VillageRegisterScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _gp = TextEditingController();
  final _pin = TextEditingController();
  final _lat = TextEditingController();
  final _lng = TextEditingController();
  final _desc = TextEditingController();
  String? _stateCode;
  int? _districtCode;
  int? _mandalCode;
  List<StateRef> _states = const [];
  List<AdminArea> _districts = const [];
  List<AdminArea> _mandals = const [];
  bool _loadingDistricts = false;
  bool _loadingMandals = false;

  bool _busy = false;
  String? _error;
  ExistingVillage? _existing;
  List<DuplicateCandidate>? _candidates;
  bool _confirmed = false;

  @override
  void initState() {
    super.initState();
    context.read<VillageRepository>().states().then((s) => mounted ? setState(() => _states = s) : null).catchError((_) => null);
    _name.addListener(_identityChanged);
  }

  /// Choosing a state loads its districts and clears the district and mandal.
  Future<void> _selectState(String? code) async {
    setState(() {
      _stateCode = code;
      _districtCode = null;
      _mandalCode = null;
      _districts = const [];
      _mandals = const [];
      _loadingDistricts = code != null;
    });
    _identityChanged();
    if (code == null) return;
    try {
      final list = await context.read<VillageRepository>().districts(code);
      if (mounted && _stateCode == code) setState(() => _districts = list);
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted && _stateCode == code) setState(() => _loadingDistricts = false);
    }
  }

  /// Choosing a district loads its mandals and clears the mandal.
  Future<void> _selectDistrict(int? code) async {
    setState(() {
      _districtCode = code;
      _mandalCode = null;
      _mandals = const [];
      _loadingMandals = code != null;
    });
    _identityChanged();
    if (code == null) return;
    try {
      final list = await context.read<VillageRepository>().mandals(code);
      if (mounted && _districtCode == code) setState(() => _mandals = list);
    } catch (e) {
      if (mounted) setState(() => _error = errorText(e));
    } finally {
      if (mounted && _districtCode == code) setState(() => _loadingMandals = false);
    }
  }

  void _identityChanged() {
    if (_candidates != null || _existing != null) {
      setState(() {
        _candidates = null;
        _existing = null;
        _confirmed = false;
      });
    }
  }

  @override
  void dispose() {
    for (final c in [_name, _gp, _pin, _lat, _lng, _desc]) {
      c.dispose();
    }
    super.dispose();
  }

  VillageInput _input() => VillageInput(
        name: _name.text,
        stateCode: _stateCode ?? '',
        districtCode: _districtCode!,
        mandalCode: _mandalCode!,
        gramPanchayat: _gp.text,
        pinCode: _pin.text,
        latitude: double.tryParse(_lat.text.trim()),
        longitude: double.tryParse(_lng.text.trim()),
        description: _desc.text,
      );

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final result = await context.read<VillageRepository>().register(_input(), confirmNotDuplicate: _candidates != null && _confirmed);
      if (!mounted) return;
      switch (result) {
        case Registered(:final village, :final submittedForReview):
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(
            content: Text(submittedForReview ? 'Submitted for verification by the platform team.' : 'Village registered. You are its owner.'),
          ));
          context.pushReplacement('/villages/${village.id}');
        case ExactDuplicate(:final existing):
          setState(() => _existing = existing);
        case PossibleDuplicates(:final candidates):
          setState(() {
            _candidates = candidates;
            _confirmed = false;
          });
      }
    } catch (e) {
      setState(() => _error = errorText(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String? _required(String? v) => (v ?? '').trim().length < 2 ? 'Required' : null;

  @override
  Widget build(BuildContext context) {
    if (_existing != null) return _ExistingVillageView(village: _existing!, onBack: () => setState(() => _existing = null));
    return Scaffold(
      appBar: AppBar(title: const Text('Register your village')),
      body: SafeArea(
        child: Form(
          key: _form,
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              const Text('Each real village is registered once. If yours already exists, you can join it instead.'),
              const SizedBox(height: 16),
              DropdownButtonFormField<String>(
                key: const Key('villageState'),
                initialValue: _stateCode,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'State *'),
                items: _states.map((s) => DropdownMenuItem(value: s.code, child: Text(s.name))).toList(),
                validator: (v) => v == null ? 'Required' : null,
                onChanged: _selectState,
              ),
              const SizedBox(height: 12),
              // Re-keyed when the parent changes, so a cleared choice is not kept by the field's own state.
              KeyedSubtree(
                key: ValueKey('district-$_stateCode'),
                child: DropdownButtonFormField<int>(
                  key: const Key('villageDistrict'),
                  initialValue: _districtCode,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'District *'),
                  hint: Text(_stateCode == null ? 'Select a state first' : (_loadingDistricts ? 'Loading…' : 'Select district')),
                  items: _districts.map((d) => DropdownMenuItem(value: d.code, child: Text(d.name))).toList(),
                  validator: (v) => v == null ? 'Required' : null,
                  onChanged: _stateCode == null ? null : _selectDistrict,
                ),
              ),
              const SizedBox(height: 12),
              KeyedSubtree(
                key: ValueKey('mandal-$_districtCode'),
                child: DropdownButtonFormField<int>(
                  key: const Key('villageMandal'),
                  initialValue: _mandalCode,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Mandal / Taluk *'),
                  hint: Text(_districtCode == null ? 'Select a district first' : (_loadingMandals ? 'Loading…' : 'Select mandal')),
                  items: _mandals.map((m) => DropdownMenuItem(value: m.code, child: Text(m.name))).toList(),
                  validator: (v) => v == null ? 'Required' : null,
                  onChanged: _districtCode == null
                      ? null
                      : (v) {
                          setState(() => _mandalCode = v);
                          _identityChanged();
                        },
                ),
              ),
              const SizedBox(height: 12),
              TextFormField(key: const Key('villageGp'), controller: _gp, decoration: const InputDecoration(labelText: 'Gram Panchayat'), textCapitalization: TextCapitalization.words),
              const SizedBox(height: 12),
              TextFormField(key: const Key('villageName'), controller: _name, decoration: const InputDecoration(labelText: 'Village name *'), validator: _required, textCapitalization: TextCapitalization.words),
              const SizedBox(height: 12),
              TextFormField(
                controller: _pin,
                keyboardType: TextInputType.number,
                maxLength: 6,
                decoration: const InputDecoration(labelText: 'PIN code', counterText: ''),
                validator: (v) => (v ?? '').isEmpty || RegExp(r'^[1-9][0-9]{5}$').hasMatch(v!) ? null : 'Enter a 6-digit PIN code',
              ),
              const SizedBox(height: 12),
              Row(children: [
                Expanded(child: TextFormField(controller: _lat, keyboardType: const TextInputType.numberWithOptions(decimal: true, signed: true), decoration: const InputDecoration(labelText: 'Latitude'), validator: _gpsValidator)),
                const SizedBox(width: 12),
                Expanded(child: TextFormField(controller: _lng, keyboardType: const TextInputType.numberWithOptions(decimal: true, signed: true), decoration: const InputDecoration(labelText: 'Longitude'), validator: _gpsValidator)),
              ]),
              const SizedBox(height: 12),
              TextFormField(controller: _desc, maxLines: 3, decoration: const InputDecoration(labelText: 'About the village')),
              if (_candidates != null) _candidateList(),
              ErrorBanner(_error),
              const SizedBox(height: 12),
              FilledButton(
                key: const Key('registerButton'),
                onPressed: _busy || (_candidates != null && !_confirmed) ? null : _submit,
                child: Text(_busy ? 'Checking…' : (_candidates != null ? 'Submit for verification' : 'Register village')),
              ),
            ],
          ),
        ),
      ),
    );
  }

  String? _gpsValidator(String? _) {
    final lat = _lat.text.trim(), lng = _lng.text.trim();
    if (lat.isEmpty && lng.isEmpty) return null;
    final la = double.tryParse(lat), lo = double.tryParse(lng);
    if (la == null || lo == null) return 'Enter both latitude and longitude';
    if (la < -90 || la > 90 || lo < -180 || lo > 180) return 'Out of range';
    return null;
  }

  Widget _candidateList() {
    return Column(
      key: const Key('possibleDuplicates'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const InfoBanner('Is your village already registered? We found villages with similar names nearby. Please check them first.', warning: true),
        ..._candidates!.map((c) => Card(
              child: ListTile(
                title: Text(c.village.name),
                subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('${c.village.place}${c.distanceKm != null ? ' · ${c.distanceKm!.toStringAsFixed(1)} km away' : ''}'),
                  Wrap(spacing: 4, children: c.reasons.map((r) => StatusChip(_reasonLabels[r] ?? r)).toList()),
                ]),
                trailing: TextButton(onPressed: () => context.push('/villages/${c.village.id}'), child: const Text('This is mine')),
              ),
            )),
        CheckboxListTile(
          key: const Key('confirmNotDuplicate'),
          contentPadding: EdgeInsets.zero,
          value: _confirmed,
          onChanged: (v) => setState(() => _confirmed = v ?? false),
          title: const Text('None of these is my village. Submit it for verification.'),
          controlAffinity: ListTileControlAffinity.leading,
        ),
      ],
    );
  }
}

class _ExistingVillageView extends StatefulWidget {
  final ExistingVillage village;
  final VoidCallback onBack;
  const _ExistingVillageView({required this.village, required this.onBack});

  @override
  State<_ExistingVillageView> createState() => _ExistingVillageViewState();
}

class _ExistingVillageViewState extends State<_ExistingVillageView> {
  bool _busy = false;
  String? _error;

  @override
  Widget build(BuildContext context) {
    final v = widget.village;
    return Scaffold(
      appBar: AppBar(title: const Text('Already registered'), leading: BackButton(onPressed: widget.onBack)),
      body: SafeArea(
        child: ListView(
          key: const Key('existingVillage'),
          padding: const EdgeInsets.all(16),
          children: [
            const InfoBanner("This village is already registered. To keep one identity per village, a second registration isn't allowed."),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(v.name, style: Theme.of(context).textTheme.titleLarge),
                  const SizedBox(height: 8),
                  Text('State: ${v.stateName}'),
                  Text('District: ${v.district}'),
                  Text('Mandal: ${v.mandal}'),
                  if (v.gramPanchayat != null) Text('Gram Panchayat: ${v.gramPanchayat}'),
                  Text('Village admin: ${v.ownerDisplayName ?? '—'}'),
                  Text('Members: ${v.memberCount}'),
                ]),
              ),
            ),
            ErrorBanner(_error),
            const SizedBox(height: 8),
            FilledButton(
              onPressed: _busy
                  ? null
                  : () async {
                      setState(() => _busy = true);
                      try {
                        await context.read<VillageRepository>().join(v.id);
                        if (context.mounted) context.pushReplacement('/villages/${v.id}');
                      } catch (e) {
                        setState(() {
                          _error = errorText(e);
                          _busy = false;
                        });
                      }
                    },
              child: const Text('Request membership'),
            ),
            const SizedBox(height: 8),
            OutlinedButton(onPressed: () => showAccessRequestSheet(context, v.id, 'ADMIN_ACCESS'), child: const Text('Request admin access')),
            const SizedBox(height: 8),
            OutlinedButton(onPressed: () => showAccessRequestSheet(context, v.id, 'OWNERSHIP_DISPUTE'), child: const Text('Report ownership issue')),
          ],
        ),
      ),
    );
  }
}
