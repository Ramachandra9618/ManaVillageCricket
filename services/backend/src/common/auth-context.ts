import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { User } from '../entities/user.entities';

export interface AuthContext {
  user: User;
  sessionId: string;
  permissions: string[];
}

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

export type AuthedRequest = Request & { auth?: AuthContext };

export const IS_PUBLIC = 'mvc:isPublic';
export const OPTIONAL_AUTH = 'mvc:optionalAuth';
export const REQUIRED_PERMISSIONS = 'mvc:requiredPermissions';

/** Route does not require authentication. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Route is public, but the caller's identity is attached when a valid token is sent. */
export const OptionalAuth = () => SetMetadata(OPTIONAL_AUTH, true);
/** Route requires all listed platform permissions (checked server-side by PermissionsGuard). */
export const RequirePermissions = (...permissions: string[]) => SetMetadata(REQUIRED_PERMISSIONS, permissions);

export const CurrentAuth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext | undefined => {
  return ctx.switchToHttp().getRequest<AuthedRequest>().auth;
});

export function requestMeta(req: Request): RequestMeta {
  const ua = req.headers['user-agent'];
  return { ip: req.ip ?? null, userAgent: typeof ua === 'string' ? ua.slice(0, 400) : null };
}

export const ReqMeta = createParamDecorator((_: unknown, ctx: ExecutionContext): RequestMeta => {
  return requestMeta(ctx.switchToHttp().getRequest<Request>());
});
