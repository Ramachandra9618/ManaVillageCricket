import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AppException, ErrorCode } from '../common/app-exception';
import type { RequestMeta } from '../common/auth-context';
import { ApplicationSetting } from '../entities/village.entities';

/** Known settings with validation rules. Unknown keys cannot be written. */
export const SETTING_RULES: Record<string, { min: number; max: number; fallback: number }> = {
  'duplicate.nameSimilarityThreshold': { min: 0.2, max: 0.95, fallback: 0.45 },
  'duplicate.gpsRadiusKm': { min: 0.1, max: 50, fallback: 5 },
};

@Injectable()
export class SettingsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async getNumber(key: keyof typeof SETTING_RULES | string): Promise<number> {
    const rule = SETTING_RULES[key];
    const row = await this.dataSource.getRepository(ApplicationSetting).findOneBy({ key });
    const value = Number(row?.value);
    return Number.isFinite(value) ? value : (rule?.fallback ?? NaN);
  }

  list() {
    return this.dataSource.getRepository(ApplicationSetting).find({ order: { key: 'ASC' } });
  }

  async update(key: string, value: unknown, actorUserId: string, meta: RequestMeta) {
    const rule = SETTING_RULES[key];
    if (!rule) throw AppException.notFound(`Setting ${key}`);
    if (typeof value !== 'number' || !Number.isFinite(value) || value < rule.min || value > rule.max) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        `${key} must be a number between ${rule.min} and ${rule.max}`,
      );
    }
    return this.dataSource.transaction(async (m) => {
      const repo = m.getRepository(ApplicationSetting);
      const existing = await repo.findOneBy({ key });
      if (!existing) throw AppException.notFound(`Setting ${key}`);
      const previous = existing.value;
      existing.value = value;
      existing.updatedBy = actorUserId;
      await repo.save(existing);
      await this.audit.log(
        { actorUserId, action: 'SETTING_UPDATED', entityType: 'application_setting', entityId: key, metadata: { previous, value }, meta },
        m,
      );
      return existing;
    });
  }
}
