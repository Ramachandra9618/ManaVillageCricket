import 'reflect-metadata';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { SMS_SENDER, SmsSender } from '../../src/auth/sms/sms-sender';
import { configureApp } from '../../src/bootstrap';
import { loadConfig } from '../../src/config/app-config';
import lgdSnapshot from '../../src/database/seeds/lgd-snapshot.json';
import { districtKey, mandalKey } from '../../src/villages/identity/village-identity';

/**
 * Captures outgoing SMS so tests can read the real OTP the server generated.
 * This replaces only the external SMS gateway; all other behaviour (DB, hashing, limits) is real.
 */
export class CapturingSms implements SmsSender {
  readonly sent: Array<{ phone: string; message: string }> = [];
  /** Set to make the next send fail, like an offline SMS gateway. */
  failNext = false;
  async send(phone: string, message: string) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('SMS gateway unreachable');
    }
    this.sent.push({ phone, message });
  }
  lastCode(phone: string): string {
    const msg = [...this.sent].reverse().find((s) => s.phone === phone);
    if (!msg) throw new Error(`No SMS sent to ${phone}`);
    return msg.message.match(/\b(\d{6})\b/)![1];
  }
}

export interface TestContext {
  app: NestExpressApplication;
  http: ReturnType<typeof request>;
  ds: DataSource;
  sms: CapturingSms;
  close: () => Promise<void>;
}

export const API = '/api/v1';

export async function createTestContext(env: Record<string, string> = {}): Promise<TestContext> {
  const config = loadConfig({ ...process.env, NODE_ENV: 'test', OTP_DEV_ECHO: 'false', RATE_LIMIT_ENABLED: 'false', ...env });
  const sms = new CapturingSms();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] })
    .overrideProvider(SMS_SENDER)
    .useValue(sms)
    .compile();
  const app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ logger: ['error'] }), config);
  await app.init();
  const ds = app.get(DataSource);
  return { app, http: request(app.getHttpServer()), ds, sms, close: () => app.close() };
}

/** Removes all rows except reference data (roles, permissions, settings). */
export async function resetData(ds: DataSource) {
  await ds.query(`
    TRUNCATE audit_logs, pin_reset_codes, notifications, player_match_stats, match_results, ball_event_corrections, ball_events, innings, match_tosses, match_officials, match_scorers, match_squads, match_teams, matches,
             team_players, teams, players, village_access_requests, village_duplicate_candidates, village_registration_requests,
             village_members, village_admins, villages, user_roles, user_sessions, otp_verifications, users
    RESTART IDENTITY CASCADE`);
  // TRUNCATE users CASCADE also empties application_settings (updated_by FK): restore the seeded defaults.
  await ds.query(`
    INSERT INTO application_settings (key, value, description) VALUES
      ('duplicate.nameSimilarityThreshold', '0.45', 'Minimum name similarity score (0-1) for a possible-duplicate warning'),
      ('duplicate.gpsRadiusKm', '5', 'Radius in km within which villages with similar names are flagged as possible duplicates')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = NULL`);
}

const phoneBase = Math.floor(Math.random() * 90_000_000);
let phoneCounter = 0;
/** Unique, valid Indian mobile numbers (+91 97xxxxxxxx) per test file. */
export function nextPhone(): string {
  phoneCounter += 1;
  return `+9197${String(phoneBase + phoneCounter).padStart(8, '0')}`;
}

export interface TestUser {
  id: string;
  phone: string;
  token: string;
  refreshToken: string;
  auth: { Authorization: string };
}

/** Full real login: send OTP -> read captured SMS -> verify -> optionally set name. */
export async function login(ctx: TestContext, opts: { phone?: string; name?: string | null } = {}): Promise<TestUser> {
  const phone = opts.phone ?? nextPhone();
  await ctx.http.post(`${API}/auth/send-otp`).send({ phone }).expect(200);
  const res = await ctx.http.post(`${API}/auth/verify-otp`).send({ phone, code: ctx.sms.lastCode(phone) }).expect(200);
  const user: TestUser = {
    id: res.body.user.id,
    phone,
    token: res.body.accessToken,
    refreshToken: res.body.refreshToken,
    auth: { Authorization: `Bearer ${res.body.accessToken}` },
  };
  const name = opts.name === undefined ? `Player ${phone.slice(-4).replace(/\d/g, (d) => 'abcdefghij'[Number(d)])}` : opts.name;
  if (name) await ctx.http.patch(`${API}/users/me`).set(user.auth).send({ fullName: name }).expect(200);
  return user;
}

/** Grants SUPER_ADMIN the same way the bootstrap CLI does. */
export async function makeSuperAdmin(ctx: TestContext, userId: string) {
  await ctx.ds.query(
    `INSERT INTO user_roles (user_id, role_id, scope_type) SELECT $1, id, 'PLATFORM' FROM roles WHERE code = 'SUPER_ADMIN'`,
    [userId],
  );
}

/** Location fields for a village, looked up by official (LGD) names so tests stay readable. */
export function lgd(stateCode: string, district: string, mandal: string) {
  const d = (lgdSnapshot.districts as Array<[number, string, string]>).find(([, s, name]) => s === stateCode && districtKey(name) === districtKey(district));
  if (!d) throw new Error(`No LGD district ${district} in ${stateCode}`);
  const m = (lgdSnapshot.subdistricts as Array<[number, number, string]>).find(([, dc, name]) => dc === d[0] && mandalKey(name) === mandalKey(mandal));
  if (!m) throw new Error(`No LGD mandal ${mandal} in ${district}`);
  return { stateCode, districtCode: d[0], mandalCode: m[0] };
}

export const RAMPUR_TG = { name: 'Rampur', ...lgd('TG', 'Nalgonda', 'Miryalaguda') };
