import {
  computeIdentity,
  districtKey,
  haversineKm,
  mandalKey,
  normalizePersonName,
  normalizeVillageName,
  personPhoneticKey,
  phoneticKey,
  villageNameKey,
} from './village-identity';

describe('village identity normalisation', () => {
  it('trims, lower-cases and collapses whitespace', () => {
    expect(normalizeVillageName('  RamPur   ')).toBe('rampur');
    expect(normalizeVillageName('Kotha   Palli')).toBe('kotha palli');
  });

  it('removes punctuation', () => {
    expect(normalizeVillageName("Rampur (V).")).toBe('rampur');
    expect(normalizeVillageName('Sri-Rama_puram')).toBe('sri rama puram');
    expect(normalizeVillageName("St. Mary's Nagar")).toBe('st mary s nagar');
  });

  it('drops generic words like "village" but never empties a name', () => {
    expect(normalizeVillageName('Rampur Village')).toBe('rampur');
    expect(normalizeVillageName('Gram')).toBe('gram');
  });

  it('builds a space-insensitive key', () => {
    expect(villageNameKey('Kotha Palli')).toBe(villageNameKey('Kothapalli'));
    expect(villageNameKey('KOTHAPALLI')).toBe('kothapalli');
  });

  it('normalises district and mandal suffix words', () => {
    expect(districtKey('Nalgonda District')).toBe('nalgonda');
    expect(districtKey('Nalgonda Dist.')).toBe('nalgonda');
    expect(mandalKey('Miryalaguda Mandal')).toBe('miryalaguda');
    expect(mandalKey('Miryala-guda')).toBe('miryalaguda');
  });

  it('keeps non-Latin scripts (Telugu) including vowel signs', () => {
    expect(normalizeVillageName('  రాంపూర్ ')).toBe('రాంపూర్');
    expect(phoneticKey('రాంపూర్')).toBe('రాంపూర్');
  });
});

describe('phonetic key (transliteration variants)', () => {
  it.each([
    ['Kothapalli', 'Kotapalli'],
    ['Kothapalli', 'Kothapally'],
    ['Kothapalli', 'Kotha Palle'],
    ['Ramapuram', 'Ramapur'],
    ['Lakshmipur', 'Laxmipur'],
    ['Venkatapuram', 'Venkatapur'],
    ['Bheemavaram', 'Bhimavaram'],
    ['Suryapet', 'Suryapeta'],
    ['Kothagudem', 'Kothaguda'],
  ])('%s ~ %s', (a, b) => {
    expect(phoneticKey(a)).toBe(phoneticKey(b));
  });

  it('keeps genuinely different names different', () => {
    expect(phoneticKey('Rampur')).not.toBe(phoneticKey('Nagaram'));
    expect(phoneticKey('Kothapalli')).not.toBe(phoneticKey('Ramapuram'));
  });

  it('Rampur and Ramapuram are close but not identical (warning via similarity, not equality)', () => {
    expect(phoneticKey('Rampur')).toBe('rampur');
    expect(phoneticKey('Ramapuram')).toBe('ramapur');
  });
});

describe('computeIdentity', () => {
  it('returns all keys', () => {
    expect(computeIdentity({ name: 'Kotha Palli', district: 'Nalgonda Dist', mandal: 'Miryalaguda Mandal' })).toEqual({
      nameNormalized: 'kotha palli',
      nameKey: 'kothapalli',
      namePhonetic: 'kotapali',
      districtKey: 'nalgonda',
      mandalKey: 'miryalaguda',
    });
  });
});

describe('haversineKm', () => {
  it('is zero for identical points and ~111km per degree latitude', () => {
    expect(haversineKm(17.0, 79.0, 17.0, 79.0)).toBe(0);
    expect(haversineKm(17.0, 79.0, 18.0, 79.0)).toBeCloseTo(111.2, 0);
  });
});

describe('person names (duplicate-player detection)', () => {
  it('keeps initials and stopwords that village names drop', () => {
    expect(normalizePersonName('  V.  Ravi ')).toBe('v ravi');
    expect(normalizePersonName('Gram Singh')).toBe('gram singh');
  });

  it('matches common transliterations', () => {
    expect(personPhoneticKey('Srinivas')).toBe(personPhoneticKey('Sreenivas'));
    expect(personPhoneticKey('Laxman')).toBe(personPhoneticKey('Lakshman'));
    expect(personPhoneticKey('Bhaskar')).toBe(personPhoneticKey('Baskar'));
    expect(personPhoneticKey('Ramesh')).toBe(personPhoneticKey('Rameshh'));
  });

  it('ignores word order but not different names', () => {
    expect(personPhoneticKey('Kumar Ravi')).toBe(personPhoneticKey('Ravi Kumar'));
    expect(personPhoneticKey('Ravi Kumar')).not.toBe(personPhoneticKey('Ravi Teja'));
  });

  it('leaves names in Indian scripts unchanged', () => {
    expect(personPhoneticKey('రవి కుమార్')).toBe(normalizePersonName('రవి కుమార్').split(' ').sort().join(' '));
  });
});
