import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'crypto';
import { DataSource, IsNull } from 'typeorm';
import { AppException, ErrorCode } from '../common/app-exception';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import { OtpPurpose, OtpVerification } from '../entities/user.entities';
import { SMS_SENDER, SmsSender } from './sms/sms-sender';

export interface OtpSendResult {
  expiresInSeconds: number;
  resendAfterSeconds: number;
  /** Only present when OTP_DEV_ECHO=true (never in production). */
  devOtp?: string;
}

/** OTP lifecycle: generation, hashed storage, cooldown/quota, expiry, attempt limits. */
@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
  ) {}

  hash(otpId: string, phone: string, code: string): string {
    return createHmac('sha256', this.config.otp.pepper).update(`${otpId}:${phone}:${code}`).digest('hex');
  }

  async send(phone: string, purpose: OtpPurpose, ip: string | null, userId: string | null = null): Promise<OtpSendResult> {
    const { ttlSeconds, resendCooldownSeconds, maxSendsPerHour, maxAttempts } = this.config.otp;
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const id = randomUUID();

    await this.dataSource.transaction(async (m) => {
      // Serialise sends per phone so concurrent requests cannot bypass cooldown/quota.
      await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`otp:${phone}`]);

      const [stats]: Array<{ last_at: Date | null; hour_count: string }> = await m.query(
        `SELECT max(created_at) AS last_at,
                count(*) FILTER (WHERE created_at > now() - interval '1 hour') AS hour_count
           FROM otp_verifications WHERE phone_e164 = $1 AND purpose = $2`,
        [phone, purpose],
      );
      if (stats.last_at) {
        const elapsed = (Date.now() - new Date(stats.last_at).getTime()) / 1000;
        if (elapsed < resendCooldownSeconds) {
          throw new AppException(HttpStatus.TOO_MANY_REQUESTS, ErrorCode.OTP_COOLDOWN, 'Please wait before requesting another OTP', {
            retryAfterSeconds: Math.ceil(resendCooldownSeconds - elapsed),
          });
        }
      }
      if (Number(stats.hour_count) >= maxSendsPerHour) {
        throw new AppException(
          HttpStatus.TOO_MANY_REQUESTS,
          ErrorCode.OTP_QUOTA_EXCEEDED,
          'Too many OTP requests for this number. Try again later.',
        );
      }

      await m.update(
        OtpVerification,
        { phoneE164: phone, purpose, consumedAt: IsNull(), invalidatedAt: IsNull() },
        { invalidatedAt: new Date() },
      );
      await m.insert(OtpVerification, {
        id,
        phoneE164: phone,
        purpose,
        userId,
        codeHash: this.hash(id, phone, code),
        expiresAt: new Date(Date.now() + ttlSeconds * 1000),
        attempts: 0,
        maxAttempts,
        requestIp: ip,
      });
    });

    try {
      await this.sms.send(phone, `${code} is your Mana Village Cricket verification code. It expires in ${Math.round(ttlSeconds / 60)} minutes. Do not share it.`);
    } catch {
      // Not sent: forget this code, so the user can try again at once (no resend wait for an SMS that never left).
      await this.dataSource.getRepository(OtpVerification).delete({ id });
      throw new AppException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SMS_UNAVAILABLE, 'We could not send the code right now. Please try again in a minute.');
    }

    return {
      expiresInSeconds: ttlSeconds,
      resendAfterSeconds: resendCooldownSeconds,
      ...(this.config.otp.devEcho && !this.config.isProduction ? { devOtp: code } : {}),
    };
  }

  /** Verifies and consumes the latest active OTP. Failed attempts are persisted even though the call throws. */
  async verify(phone: string, code: string, purpose: OtpPurpose): Promise<void> {
    const outcome = await this.dataSource.transaction(async (m) => {
      const otp = await m
        .getRepository(OtpVerification)
        .createQueryBuilder('o')
        .setLock('pessimistic_write')
        .where('o.phone_e164 = :phone AND o.purpose = :purpose AND o.consumed_at IS NULL AND o.invalidated_at IS NULL', { phone, purpose })
        .orderBy('o.created_at', 'DESC')
        .limit(1)
        .getOne();

      if (!otp) return { error: ErrorCode.OTP_INVALID, message: 'No active OTP. Request a new code.' } as const;
      if (otp.expiresAt.getTime() <= Date.now()) {
        await m.update(OtpVerification, { id: otp.id }, { invalidatedAt: new Date() });
        return { error: ErrorCode.OTP_EXPIRED, message: 'OTP has expired. Request a new code.' } as const;
      }

      const expected = Buffer.from(otp.codeHash, 'hex');
      const actual = Buffer.from(this.hash(otp.id, phone, code), 'hex');
      if (!timingSafeEqual(expected, actual)) {
        const attempts = otp.attempts + 1;
        const exhausted = attempts >= otp.maxAttempts;
        await m.update(OtpVerification, { id: otp.id }, { attempts, ...(exhausted ? { invalidatedAt: new Date() } : {}) });
        return exhausted
          ? ({ error: ErrorCode.OTP_ATTEMPTS_EXCEEDED, message: 'Too many incorrect attempts. Request a new code.' } as const)
          : ({ error: ErrorCode.OTP_INVALID, message: 'Incorrect OTP', remainingAttempts: otp.maxAttempts - attempts } as const);
      }

      await m.update(OtpVerification, { id: otp.id }, { consumedAt: new Date(), attempts: otp.attempts + 1 });
      return { error: null } as const;
    });

    if (outcome.error) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        outcome.error,
        outcome.message,
        'remainingAttempts' in outcome ? { remainingAttempts: outcome.remainingAttempts } : undefined,
      );
    }
  }
}
