/**
 * Village identity normalisation and phonetic keys.
 * See docs/architecture/DUPLICATE_DETECTION.md for the rules and rationale.
 */

const NAME_STOPWORDS = new Set(['village', 'vill', 'gram', 'grama', 'v']);
const DISTRICT_STOPWORDS = new Set(['district', 'dist', 'dt', 'zilla', 'jilla']);
const MANDAL_STOPWORDS = new Set(['mandal', 'mandalam', 'taluk', 'taluka', 'tehsil', 'tahsil', 'block', 'md']);

/** Unicode-aware: keep letters, combining marks (Indic vowel signs) and digits; everything else is a separator. */
const NON_WORD = /[^\p{L}\p{M}\p{N}]+/gu;

function normalizeWords(input: string, stopwords: Set<string>): string {
  const words = input
    .normalize('NFKC')
    .toLowerCase()
    .replace(NON_WORD, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const kept = words.filter((w) => !stopwords.has(w));
  // Never normalise a value away entirely (e.g. a village literally named "Gram").
  return (kept.length ? kept : words).join(' ');
}

/** Normalised display form: lower-case, punctuation removed, single spaces. */
export function normalizeVillageName(name: string): string {
  return normalizeWords(name, NAME_STOPWORDS);
}

/** Identity key: normalised form with all spaces removed ("Kotha Palli" == "Kothapalli"). */
export const toKey = (normalized: string) => normalized.replace(/\s+/g, '');

export const villageNameKey = (name: string) => toKey(normalizeVillageName(name));
export const districtKey = (district: string) => toKey(normalizeWords(district, DISTRICT_STOPWORDS));
export const mandalKey = (mandal: string) => toKey(normalizeWords(mandal, MANDAL_STOPWORDS));

/** Settlement suffix families, longest first. Canonicalised only at the end of the name. */
const SUFFIX_FAMILIES: Array<[RegExp, string]> = [
  [/(puram|pura|poor|pore|pur)$/, 'pur'],
  [/(palli|palle|pally|palee|pali)$/, 'pali'],
  [/(halli|hally|hali)$/, 'hali'],
  [/(pettai|peta|pete|pet)$/, 'pet'],
  [/(gudem|gudam|guda)$/, 'gud'],
  [/(nagaram|nagara|nagar)$/, 'nagar'],
  [/(wada|vada)$/, 'vad'],
  [/(paadu|padu)$/, 'pad'],
];

const DIGRAPHS: Array<[RegExp, string]> = [
  [/th/g, 't'],
  [/dh/g, 'd'],
  [/kh/g, 'k'],
  [/gh/g, 'g'],
  [/bh/g, 'b'],
  [/ph/g, 'p'],
  [/jh/g, 'j'],
  [/ch/g, 'c'],
  [/sh/g, 's'],
  [/w/g, 'v'],
  [/z/g, 'j'],
  [/q/g, 'k'],
  [/x/g, 'ks'],
  [/aa+/g, 'a'],
  [/ee+/g, 'i'],
  [/ii+/g, 'i'],
  [/oo+/g, 'u'],
  [/uu+/g, 'u'],
];

/**
 * Transliteration-tolerant phonetic key for Latin-script names.
 * Non-Latin names (e.g. Telugu script) fall back to the plain identity key.
 */
export function phoneticKey(name: string): string {
  const key = villageNameKey(name);
  if (!/^[a-z0-9]+$/.test(key)) return key;

  let k = key;
  for (const [pattern, replacement] of DIGRAPHS) k = k.replace(pattern, replacement);
  for (const [pattern, replacement] of SUFFIX_FAMILIES) {
    if (pattern.test(k) && k.replace(pattern, '').length >= 2) {
      k = k.replace(pattern, replacement);
      break;
    }
  }
  // Collapse doubled letters (ll → l, tt → t) and drop a trailing 'h' ("Ramapurh" typos, "Nagarh").
  k = k.replace(/([a-z])\1+/g, '$1').replace(/h$/, '');
  return k || key;
}

/** Normalised form of a person's name: lower-case, punctuation removed, single spaces. Initials are kept. */
export function normalizePersonName(name: string): string {
  return normalizeWords(name, new Set());
}

/**
 * Transliteration-tolerant key for a person's name (Srinivas = Sreenivas, Laxman = Lakshman).
 * Word order is ignored ("Kumar Ravi" = "Ravi Kumar"); non-Latin words are kept as they are.
 */
export function personPhoneticKey(name: string): string {
  return normalizePersonName(name)
    .split(' ')
    .map((word) => {
      if (!/^[a-z0-9]+$/.test(word)) return word;
      let k = word;
      for (const [pattern, replacement] of DIGRAPHS) k = k.replace(pattern, replacement);
      k = k.replace(/([a-z])\1+/g, '$1').replace(/h$/, '');
      return k || word;
    })
    .sort()
    .join(' ');
}

export interface VillageIdentity {
  nameNormalized: string;
  nameKey: string;
  namePhonetic: string;
  districtKey: string;
  mandalKey: string;
}

export function computeIdentity(input: { name: string; district: string; mandal: string }): VillageIdentity {
  const nameNormalized = normalizeVillageName(input.name);
  return {
    nameNormalized,
    nameKey: toKey(nameNormalized),
    namePhonetic: phoneticKey(input.name),
    districtKey: districtKey(input.district),
    mandalKey: mandalKey(input.mandal),
  };
}

/** Great-circle distance in km. */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(a));
}
