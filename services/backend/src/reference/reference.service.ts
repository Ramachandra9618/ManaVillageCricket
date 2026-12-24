import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { AppException, ErrorCode } from '../common/app-exception';
import { STATE_CODES } from './indian-states';

export interface AdminArea {
  code: number;
  name: string;
}

export interface ResolvedLocation {
  districtCode: number;
  district: string;
  mandalCode: number;
  mandal: string;
}

/** Official districts and sub-districts (LGD). See migration 1766500000000-LgdAdminAreas. */
@Injectable()
export class ReferenceService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async districts(stateCode: string): Promise<AdminArea[]> {
    if (!STATE_CODES.includes(stateCode)) throw AppException.notFound('State');
    return this.dataSource.query(`SELECT code, name FROM lgd_districts WHERE state_code = $1 AND is_active ORDER BY name`, [stateCode]);
  }

  async mandals(districtCode: number): Promise<AdminArea[]> {
    const [district] = await this.dataSource.query(`SELECT 1 FROM lgd_districts WHERE code = $1 AND is_active`, [districtCode]);
    if (!district) throw AppException.notFound('District');
    return this.dataSource.query(`SELECT code, name FROM lgd_subdistricts WHERE district_code = $1 AND is_active ORDER BY name`, [districtCode]);
  }

  /** Checks that the district is in the state and the mandal is in the district; returns the official names. */
  async resolveLocation(stateCode: string, districtCode: number, mandalCode: number, manager?: EntityManager): Promise<ResolvedLocation> {
    const [row]: Array<{ district: string; mandal: string }> = await (manager ?? this.dataSource.manager).query(
      `SELECT d.name AS district, s.name AS mandal
         FROM lgd_subdistricts s JOIN lgd_districts d ON d.code = s.district_code
        WHERE s.code = $3 AND d.code = $2 AND d.state_code = $1 AND s.is_active AND d.is_active`,
      [stateCode, districtCode, mandalCode],
    );
    if (!row) {
      throw AppException.badRequest(ErrorCode.INVALID_LOCATION, 'Choose the district and mandal from the lists for the selected state');
    }
    return { districtCode, district: row.district, mandalCode, mandal: row.mandal };
  }
}
