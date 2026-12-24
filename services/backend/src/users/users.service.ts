import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull, Not } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { OtpService } from '../auth/otp.service';
import { normalizePhone } from '../auth/phone';
import { TokenService } from '../auth/token.service';
import { AppException, ErrorCode } from '../common/app-exception';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import type { AuthContext, RequestMeta } from '../common/auth-context';
import { User, UserSession } from '../entities/user.entities';
import { stateName } from '../reference/indian-states';
import { UpdateProfileDto } from './dto/users.dto';
import { toUserDto } from './user.mapper';

const isUniqueViolation = (e: unknown, constraint: string) =>
  (e as { code?: string; constraint?: string })?.code === '23505' &&
  (e as { constraint?: string }).constraint === constraint;

@Injectable()
export class UsersService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly otp: OtpService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async updateProfile(auth: AuthContext, dto: UpdateProfileDto, meta: RequestMeta) {
    const user = auth.user;
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    if (dto.fullName !== undefined && dto.fullName !== user.fullName) {
      changes.fullName = { from: user.fullName, to: dto.fullName };
      user.fullName = dto.fullName;
    }
    if (dto.email !== undefined && dto.email !== user.email) {
      changes.email = { from: user.email ? 'set' : null, to: dto.email ? 'set' : null };
      user.email = dto.email ? dto.email.toLowerCase() : null;
    }
    if (!Object.keys(changes).length) return toUserDto(user);
    try {
      await this.dataSource.transaction(async (m) => {
        await m.save(User, user);
        await this.audit.log({ actorUserId: user.id, action: 'USER_PROFILE_UPDATED', entityType: 'user', entityId: user.id, metadata: changes, meta }, m);
      });
    } catch (e) {
      if (isUniqueViolation(e, 'uq_users_email')) {
        throw AppException.conflict(ErrorCode.EMAIL_IN_USE, 'This email is already used by another account');
      }
      throw e;
    }
    return toUserDto(user);
  }

  /** Villages the user belongs to or administers, with their membership/admin status. */
  async myVillages(userId: string) {
    const rows: Array<Record<string, unknown>> = await this.dataSource.query(
      `SELECT v.id, v.name, v.state_code, v.district, v.mandal, v.status AS village_status,
              vm.id AS membership_id, vm.status AS membership_status, vm.requested_at,
              va.role AS admin_role
         FROM villages v
         LEFT JOIN LATERAL (
           SELECT id, status, requested_at FROM village_members
            WHERE village_id = v.id AND user_id = $1
            ORDER BY requested_at DESC LIMIT 1) vm ON true
         LEFT JOIN village_admins va ON va.village_id = v.id AND va.user_id = $1 AND va.revoked_at IS NULL
        WHERE (vm.id IS NOT NULL AND vm.status <> 'LEFT') OR va.id IS NOT NULL
        ORDER BY (va.id IS NOT NULL) DESC, v.name`,
      [userId],
    );
    return rows.map((r) => ({
      village: {
        id: r.id,
        name: r.name,
        stateCode: r.state_code,
        stateName: stateName(r.state_code as string),
        district: r.district,
        mandal: r.mandal,
        status: r.village_status,
      },
      membershipId: r.membership_id,
      membershipStatus: r.membership_status,
      requestedAt: r.requested_at,
      adminRole: r.admin_role ?? null,
    }));
  }

  async sessions(auth: AuthContext) {
    const rows = await this.dataSource.getRepository(UserSession).find({
      where: { userId: auth.user.id, revokedAt: IsNull() },
      order: { lastUsedAt: 'DESC' },
    });
    return rows
      .filter((s) => s.expiresAt.getTime() > Date.now())
      .map((s) => ({
        id: s.id,
        deviceName: s.deviceName,
        userAgent: s.userAgent,
        createdAt: s.createdAt,
        lastUsedAt: s.lastUsedAt,
        current: s.id === auth.sessionId,
      }));
  }

  async revokeSession(auth: AuthContext, sessionId: string, meta: RequestMeta) {
    const session = await this.dataSource.getRepository(UserSession).findOneBy({ id: sessionId, userId: auth.user.id });
    if (!session) throw AppException.notFound('Session');
    await this.tokens.revokeSession(sessionId, 'USER_REVOKED');
    await this.audit.log({ actorUserId: auth.user.id, action: 'AUTH_SESSION_REVOKED', entityType: 'user_session', entityId: sessionId, meta });
  }

  /** Account recovery / number change: OTP goes to the NEW number. */
  async sendPhoneChangeOtp(auth: AuthContext, rawPhone: string, meta: RequestMeta) {
    if (this.config.phoneVerification !== 'sms') {
      throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.PHONE_VERIFICATION_OFF, 'Changing your mobile number needs codes by SMS, which are switched off. Ask a platform admin.');
    }
    const phone = normalizePhone(rawPhone);
    await this.assertPhoneAvailable(phone, auth.user.id);
    const result = await this.otp.send(phone, 'CHANGE_PHONE', meta.ip, auth.user.id);
    return { phone, ...result };
  }

  async verifyPhoneChange(auth: AuthContext, rawPhone: string, code: string, meta: RequestMeta) {
    const phone = normalizePhone(rawPhone);
    await this.assertPhoneAvailable(phone, auth.user.id);
    await this.otp.verify(phone, code, 'CHANGE_PHONE');
    const user = auth.user;
    const previous = user.phoneE164;
    user.phoneE164 = phone;
    try {
      await this.dataSource.transaction(async (m) => {
        await m.save(User, user);
        // Other devices must log in again with the new number.
        await m.update(UserSession, { userId: user.id, revokedAt: IsNull(), id: Not(auth.sessionId) }, { revokedAt: new Date(), revokeReason: 'PHONE_CHANGED' });
        await this.audit.log(
          { actorUserId: user.id, action: 'USER_PHONE_CHANGED', entityType: 'user', entityId: user.id, metadata: { fromLast4: previous.slice(-4), toLast4: phone.slice(-4) }, meta },
          m,
        );
      });
    } catch (e) {
      if (isUniqueViolation(e, 'uq_users_phone')) throw AppException.conflict(ErrorCode.PHONE_IN_USE, 'This number belongs to another account');
      throw e;
    }
    return toUserDto(user);
  }

  private async assertPhoneAvailable(phone: string, userId: string) {
    const owner = await this.dataSource.getRepository(User).findOneBy({ phoneE164: phone });
    if (owner && owner.id !== userId) throw AppException.conflict(ErrorCode.PHONE_IN_USE, 'This number belongs to another account');
    if (owner && owner.id === userId) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'This is already your number');
  }
}
