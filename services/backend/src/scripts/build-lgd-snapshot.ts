/**
 * Builds src/database/seeds/lgd-snapshot.json from the Local Government Directory (LGD) CSV exports.
 *
 *   npm run lgd:snapshot -w services/backend -- <districts.csv> <subdistricts.csv> <observed-on YYYY-MM-DD>
 *
 * Source files: "All Districts of India" and "All Sub-Districts of India" from lgdirectory.gov.in
 * (daily mirror: https://ramseraph.github.io/opendata/lgd/). The snapshot is loaded by a migration;
 * a newer snapshot must ship in a new migration that upserts the changes, never by editing an old one.
 */
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { INDIAN_STATES } from '../reference/indian-states';
import { districtKey, mandalKey } from '../villages/identity/village-identity';

function parseCsv(path: string): Record<string, string>[] {
  const lines = readFileSync(path, 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/);
  const split = (line: string) => {
    const cells: string[] = [];
    let cur = '';
    let quoted = false;
    for (const ch of line) {
      if (ch === '"') quoted = !quoted;
      else if (ch === ',' && !quoted) {
        cells.push(cur);
        cur = '';
      } else cur += ch;
    }
    cells.push(cur);
    return cells.map((c) => c.trim());
  };
  const header = split(lines[0]);
  return lines.slice(1).map((l) => Object.fromEntries(split(l).map((v, i) => [header[i], v])));
}

// LGD marks a few names with a trailing '*'; it is not part of the name.
const clean = (name: string) => name.replace(/\*+$/, '').replace(/\s+/g, ' ').trim();

function main() {
  const [districtsCsv, subdistrictsCsv, observedOn] = process.argv.slice(2);
  if (!districtsCsv || !subdistrictsCsv || !/^\d{4}-\d{2}-\d{2}$/.test(observedOn ?? '')) {
    console.error('Usage: build-lgd-snapshot <districts.csv> <subdistricts.csv> <observed-on YYYY-MM-DD>');
    process.exit(1);
  }
  const stateByLgd = new Map(INDIAN_STATES.map((s) => [s.lgdCode, s.code]));

  const districts = parseCsv(districtsCsv).map((r) => {
    const stateCode = stateByLgd.get(Number(r['State Code']));
    if (!stateCode) throw new Error(`Unknown LGD state code ${r['State Code']} (${r['State Name (In English)']})`);
    return { code: Number(r['District Code']), stateCode, name: clean(r['District Name(In English)']) };
  });
  const districtCodes = new Set(districts.map((d) => d.code));

  const subdistricts = parseCsv(subdistrictsCsv).map((r) => {
    const districtCode = Number(r['District Code']);
    if (!districtCodes.has(districtCode)) throw new Error(`Sub-district ${r['Sub-district Code']} has unknown district ${districtCode}`);
    return { code: Number(r['Sub-district Code']), districtCode, name: clean(r['Sub-district Name']) };
  });

  // Village identity compares district and mandal by key, so two official names must never share a key.
  const collisions: string[] = [];
  const seen = new Map<string, string>();
  for (const d of districts) {
    const k = `${d.stateCode}|${districtKey(d.name)}`;
    if (seen.has(k)) collisions.push(`district ${d.name} ~ ${seen.get(k)}`);
    seen.set(k, d.name);
  }
  for (const s of subdistricts) {
    const k = `${s.districtCode}|${mandalKey(s.name)}`;
    if (seen.has(k)) collisions.push(`sub-district ${s.name} ~ ${seen.get(k)} (district ${s.districtCode})`);
    seen.set(k, s.name);
  }
  if (collisions.length) throw new Error(`Identity key collisions:\n${collisions.join('\n')}`);

  districts.sort((a, b) => a.code - b.code);
  subdistricts.sort((a, b) => a.code - b.code);
  const snapshot = {
    source: 'Local Government Directory, Government of India (lgdirectory.gov.in)',
    observedOn,
    districts: districts.map((d) => [d.code, d.stateCode, d.name]),
    subdistricts: subdistricts.map((s) => [s.code, s.districtCode, s.name]),
  };
  const out = join(__dirname, '..', 'database', 'seeds', 'lgd-snapshot.json');
  writeFileSync(out, JSON.stringify(snapshot) + '\n');
  console.log(`Wrote ${districts.length} districts and ${subdistricts.length} sub-districts to ${out}`);
}

main();
