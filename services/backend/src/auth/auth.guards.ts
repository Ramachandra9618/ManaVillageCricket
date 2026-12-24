import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppException, ErrorCode } from '../common/app-exception';
import { AuthedRequest, AuthContext, IS_PUBLIC, OPTIONAL_AUTH, REQUIRED_PERMISSIONS } from '../common/auth-context';
import { User, UserSession } from '../entities/user.entities';
import { RbacService } from '../rbac/rbac.service';
import { TokenService } from './token.service';

const unauthenticated = (message = 'Authentication required') =>
  new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHENTICATED, message);

/**
 * Global guard: every route requires a valid access token unless marked @Public/@OptionalAuth.
 * The session and user are re-checked on every request so logout and suspension take effect immediately.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly rbac: RbacService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets);
    const optional = this.reflector.getAllAndOverride<boolean>(OPTIONAL_AUTH, targets);
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();

    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : null;
    if (!token) {
      if (isPublic || optional) return true;
      throw unauthenticated();
    }
    if (isPublic) return true;

    try {
      req.auth = await this.authenticate(token);
    } catch (e) {
      if (optional) return true; // invalid token on an optional route: treat as anonymous
      throw e;
    }
    return true;
  }

  private async authenticate(token: string): Promise<AuthContext> {
    let payload;
    try {
      payload = this.tokens.verifyAccess(token);
    } catch {
      throw unauthenticated('Invalid or expired access token');
    }
    const session = await this.dataSource.getRepository(UserSession).findOneBy({ id: payload.sid });
    if (!session || session.userId !== payload.sub || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
      throw unauthenticated('Session is no longer valid');
    }
    const user = await this.dataSource.getRepository(User).findOneBy({ id: payload.sub });
    if (!user) throw unauthenticated();
    if (user.status !== 'ACTIVE') {
      throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.ACCOUNT_SUSPENDED, 'This account is suspended');
    }
    return { user, sessionId: session.id, permissions: await this.rbac.platformPermissions(user.id) };
  }
}

/** Enforces @RequirePermissions(...) using the platform permissions loaded by JwtAuthGuard. */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS, [ctx.getHandler(), ctx.getClass()]);
    if (!required?.length) return true;
    const auth = ctx.switchToHttp().getRequest<AuthedRequest>().auth;
    if (!auth) throw unauthenticated();
    if (!required.every((p) => auth.permissions.includes(p))) throw AppException.forbidden();
    return true;
  }
}
