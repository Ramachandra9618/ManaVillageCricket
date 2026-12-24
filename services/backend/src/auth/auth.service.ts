import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AppException, ErrorCode } from '../common/app-exception';
import type { AuthContext, RequestMeta } from '../common/auth-context';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import { User, UserSession } from '../entities/user.entities';
import { RbacService } from '../rbac/rbac.service';
import { toUserDto } from '../users/user.mapper';
import { OtpService } from './otp.service';
import { normalizePhone } from './phone';
import { hashPin, PIN_LOCK_MINUTES, PIN_MAX_ATTEMPTS, verifyPin, weakPinReason } from './pin';
import { TokenService } from './token.service';

/** A PIN can be reset without the old one only this soon after an OTP login (the forgotten-PIN flow). */
const RESET_WINDOW_MS = 15 * 60_000;

@Injectable()
export class AuthService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly otp: OtpService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly rbac: RbacService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async me(auth: AuthContext) {
    const roles = await this.rbac.platformRoles(auth.user.id);
    return { user: toUserDto(auth.user), platformRoles: roles, permissions: auth.permissions, isPlatformAdmin: roles.includes('SUPER_ADMIN') };
  }

  async sendLoginOtp(rawPhone: string, meta: RequestMeta) {
    const phone = normalizePhone(rawPhone);
    const result = await this.otp.send(phone, 'LOGIN', meta.ip);
    await this.audit.log({ actorUserId: null, action: 'AUTH_OTP_SENT', entityType: 'phone', entityId: null, metadata: { purpose: 'LOGIN' }, meta });
    return { phone, ...result };
  }

  /** Verifies the OTP, registers the user on first login, and opens a session. */
  async verifyLoginOtp(rawPhone: string, code: string, deviceName: string | undefined, meta: RequestMeta) {
    const phone = normalizePhone(rawPhone);
    try {
      await this.otp.verify(phone, code, 'LOGIN');
    } catch (e) {
      await this.audit.log({ actorUserId: null, action: 'AUTH_LOGIN_FAILED', entityType: 'phone', metadata: { reason: (e as AppException).code }, meta });
      throw e;
    }

    return this.dataSource.transaction(async (m) => {
      const inserted: Array<{ id: string }> = await m.query(
        `INSERT INTO users (phone_e164, status) VALUES ($1, 'ACTIVE') ON CONFLICT (phone_e164) DO NOTHING RETURNING id`,
        [phone],
      );
      const isNewUser = inserted.length > 0;
      const user = await m.getRepository(User).findOneByOrFail({ phoneE164: phone });
      if (user.status !== 'ACTIVE') {
        throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.ACCOUNT_SUSPENDED, 'This account is suspended. Contact support.');
      }
      user.lastLoginAt = new Date();
      await m.save(user);
      const tokens = await this.tokens.createSession(user.id, meta, deviceName ?? null, m);
      if (isNewUser) {
        await this.audit.log({ actorUserId: user.id, action: 'USER_REGISTERED', entityType: 'user', entityId: user.id, meta }, m);
      }
      await this.audit.log({ actorUserId: user.id, action: 'AUTH_LOGIN_SUCCESS', entityType: 'user', entityId: user.id, meta }, m);
      return { ...tokens, isNewUser, user: toUserDto(user) };
    });
  }

  /**
   * Mobile number + PIN. Unknown numbers, accounts without a PIN and wrong PINs all get the same answer, so the
   * response does not reveal who is registered. After PIN_MAX_ATTEMPTS wrong PINs, PIN login is locked for
   * PIN_LOCK_MINUTES; OTP login (and a PIN reset) still works.
   */
  async loginWithPin(rawPhone: string, pin: string, deviceName: string | undefined, meta: RequestMeta) {
    const phone = normalizePhone(rawPhone);
    const [row]: Array<{ id: string; pin_hash: string | null; pin_locked_until: Date | null }> = await this.dataSource.query(
      `SELECT id, pin_hash, pin_locked_until FROM users WHERE phone_e164 = $1`,
      [phone],
    );
    if (row?.pin_locked_until && row.pin_locked_until > new Date()) {
      const minutes = Math.ceil((row.pin_locked_until.getTime() - Date.now()) / 60_000);
      throw new AppException(
        HttpStatus.TOO_MANY_REQUESTS,
        ErrorCode.PIN_LOCKED,
        `Too many wrong PINs. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}, or log in with an OTP.`,
        { lockedUntil: row.pin_locked_until.toISOString() },
      );
    }
    const ok = await verifyPin(pin, row?.pin_hash ?? null, this.config.otp.pepper);
    if (!ok) {
      if (row?.pin_hash) {
        await this.dataSource.query(
          `UPDATE users SET pin_failed_attempts = CASE WHEN pin_failed_attempts + 1 >= $2 THEN 0 ELSE pin_failed_attempts + 1 END,
                  pin_locked_until = CASE WHEN pin_failed_attempts + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE pin_locked_until END
            WHERE id = $1`,
          [row.id, PIN_MAX_ATTEMPTS, PIN_LOCK_MINUTES],
        );
      }
      await this.audit.log({ actorUserId: row?.id ?? null, action: 'AUTH_LOGIN_FAILED', entityType: 'phone', metadata: { method: 'PIN', reason: row?.pin_hash ? 'WRONG_PIN' : 'NO_PIN' }, meta });
      throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.INVALID_CREDENTIALS, 'Mobile number or PIN is incorrect. New here, or no PIN yet? Continue with OTP.');
    }
    return this.dataSource.transaction(async (m) => {
      const user = await m.getRepository(User).findOneByOrFail({ id: row.id });
      if (user.status !== 'ACTIVE') {
        throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.ACCOUNT_SUSPENDED, 'This account is suspended. Contact support.');
      }
      const now = new Date();
      await m.update(User, { id: user.id }, { lastLoginAt: now, pinFailedAttempts: 0, pinLockedUntil: null });
      const tokens = await this.tokens.createSession(user.id, meta, deviceName ?? null, m, 'PIN');
      await this.audit.log({ actorUserId: user.id, action: 'AUTH_LOGIN_SUCCESS', entityType: 'user', entityId: user.id, metadata: { method: 'PIN' }, meta }, m);
      return { ...tokens, isNewUser: false, user: toUserDto({ ...user, lastLoginAt: now }) };
    });
  }

  /**
   * Sets or changes the login PIN. A first PIN needs nothing more. Changing it needs the current PIN, unless this
   * session was opened with an OTP in the last 15 minutes (forgotten PIN). After a change, every other session is
   * signed out.
   */
  async setPin(auth: AuthContext, pin: string, currentPin: string | undefined, meta: RequestMeta) {
    const weak = weakPinReason(pin);
    if (weak) throw AppException.badRequest(ErrorCode.WEAK_PIN, weak);
    const [row]: Array<{ pin_hash: string | null }> = await this.dataSource.query(`SELECT pin_hash FROM users WHERE id = $1`, [auth.user.id]);
    const changing = !!row?.pin_hash;
    if (changing) {
      const session = await this.dataSource.getRepository(UserSession).findOneBy({ id: auth.sessionId });
      const freshOtp = session?.authMethod === 'OTP' && Date.now() - session.createdAt.getTime() < RESET_WINDOW_MS;
      if (!freshOtp) {
        if (!currentPin) throw AppException.badRequest(ErrorCode.CURRENT_PIN_REQUIRED, 'Enter your current PIN, or use "Forgot PIN" to reset it with an OTP');
        if (!(await verifyPin(currentPin, row.pin_hash, this.config.otp.pepper))) {
          throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.INVALID_CREDENTIALS, 'Your current PIN is incorrect');
        }
      }
    }
    const hash = await hashPin(pin, this.config.otp.pepper);
    await this.dataSource.transaction(async (m) => {
      await m.query(`UPDATE users SET pin_hash = $2, pin_set_at = now(), pin_failed_attempts = 0, pin_locked_until = NULL WHERE id = $1`, [auth.user.id, hash]);
      if (changing) {
        await m.query(`UPDATE user_sessions SET revoked_at = now(), revoke_reason = 'PIN_CHANGED' WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`, [
          auth.user.id,
          auth.sessionId,
        ]);
      }
      await this.audit.log({ actorUserId: auth.user.id, action: changing ? 'USER_PIN_CHANGED' : 'USER_PIN_SET', entityType: 'user', entityId: auth.user.id, meta }, m);
    });
    return { pinSet: true };
  }

  refresh(refreshToken: string, meta: RequestMeta) {
    return this.tokens.refresh(refreshToken, meta);
  }

  async logout(userId: string, sessionId: string, meta: RequestMeta) {
    await this.tokens.revokeSession(sessionId, 'LOGOUT');
    await this.audit.log({ actorUserId: userId, action: 'AUTH_LOGOUT', entityType: 'user_session', entityId: sessionId, meta });
  }
}
