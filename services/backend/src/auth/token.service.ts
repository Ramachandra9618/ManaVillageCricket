import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AppException, ErrorCode } from '../common/app-exception';
import type { RequestMeta } from '../common/auth-context';
import { APP_CONFIG, AppConfig } from '../config/app-config';
import { User, UserSession } from '../entities/user.entities';

export interface TokenPair {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: string;
}

export interface AccessTokenPayload {
  sub: string;
  sid: string;
}

/** A replay of the just-rotated token within this window is a concurrent-refresh race (e.g. two tabs), not theft. */
export const REFRESH_RACE_GRACE_MS = 10_000;

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const safeEqualHex = (a: string | null, b: string) =>
  !!a && a.length === b.length && timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));

/**
 * Access tokens: short-lived JWT (sub + sid).
 * Refresh tokens: opaque "<sessionId>.<secret>", stored hashed, rotated on every use;
 * presenting an already-rotated token revokes the session (token theft detection).
 */
@Injectable()
export class TokenService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
  ) {}

  private signAccess(userId: string, sessionId: string): string {
    return this.jwt.sign({ sub: userId, sid: sessionId } satisfies AccessTokenPayload, {
      secret: this.config.jwt.accessSecret,
      expiresIn: this.config.jwt.accessTtlSeconds,
      algorithm: 'HS256',
    });
  }

  verifyAccess(token: string): AccessTokenPayload {
    return this.jwt.verify<AccessTokenPayload>(token, { secret: this.config.jwt.accessSecret, algorithms: ['HS256'] });
  }

  async createSession(userId: string, meta: RequestMeta, deviceName: string | null, manager?: EntityManager, authMethod: 'OTP' | 'PIN' = 'OTP'): Promise<TokenPair> {
    const m = manager ?? this.dataSource.manager;
    const id = randomUUID();
    const secret = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.config.refreshTokenTtlDays * 86_400_000);
    await m.insert(UserSession, {
      id,
      userId,
      refreshTokenHash: sha256(secret),
      previousRefreshTokenHash: null,
      deviceName,
      userAgent: meta.userAgent,
      ip: meta.ip,
      lastUsedAt: new Date(),
      expiresAt,
      authMethod,
    });
    return this.pair(userId, id, secret, expiresAt);
  }

  private pair(userId: string, sessionId: string, secret: string, expiresAt: Date): TokenPair {
    return {
      accessToken: this.signAccess(userId, sessionId),
      accessTokenExpiresIn: this.config.jwt.accessTtlSeconds,
      refreshToken: `${sessionId}.${secret}`,
      refreshTokenExpiresAt: expiresAt.toISOString(),
    };
  }

  async refresh(refreshToken: string, meta: RequestMeta): Promise<TokenPair> {
    const invalid = () =>
      new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.INVALID_REFRESH_TOKEN, 'Session expired. Please log in again.');
    const [sessionId, secret] = (refreshToken ?? '').split('.');
    if (!sessionId || !secret || !/^[0-9a-f-]{36}$/i.test(sessionId)) throw invalid();

    const result = await this.dataSource.transaction(async (m) => {
      const session = await m
        .getRepository(UserSession)
        .createQueryBuilder('s')
        .setLock('pessimistic_write')
        .where('s.id = :sessionId', { sessionId })
        .getOne();
      if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) return null;

      const presented = sha256(secret);
      if (safeEqualHex(session.previousRefreshTokenHash, presented)) {
        if (Date.now() - session.lastUsedAt.getTime() < REFRESH_RACE_GRACE_MS) return 'RACE' as const;
        await m.update(UserSession, { id: session.id }, { revokedAt: new Date(), revokeReason: 'REFRESH_TOKEN_REUSE' });
        await this.audit.log(
          { actorUserId: session.userId, action: 'AUTH_REFRESH_REUSE_DETECTED', entityType: 'user_session', entityId: session.id, meta },
          m,
        );
        return null;
      }
      if (!safeEqualHex(session.refreshTokenHash, presented)) return null;

      const user = await m.getRepository(User).findOneBy({ id: session.userId });
      if (!user || user.status !== 'ACTIVE') return null;

      const nextSecret = randomBytes(32).toString('base64url');
      await m.update(
        UserSession,
        { id: session.id },
        { previousRefreshTokenHash: session.refreshTokenHash, refreshTokenHash: sha256(nextSecret), lastUsedAt: new Date() },
      );
      return this.pair(session.userId, session.id, nextSecret, session.expiresAt);
    });
    if (result === 'RACE') {
      throw new AppException(HttpStatus.CONFLICT, ErrorCode.REFRESH_RACE, 'Session was refreshed by another request; retry with the latest tokens.');
    }
    if (!result) throw invalid();
    return result;
  }

  async revokeSession(sessionId: string, reason: string, manager?: EntityManager): Promise<void> {
    const m = manager ?? this.dataSource.manager;
    await m.update(UserSession, { id: sessionId, revokedAt: IsNull() }, { revokedAt: new Date(), revokeReason: reason });
  }

  async revokeAllForUser(userId: string, reason: string, manager?: EntityManager): Promise<void> {
    const m = manager ?? this.dataSource.manager;
    await m.update(UserSession, { userId, revokedAt: IsNull() }, { revokedAt: new Date(), revokeReason: reason });
  }
}
