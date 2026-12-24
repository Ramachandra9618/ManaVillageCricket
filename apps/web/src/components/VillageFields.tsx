'use client';

import type { VillageDetail } from '@mvc/shared-types';
import { useDistricts, useMandals, useStates } from '@/lib/useStates';

export interface VillageFormValues {
  name: string;
  stateCode: string;
  /** LGD codes as strings ('' = not chosen). */
  districtCode: string;
  mandalCode: string;
  gramPanchayat: string;
  pinCode: string;
  latitude: string;
  longitude: string;
  description: string;
}

export const emptyVillageForm: VillageFormValues = {
  name: '',
  stateCode: '',
  districtCode: '',
  mandalCode: '',
  gramPanchayat: '',
  pinCode: '',
  latitude: '',
  longitude: '',
  description: '',
};

export function villageFormValues(v: VillageDetail): VillageFormValues {
  return {
    name: v.name,
    stateCode: v.stateCode,
    districtCode: v.districtCode?.toString() ?? '',
    mandalCode: v.mandalCode?.toString() ?? '',
    gramPanchayat: v.gramPanchayat ?? '',
    pinCode: v.pinCode ?? '',
    latitude: v.latitude?.toString() ?? '',
    longitude: v.longitude?.toString() ?? '',
    description: v.description ?? '',
  };
}

/** Converts form strings to the API payload (empty optional fields -> null). */
export function toVillagePayload(v: VillageFormValues, includeIdentity = true) {
  const opt = (s: string) => (s.trim() === '' ? null : s.trim());
  const num = (s: string) => (s.trim() === '' ? null : Number(s));
  // The location is sent as a whole, and only once a mandal is chosen (older villages may have none yet).
  const location = v.mandalCode ? { stateCode: v.stateCode, districtCode: Number(v.districtCode), mandalCode: Number(v.mandalCode) } : {};
  return {
    ...(includeIdentity ? { name: v.name.trim(), ...location } : {}),
    gramPanchayat: opt(v.gramPanchayat),
    pinCode: opt(v.pinCode),
    latitude: num(v.latitude),
    longitude: num(v.longitude),
    description: opt(v.description),
  };
}

export function VillageFields({
  values,
  onChange,
  identityEditable = true,
  current,
}: {
  values: VillageFormValues;
  onChange: (v: VillageFormValues) => void;
  identityEditable?: boolean;
  /** Names saved on an existing village, shown when it has no LGD codes yet. */
  current?: { stateCode: string; district: string; mandal: string };
}) {
  const states = useStates();
  const districts = useDistricts(values.stateCode);
  const mandals = useMandals(values.districtCode);
  const set = (k: keyof VillageFormValues) => (e: { target: { value: string } }) => onChange({ ...values, [k]: e.target.value });
  // Choosing a state or district clears the choices below it.
  const setState = (e: { target: { value: string } }) => onChange({ ...values, stateCode: e.target.value, districtCode: '', mandalCode: '' });
  const setDistrict = (e: { target: { value: string } }) => onChange({ ...values, districtCode: e.target.value, mandalCode: '' });

  const saved = current && current.stateCode === values.stateCode && !values.districtCode ? current : undefined;
  const placeholder = (list: { loading: boolean }, parentChosen: boolean, choose: string, needParent: string, saved?: string) =>
    saved ?? (!parentChosen ? needParent : list.loading ? 'Loading…' : choose);

  function useMyLocation() {
    navigator.geolocation?.getCurrentPosition((pos) =>
      onChange({ ...values, latitude: pos.coords.latitude.toFixed(6), longitude: pos.coords.longitude.toFixed(6) }),
    );
  }

  // Identity fields (state, district, mandal, village name) are locked for village admins; Gram Panchayat is not.
  const locked = !identityEditable;

  return (
    <>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="v-state">State *</label>
          <select id="v-state" value={values.stateCode} onChange={setState} required disabled={locked}>
            <option value="">Select state</option>
            {states.map((s) => (
              <option key={s.code} value={s.code}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="v-district">District *</label>
          <select id="v-district" value={values.districtCode} onChange={setDistrict} required disabled={locked || !values.stateCode || districts.loading}>
            <option value="">
              {placeholder(districts, !!values.stateCode, 'Select district', 'Select a state first', saved?.district)}
            </option>
            {districts.items.map((d) => (
              <option key={d.code} value={d.code}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="v-mandal">Mandal / Taluk *</label>
          <select id="v-mandal" value={values.mandalCode} onChange={set('mandalCode')} required disabled={locked || !values.districtCode || mandals.loading}>
            <option value="">
              {placeholder(mandals, !!values.districtCode, 'Select mandal', 'Select a district first', saved?.mandal)}
            </option>
            {mandals.items.map((m) => (
              <option key={m.code} value={m.code}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="v-gp">Gram Panchayat</label>
          <input id="v-gp" value={values.gramPanchayat} onChange={set('gramPanchayat')} maxLength={120} />
        </div>
        <div className="field">
          <label htmlFor="v-name">Village name *</label>
          <input id="v-name" value={values.name} onChange={set('name')} required minLength={2} maxLength={120} disabled={locked} />
        </div>
      </div>
      {locked && <p className="hint">Name and location can only be changed by a Platform Admin, to protect the village&apos;s identity.</p>}
      <div className="form-grid">
        <div className="field">
          <label htmlFor="v-pin">PIN code</label>
          <input id="v-pin" inputMode="numeric" pattern="[1-9][0-9]{5}" value={values.pinCode} onChange={set('pinCode')} maxLength={6} />
        </div>
        <div className="field">
          <label htmlFor="v-lat">GPS latitude</label>
          <input id="v-lat" inputMode="decimal" value={values.latitude} onChange={set('latitude')} placeholder="17.0575" />
        </div>
        <div className="field">
          <label htmlFor="v-lng">GPS longitude</label>
          <input id="v-lng" inputMode="decimal" value={values.longitude} onChange={set('longitude')} placeholder="79.5866" />
        </div>
      </div>
      <button type="button" className="btn btn-secondary btn-small" onClick={useMyLocation} style={{ marginBottom: '0.9rem' }}>
        Use my current location
      </button>
      <div className="field">
        <label htmlFor="v-desc">About the village</label>
        <textarea id="v-desc" value={values.description} onChange={set('description')} maxLength={2000} />
      </div>
    </>
  );
}
