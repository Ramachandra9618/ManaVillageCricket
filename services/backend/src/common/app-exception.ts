import { HttpException, HttpStatus } from '@nestjs/common';

/** Stable, machine-readable error codes returned in the `code` field of every error response. */
export const ErrorCode = {
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL: 'INTERNAL',
  INVALID_PHONE: 'INVALID_PHONE',
  OTP_COOLDOWN: 'OTP_COOLDOWN',
  OTP_QUOTA_EXCEEDED: 'OTP_QUOTA_EXCEEDED',
  OTP_INVALID: 'OTP_INVALID',
  OTP_EXPIRED: 'OTP_EXPIRED',
  OTP_ATTEMPTS_EXCEEDED: 'OTP_ATTEMPTS_EXCEEDED',
  SMS_UNAVAILABLE: 'SMS_UNAVAILABLE',
  PHONE_VERIFICATION_OFF: 'PHONE_VERIFICATION_OFF',
  PHONE_REGISTERED: 'PHONE_REGISTERED',
  INVALID_REFRESH_TOKEN: 'INVALID_REFRESH_TOKEN',
  REFRESH_RACE: 'REFRESH_RACE',
  ACCOUNT_SUSPENDED: 'ACCOUNT_SUSPENDED',
  PHONE_IN_USE: 'PHONE_IN_USE',
  EMAIL_IN_USE: 'EMAIL_IN_USE',
  PROFILE_INCOMPLETE: 'PROFILE_INCOMPLETE',
  INVALID_LOCATION: 'INVALID_LOCATION',
  VILLAGE_EXACT_DUPLICATE: 'VILLAGE_EXACT_DUPLICATE',
  VILLAGE_POSSIBLE_DUPLICATE: 'VILLAGE_POSSIBLE_DUPLICATE',
  VILLAGE_NOT_ACCEPTING_MEMBERS: 'VILLAGE_NOT_ACCEPTING_MEMBERS',
  MEMBERSHIP_EXISTS: 'MEMBERSHIP_EXISTS',
  ACCESS_REQUEST_EXISTS: 'ACCESS_REQUEST_EXISTS',
  INVALID_STATE_TRANSITION: 'INVALID_STATE_TRANSITION',
  OWNER_CANNOT_LEAVE: 'OWNER_CANNOT_LEAVE',
  LAST_ADMIN: 'LAST_ADMIN',
  VILLAGE_NOT_ACTIVE: 'VILLAGE_NOT_ACTIVE',
  PLAYER_EXISTS: 'PLAYER_EXISTS',
  PLAYER_POSSIBLE_DUPLICATE: 'PLAYER_POSSIBLE_DUPLICATE',
  PLAYER_NOT_ELIGIBLE: 'PLAYER_NOT_ELIGIBLE',
  TEAM_NAME_TAKEN: 'TEAM_NAME_TAKEN',
  ALREADY_IN_TEAM: 'ALREADY_IN_TEAM',
  NOT_IN_TEAM: 'NOT_IN_TEAM',
  MATCH_NOT_READY: 'MATCH_NOT_READY',
  MATCH_LOCKED: 'MATCH_LOCKED',
  INVITATION_CLOSED: 'INVITATION_CLOSED',
  TEAM_NOT_AVAILABLE: 'TEAM_NOT_AVAILABLE',
  SCORING_NOT_ALLOWED: 'SCORING_NOT_ALLOWED',
  STALE_SCORE: 'STALE_SCORE',
  INNINGS_COMPLETE: 'INNINGS_COMPLETE',
  INVALID_DELIVERY: 'INVALID_DELIVERY',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  PIN_LOCKED: 'PIN_LOCKED',
  WEAK_PIN: 'WEAK_PIN',
  CURRENT_PIN_REQUIRED: 'CURRENT_PIN_REQUIRED',
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export class AppException extends HttpException {
  constructor(
    status: HttpStatus,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super({ code, message, details }, status);
  }

  static notFound(what: string) {
    return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, `${what} not found`);
  }

  static forbidden(message = 'You are not allowed to perform this action') {
    return new AppException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, message);
  }

  static conflict(code: ErrorCode, message: string, details?: unknown) {
    return new AppException(HttpStatus.CONFLICT, code, message, details);
  }

  static badRequest(code: ErrorCode, message: string, details?: unknown) {
    return new AppException(HttpStatus.BAD_REQUEST, code, message, details);
  }
}
