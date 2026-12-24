import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { stateName } from '../reference/indian-states';
import { SettingsService } from '../settings/settings.service';
import { haversineKm, VillageIdentity } from './identity/village-identity';

export type CandidateReason = 'SAME_MANDAL' | 'NEARBY_GPS' | 'SIMILAR_NAME' | 'PHONETIC_MATCH';

export interface DuplicateCandidate {
  village: {
    id: string;
    name: string;
    stateCode: string;
    stateName: string;
    district: string;
    mandal: string;
    gramPanchayat: string | null;
    pinCode: string | null;
    status: string;
  };
  score: number;
  reasons: CandidateReason[];
  distanceKm: number | null;
}

export interface CandidateSearchInput {
  identity: VillageIdentity;
  stateCode: string;
  latitude?: number | null;
  longitude?: number | null;
  excludeVillageId?: string | null;
}

interface CandidateRow {
  id: string;
  name: string;
  state_code: string;
  district: string;
  mandal: string;
  gram_panchayat: string | null;
  pin_code: string | null;
  status: string;
  latitude: string | null;
  longitude: string | null;
  name_phonetic: string;
  same_mandal: boolean;
  sim_key: number;
  sim_phonetic: number;
  lev: number;
}

const MAX_CANDIDATES = 10;

/**
 * Level 2 (similar names) + Level 3 (GPS proximity) duplicate detection.
 * Level 1 (exact identity) is enforced by uq_villages_identity and findExact().
 */
@Injectable()
export class VillageDuplicateService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly settings: SettingsService,
  ) {}

  async findExact(identity: VillageIdentity, stateCode: string, excludeVillageId: string | null = null, manager?: EntityManager) {
    const m = manager ?? this.dataSource.manager;
    const rows: Array<{ id: string }> = await m.query(
      `SELECT id FROM villages
        WHERE name_key = $1 AND state_code = $2 AND district_key = $3 AND mandal_key = $4
          AND status IN ('PENDING_REVIEW','ACTIVE','SUSPENDED')
          AND ($5::uuid IS NULL OR id <> $5::uuid)
        LIMIT 1`,
      [identity.nameKey, stateCode, identity.districtKey, identity.mandalKey, excludeVillageId],
    );
    return rows[0]?.id ?? null;
  }

  async findCandidates(input: CandidateSearchInput, manager?: EntityManager): Promise<DuplicateCandidate[]> {
    const m = manager ?? this.dataSource.manager;
    const threshold = await this.settings.getNumber('duplicate.nameSimilarityThreshold');
    const radiusKm = await this.settings.getNumber('duplicate.gpsRadiusKm');
    const { identity, stateCode } = input;
    const hasGps = input.latitude != null && input.longitude != null;
    const lat = hasGps ? Number(input.latitude) : null;
    const lng = hasGps ? Number(input.longitude) : null;
    // Bounding box prefilter (index-friendly); exact distance is computed below.
    const latDelta = radiusKm / 110.574;
    const lngDelta = hasGps ? radiusKm / (111.32 * Math.max(Math.cos((lat! * Math.PI) / 180), 0.01)) : 0;

    const rows: CandidateRow[] = await m.query(
      `SELECT v.id, v.name, v.state_code, v.district, v.mandal, v.gram_panchayat, v.pin_code, v.status,
              v.latitude, v.longitude, v.name_phonetic,
              (v.state_code = $3 AND v.district_key = $4 AND v.mandal_key = $5) AS same_mandal,
              similarity(v.name_key, $1) AS sim_key,
              similarity(v.name_phonetic, $2) AS sim_phonetic,
              levenshtein(left(v.name_phonetic, 255), left($2, 255)) AS lev
         FROM villages v
        WHERE v.status IN ('PENDING_REVIEW','ACTIVE','SUSPENDED')
          AND ($6::uuid IS NULL OR v.id <> $6::uuid)
          AND (
                (v.state_code = $3 AND v.district_key = $4 AND v.mandal_key = $5)
             OR ($7::float8 IS NOT NULL AND v.latitude IS NOT NULL
                 AND v.latitude BETWEEN $7::float8 - $9::float8 AND $7::float8 + $9::float8
                 AND v.longitude BETWEEN $8::float8 - $10::float8 AND $8::float8 + $10::float8)
          )
        LIMIT 500`,
      [identity.nameKey, identity.namePhonetic, stateCode, identity.districtKey, identity.mandalKey, input.excludeVillageId ?? null, lat, lng, latDelta, lngDelta],
    );

    const candidates: DuplicateCandidate[] = [];
    for (const row of rows) {
      const distanceKm =
        hasGps && row.latitude !== null && row.longitude !== null
          ? haversineKm(lat!, lng!, Number(row.latitude), Number(row.longitude))
          : null;
      const nearby = distanceKm !== null && distanceKm <= radiusKm;
      if (!row.same_mandal && !nearby) continue; // GPS alone never matches; scope must hold

      const reasons: CandidateReason[] = [];
      let score = Math.max(Number(row.sim_key), Number(row.sim_phonetic));
      if (row.name_phonetic === identity.namePhonetic) {
        score = Math.max(score, 0.95);
        reasons.push('PHONETIC_MATCH');
      } else if (Number(row.lev) <= 1 && identity.namePhonetic.length >= 5) {
        score = Math.max(score, 0.8);
      }
      if (score < threshold) continue;
      if (!reasons.includes('PHONETIC_MATCH')) reasons.push('SIMILAR_NAME');
      if (row.same_mandal) reasons.push('SAME_MANDAL');
      if (nearby) reasons.push('NEARBY_GPS');

      candidates.push({
        village: {
          id: row.id,
          name: row.name,
          stateCode: row.state_code,
          stateName: stateName(row.state_code),
          district: row.district,
          mandal: row.mandal,
          gramPanchayat: row.gram_panchayat,
          pinCode: row.pin_code,
          status: row.status,
        },
        score: Math.round(Math.min(score, 1) * 1000) / 1000,
        reasons,
        distanceKm: distanceKm === null ? null : Math.round(distanceKm * 1000) / 1000,
      });
    }
    // Rank by name score; nearby GPS is supporting evidence that breaks ties upward.
    const rank = (c: DuplicateCandidate) => c.score + (c.reasons.includes('NEARBY_GPS') ? 0.05 : 0);
    return candidates.sort((a, b) => rank(b) - rank(a)).slice(0, MAX_CANDIDATES);
  }
}
