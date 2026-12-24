import 'dotenv/config';

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  isProduction: boolean;
  port: number;
  apiPrefix: string;
  corsOrigins: string[];
  /** Number of reverse proxies in front of the API (Express "trust proxy"): 1 behind Caddy or Render. */
  trustProxy: number;
  /**
   * Shared with the website's server (BFF). When the website is hosted separately (e.g. Vercel), every request it
   * makes comes from its own IP; with this secret it may pass the visitor's real IP for rate limiting and audit.
   */
  bffSharedSecret: string | null;
  /** Per-IP request throttling. Always on in production; integration tests switch it off except where tested. */
  rateLimitEnabled: boolean;
  databaseUrl: string;
  jwt: { accessSecret: string; accessTtlSeconds: number };
  refreshTokenTtlDays: number;
  otp: {
    pepper: string;
    ttlSeconds: number;
    resendCooldownSeconds: number;
    maxSendsPerHour: number;
    maxAttempts: number;
    devEcho: boolean;
  };
  /**
   * How a mobile number is proven at sign-up. none: sign up with number + name + PIN, no SMS; a forgotten PIN is
   * reset with a one-time code from a village admin. sms: sign up and reset with an OTP by SMS.
   */
  phoneVerification: 'none' | 'sms';
  sms: {
    /** console: development log only. android-gateway: the open-source "SMS Gateway for Android" app (sms-gate.app). */
    provider: 'console' | 'android-gateway';
    gateway: { url: string; username: string; password: string } | null;
  };
}

function required(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key];
  if (!value || value.trim() === '') {
    throw new Error(`Missing required environment variable ${key}`);
  }
  return value.trim();
}

function int(env: NodeJS.ProcessEnv, key: string, fallback: number, min = 1): number {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min) {
    throw new Error(`Environment variable ${key} must be an integer >= ${min}`);
  }
  return value;
}

/**
 * Loads and validates configuration from environment variables.
 * Production boot fails on weak secrets or development-only settings.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = (env.NODE_ENV ?? 'development') as AppConfig['nodeEnv'];
  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    throw new Error(`NODE_ENV must be development, test or production (got ${nodeEnv})`);
  }
  const isProduction = nodeEnv === 'production';
  const databaseUrl =
    nodeEnv === 'test' && env.TEST_DATABASE_URL ? env.TEST_DATABASE_URL : required(env, 'DATABASE_URL');

  const smsProvider = (env.SMS_PROVIDER ?? 'console') as AppConfig['sms']['provider'];
  const phoneVerification = (env.PHONE_VERIFICATION ?? 'sms') as AppConfig['phoneVerification'];
  if (!['none', 'sms'].includes(phoneVerification)) {
    throw new Error(`PHONE_VERIFICATION must be none or sms (got ${phoneVerification})`);
  }
  if (!['console', 'android-gateway'].includes(smsProvider)) {
    throw new Error(`Unsupported SMS_PROVIDER "${smsProvider}". Use console (development) or android-gateway (deploy/README.md).`);
  }
  const gateway =
    smsProvider === 'android-gateway'
      ? {
          url: env.SMS_GATEWAY_URL?.trim() || 'https://api.sms-gate.app/3rdparty/v1/messages',
          username: required(env, 'SMS_GATEWAY_USERNAME'),
          password: required(env, 'SMS_GATEWAY_PASSWORD'),
        }
      : null;

  const config: AppConfig = {
    nodeEnv,
    isProduction,
    port: int(env, 'PORT', 4000),
    apiPrefix: 'api/v1',
    trustProxy: int(env, 'TRUST_PROXY', 1, 0),
    bffSharedSecret: env.BFF_SHARED_SECRET?.trim() || null,
    corsOrigins: (env.CORS_ORIGINS ?? '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    rateLimitEnabled: env.RATE_LIMIT_ENABLED !== 'false',
    databaseUrl,
    jwt: {
      accessSecret: required(env, 'JWT_ACCESS_SECRET'),
      accessTtlSeconds: int(env, 'JWT_ACCESS_TTL_SECONDS', 900, 60),
    },
    refreshTokenTtlDays: int(env, 'REFRESH_TOKEN_TTL_DAYS', 30),
    otp: {
      pepper: required(env, 'OTP_PEPPER'),
      ttlSeconds: int(env, 'OTP_TTL_SECONDS', 300, 30),
      resendCooldownSeconds: int(env, 'OTP_RESEND_COOLDOWN_SECONDS', 30, 0),
      maxSendsPerHour: int(env, 'OTP_MAX_SENDS_PER_HOUR', 5),
      maxAttempts: int(env, 'OTP_MAX_ATTEMPTS', 5),
      devEcho: env.OTP_DEV_ECHO === 'true',
    },
    phoneVerification,
    sms: { provider: smsProvider, gateway },
  };

  if (isProduction) {
    const problems: string[] = [];
    if (config.jwt.accessSecret.length < 32 || config.jwt.accessSecret.startsWith('dev-only')) {
      problems.push('JWT_ACCESS_SECRET must be a random value of at least 32 characters');
    }
    if (config.otp.pepper.length < 32 || config.otp.pepper.startsWith('dev-only')) {
      problems.push('OTP_PEPPER must be a random value of at least 32 characters');
    }
    if (!config.rateLimitEnabled) problems.push('RATE_LIMIT_ENABLED must not be false in production');
    if (config.bffSharedSecret && config.bffSharedSecret.length < 32) problems.push('BFF_SHARED_SECRET must be a random value of at least 32 characters');
    if (config.otp.devEcho) problems.push('OTP_DEV_ECHO must not be enabled in production');
    if (config.phoneVerification === 'sms' && config.sms.provider === 'console') {
      problems.push('SMS_PROVIDER=console is not allowed in production (or set PHONE_VERIFICATION=none)');
    }
    if (problems.length) throw new Error(`Invalid production configuration:\n - ${problems.join('\n - ')}`);
  }
  return config;
}

export const APP_CONFIG = Symbol('APP_CONFIG');
