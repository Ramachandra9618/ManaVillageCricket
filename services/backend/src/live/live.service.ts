import { Inject, Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { APP_CONFIG, AppConfig } from '../config/app-config';

/** What viewers receive when something about a match changes. They refetch the score through the normal API. */
export interface MatchUpdate {
  matchId: string;
  /** What changed: the controller action, e.g. "ball", "undo", "toss", "status". */
  reason: string;
  at: string;
}

export const TICKET_TTL_SECONDS = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Live match updates (Phase 5).
 *
 * A client may join a match's room only with a ticket: a short-lived HMAC over the match ID, issued by
 * POST /matches/:id/live-ticket after the normal "can this viewer see the match" check. The socket itself is
 * never trusted with an identity, and pushes carry no score data (viewers refetch it, with their own
 * permissions), so private matches stay private.
 *
 * Single process for now: with several API instances, add the Socket.IO Redis adapter (Phase 8).
 */
@Injectable()
export class LiveService {
  private readonly key: Buffer;
  private publisher: ((update: MatchUpdate) => void) | null = null;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    // A key derived for this purpose only, so a ticket can never be mistaken for an access token.
    this.key = createHmac('sha256', config.jwt.accessSecret).update('mvc-live-ticket-v1').digest();
  }

  issueTicket(matchId: string, now = Date.now()) {
    const exp = Math.floor(now / 1000) + TICKET_TTL_SECONDS;
    return { ticket: `${matchId}.${exp}.${this.sign(matchId, exp)}`, expiresAt: new Date(exp * 1000).toISOString() };
  }

  /** The match ID the ticket is for, or null if it is malformed, forged or expired. */
  verifyTicket(ticket: unknown, now = Date.now()): string | null {
    if (typeof ticket !== 'string' || ticket.length > 200) return null;
    const [matchId, expText, sig] = ticket.split('.');
    const exp = Number(expText);
    if (!matchId || !UUID.test(matchId) || !Number.isInteger(exp) || !sig) return null;
    if (exp * 1000 < now) return null;
    const expected = Buffer.from(this.sign(matchId, exp));
    const given = Buffer.from(sig);
    return expected.length === given.length && timingSafeEqual(expected, given) ? matchId.toLowerCase() : null;
  }

  /** Called by the gateway once the socket server is up. */
  attach(publisher: (update: MatchUpdate) => void) {
    this.publisher = publisher;
  }

  /** Tell everyone watching the match that it changed. Call only after the change is committed. */
  matchChanged(matchId: string, reason: string) {
    this.publisher?.({ matchId: matchId.toLowerCase(), reason, at: new Date().toISOString() });
  }

  private sign(matchId: string, exp: number) {
    return createHmac('sha256', this.key).update(`${matchId.toLowerCase()}:${exp}`).digest('base64url');
  }
}
