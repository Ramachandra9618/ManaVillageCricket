import { playerMatchLines } from '../statistics/stat-lines';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager, In } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AppException, ErrorCode } from '../common/app-exception';
import type { AuthContext, RequestMeta } from '../common/auth-context';
import { Match, MatchSide, MatchSquad, MatchTeam, MatchToss } from '../entities/match.entities';
import { BallEvent, BallEventCorrection, Innings, InningsEndReason, MatchResultRow } from '../entities/scoring.entities';
import { Player } from '../entities/team.entities';
import { MatchAccess, MatchContext, MatchViewer } from '../matches/match-access.service';
import { MatchesService } from '../matches/matches.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  BOWLER_WICKETS,
  decideResult,
  EngineRules,
  ExtraType,
  InningsEvent,
  InningsState,
  isLegal,
  oversText,
  replay,
  WicketKind,
  WICKETS_ON_FREE_HIT,
  WICKETS_ON_NO_BALL,
  WICKETS_ON_WIDE,
} from './engine';
import { CorrectionDto, DeliveryDto, RetirementDto } from './scoring.dto';

const isUnique = (e: unknown, constraint: string) => (e as { code?: string })?.code === '23505' && (e as { constraint?: string }).constraint === constraint;
const STRIKER_ONLY: WicketKind[] = ['BOWLED', 'CAUGHT', 'LBW', 'STUMPED', 'HIT_WICKET', 'HIT_BALL_TWICE'];
const NO_RUNS_ON: WicketKind[] = ['BOWLED', 'CAUGHT', 'LBW', 'STUMPED', 'HIT_WICKET'];

interface ScoringContext extends MatchContext {
  innings: Innings[];
  squads: Map<string, { playing: string[]; substitutes: string[] }>;
  names: Map<string, string>;
}

interface DeliveryFields {
  strikerId: string;
  nonStrikerId: string | null;
  bowlerId: string;
  runsBat: number;
  extraType: ExtraType;
  extraRuns: number;
  wicket: { kind: WicketKind; dismissedPlayerId: string; fielderId: string | null } | null;
}

/**
 * Ball-by-ball scoring (PRD §8-9). Every write:
 *  1. checks the user is the assigned scorer of the side batting in this innings (server-side, PRD §8.4);
 *  2. is idempotent on clientEventId and serialised by a lock on the match row (PRD §8.5);
 *  3. appends an event, recalculates the innings from all active events, and moves the match on
 *     (innings break, second innings, result).
 */
@Injectable()
export class ScoringService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly access: MatchAccess,
    private readonly matches: MatchesService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ writes

  async recordDelivery(matchId: string, inningsId: string, auth: AuthContext, dto: DeliveryDto, meta: RequestMeta) {
    try {
      await this.dataSource.transaction(async (m) => {
        const ctx = await this.load(matchId, m, true);
        const inn = this.inningsOrThrow(ctx, inningsId);
        if (await m.getRepository(BallEvent).existsBy({ inningsId, clientEventId: dto.clientEventId })) return; // already recorded
        await this.assertScorer(auth, ctx, inn, m);
        this.assertPlayable(ctx, inn);
        this.assertFresh(inn, dto.expectedSeq);
        const state = await this.stateOf(ctx, inn, m);
        if (state.completed) throw this.inningsComplete();
        const fields: DeliveryFields = {
          strikerId: dto.strikerId,
          nonStrikerId: dto.nonStrikerId,
          bowlerId: dto.bowlerId,
          runsBat: dto.runsBat,
          extraType: dto.extraType,
          extraRuns: dto.extraRuns,
          wicket: dto.wicket ? { kind: dto.wicket.kind, dismissedPlayerId: dto.wicket.dismissedPlayerId, fielderId: dto.wicket.fielderId ?? null } : null,
        };
        this.validatePositions(ctx, inn, state, fields);
        this.validateBall(ctx, inn, fields, state.freeHitNext);
        await m.getRepository(BallEvent).insert({
          matchId,
          inningsId,
          seq: inn.lastSeq + 1,
          clientEventId: dto.clientEventId,
          eventType: 'DELIVERY',
          status: 'ACTIVE',
          ...this.columns(ctx, fields),
          replacesEventId: null,
          scorerUserId: auth.user.id,
        });
        await this.afterChange(ctx, inn, m, auth, meta);
      });
    } catch (e) {
      if (!isUnique(e, 'uq_ball_events_client')) throw e; // a simultaneous resend of the same ball: already recorded
    }
    return this.score(matchId, auth);
  }

  async recordRetirement(matchId: string, inningsId: string, auth: AuthContext, dto: RetirementDto, meta: RequestMeta) {
    try {
      await this.dataSource.transaction(async (m) => {
        const ctx = await this.load(matchId, m, true);
        const inn = this.inningsOrThrow(ctx, inningsId);
        if (await m.getRepository(BallEvent).existsBy({ inningsId, clientEventId: dto.clientEventId })) return;
        await this.assertScorer(auth, ctx, inn, m);
        this.assertPlayable(ctx, inn);
        this.assertFresh(inn, dto.expectedSeq);
        const state = await this.stateOf(ctx, inn, m);
        if (state.completed) throw this.inningsComplete();
        if (dto.playerId !== state.strikerId && dto.playerId !== state.nonStrikerId) {
          throw AppException.badRequest(ErrorCode.INVALID_DELIVERY, 'Only a batter at the crease can retire');
        }
        await m.getRepository(BallEvent).insert({
          matchId,
          inningsId,
          seq: inn.lastSeq + 1,
          clientEventId: dto.clientEventId,
          eventType: 'RETIREMENT',
          status: 'ACTIVE',
          strikerId: null,
          nonStrikerId: null,
          bowlerId: null,
          runsBat: 0,
          extraType: 'NONE',
          extraRuns: 0,
          penaltyRuns: 0,
          wicketKind: dto.kind,
          dismissedPlayerId: dto.playerId,
          fielderId: null,
          replacesEventId: null,
          scorerUserId: auth.user.id,
        });
        await this.audit.log({ actorUserId: auth.user.id, action: 'SCORE_RETIREMENT', entityType: 'match', entityId: matchId, metadata: { inningsId, playerId: dto.playerId, kind: dto.kind }, meta }, m);
        await this.afterChange(ctx, inn, m, auth, meta);
      });
    } catch (e) {
      if (!isUnique(e, 'uq_ball_events_client')) throw e;
    }
    return this.score(matchId, auth);
  }

  /** Undoes the latest event of the innings being scored (also re-opens an innings or result it had completed). */
  async undo(matchId: string, auth: AuthContext, expectedSeq: number, reason: string | undefined, meta: RequestMeta) {
    await this.dataSource.transaction(async (m) => {
      const ctx = await this.load(matchId, m, true);
      if (['ABANDONED', 'CANCELLED'].includes(ctx.match.status)) throw AppException.conflict(ErrorCode.MATCH_LOCKED, `This match is ${ctx.match.status.toLowerCase()}`);
      const inn = [...ctx.innings].reverse().find((i) => i.lastSeq > 0);
      if (!inn) throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, 'Nothing to undo');
      await this.assertCanCorrect(auth, ctx, inn, m);
      this.assertFresh(inn, expectedSeq);
      const last = await m.getRepository(BallEvent).findOne({ where: { inningsId: inn.id, status: 'ACTIVE' }, order: { seq: 'DESC' } });
      if (!last) throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, 'Nothing to undo');
      await m.update(BallEvent, { id: last.id }, { status: 'UNDONE' });
      await m.getRepository(BallEventCorrection).insert({ inningsId: inn.id, originalEventId: last.id, replacementEventId: null, action: 'UNDO', reason: reason ?? null, correctedBy: auth.user.id });
      await this.audit.log(
        { actorUserId: auth.user.id, action: 'SCORE_UNDONE', entityType: 'match', entityId: matchId, metadata: { inningsId: inn.id, eventId: last.id, seq: last.seq, reason: reason ?? null }, meta },
        m,
      );
      await this.afterChange(ctx, inn, m, auth, meta);
    });
    return this.score(matchId, auth);
  }

  /**
   * Corrects a delivery of the innings in progress (PRD §8.6). The original stays in the log as SUPERSEDED.
   * Who batted and bowled, whether the ball was legal, and who was out cannot change (undo instead).
   */
  async correct(matchId: string, eventId: string, auth: AuthContext, dto: CorrectionDto, meta: RequestMeta) {
    await this.dataSource.transaction(async (m) => {
      const ctx = await this.load(matchId, m, true);
      const original = await m.getRepository(BallEvent).findOneBy({ id: eventId, matchId });
      if (!original || original.status !== 'ACTIVE' || original.eventType !== 'DELIVERY') throw AppException.notFound('Ball');
      const inn = this.inningsOrThrow(ctx, original.inningsId);
      await this.assertCanCorrect(auth, ctx, inn, m);
      if (inn.status !== 'IN_PROGRESS' || !['LIVE', 'INTERRUPTED'].includes(ctx.match.status)) {
        throw AppException.conflict(ErrorCode.INNINGS_COMPLETE, 'Only balls of the innings in progress can be corrected');
      }
      const before: DeliveryFields = this.fieldsOf(original);
      if (dto.wicketKind && !before.wicket) throw AppException.badRequest(ErrorCode.INVALID_DELIVERY, 'This ball had no wicket; undo it to add one');
      const next: DeliveryFields = {
        ...before,
        runsBat: dto.runsBat ?? before.runsBat,
        extraType: dto.extraType ?? before.extraType,
        extraRuns: dto.extraRuns ?? before.extraRuns,
        wicket: before.wicket ? { ...before.wicket, kind: dto.wicketKind ?? before.wicket.kind, fielderId: dto.fielderId !== undefined ? dto.fielderId : before.wicket.fielderId } : null,
      };
      const rules = this.rulesOf(ctx.match);
      if (isLegal(next.extraType, rules) !== isLegal(before.extraType, rules)) {
        throw AppException.badRequest(ErrorCode.INVALID_DELIVERY, 'A correction cannot turn a legal ball into a wide or no-ball (or back); undo the balls instead');
      }
      if (JSON.stringify(next) === JSON.stringify(before)) throw AppException.badRequest(ErrorCode.VALIDATION_FAILED, 'Nothing to change');
      // The free-hit status of this ball depends on the balls before it.
      const prior = (await this.eventsOf(inn.id, m)).filter((e) => e.seq < original.seq);
      const priorState = replay(rules, prior, this.battingXi(ctx, inn), inn.target);
      this.validateBall(ctx, inn, next, priorState.freeHitNext);

      await m.update(BallEvent, { id: original.id }, { status: 'SUPERSEDED' });
      const replacementId = randomUUID();
      await m.getRepository(BallEvent).insert({
        id: replacementId,
        matchId,
        inningsId: inn.id,
        seq: original.seq,
        clientEventId: randomUUID(),
        eventType: 'DELIVERY',
        status: 'ACTIVE',
        ...this.columns(ctx, next),
        replacesEventId: original.id,
        scorerUserId: auth.user.id,
      });
      await m.getRepository(BallEventCorrection).insert({ inningsId: inn.id, originalEventId: original.id, replacementEventId: replacementId, action: 'CORRECT', reason: dto.reason, correctedBy: auth.user.id });
      await this.audit.log(
        { actorUserId: auth.user.id, action: 'SCORE_CORRECTED', entityType: 'match', entityId: matchId, metadata: { inningsId: inn.id, seq: original.seq, from: before, to: next, reason: dto.reason }, meta },
        m,
      );
      await this.afterChange(ctx, inn, m, auth, meta);
    });
    return this.score(matchId, auth);
  }

  /** Controller closes the innings in progress early (PRD "innings transition"), e.g. rain or bad light. */
  async closeInnings(matchId: string, auth: AuthContext, reason: string, meta: RequestMeta) {
    await this.dataSource.transaction(async (m) => {
      const ctx = await this.load(matchId, m, true);
      this.access.assertCanControl(await this.access.viewer(ctx, auth, m));
      const inn = ctx.innings.find((i) => i.status === 'IN_PROGRESS');
      if (!inn || !['LIVE', 'INTERRUPTED'].includes(ctx.match.status)) throw AppException.conflict(ErrorCode.INVALID_STATE_TRANSITION, 'No innings is in progress');
      await this.audit.log({ actorUserId: auth.user.id, action: 'INNINGS_CLOSED', entityType: 'match', entityId: matchId, metadata: { inningsId: inn.id, number: inn.number, reason }, meta }, m);
      await this.afterChange(ctx, inn, m, auth, meta, reason);
    });
    return this.score(matchId, auth);
  }

  /** Creates the first innings from the toss when the match starts (and for matches started before Phase 4). */
  async createFirstInnings(matchId: string, m: EntityManager) {
    if (await m.getRepository(Innings).existsBy({ matchId })) return;
    const toss = await m.getRepository(MatchToss).findOneBy({ matchId });
    if (!toss) return;
    const sides = await m.getRepository(MatchTeam).findBy({ matchId });
    const bowling = sides.find((s) => s.id !== toss.battingFirstMatchTeamId)!;
    await m.getRepository(Innings).insert({
      matchId,
      number: 1,
      battingMatchTeamId: toss.battingFirstMatchTeamId,
      bowlingMatchTeamId: bowling.id,
      status: 'NOT_STARTED',
      target: null,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      lastSeq: 0,
    });
  }

  // ------------------------------------------------------------------ reads

  /** Live score: every innings' total, the current innings in detail, the result, and what the viewer may do. */
  async score(matchId: string, auth?: AuthContext) {
    if (!(await this.dataSource.getRepository(Innings).existsBy({ matchId }))) {
      const match = await this.dataSource.getRepository(Match).findOneBy({ id: matchId });
      if (match && ['LIVE', 'INNINGS_BREAK', 'INTERRUPTED', 'COMPLETED'].includes(match.status)) {
        await this.dataSource.transaction((m) => this.createFirstInnings(matchId, m));
      }
    }
    const ctx = await this.load(matchId, this.dataSource.manager, false);
    const viewer = await this.access.viewer(ctx, auth);
    await this.access.assertCanView(ctx, auth, viewer);
    const states = new Map<string, InningsState>();
    for (const inn of ctx.innings) states.set(inn.id, await this.stateOf(ctx, inn, this.dataSource.manager));
    const current = this.currentInnings(ctx);
    const result = await this.dataSource.getRepository(MatchResultRow).findOneBy({ matchId });
    const side = (matchTeamId: string): MatchSide => (ctx.sides.A.id === matchTeamId ? 'A' : 'B');
    const name = (id: string | null) => (id ? (ctx.names.get(id) ?? 'Unknown') : null);
    const bpo = ctx.match.ballsPerOver;

    let live = null;
    if (current) {
      const s = states.get(current.id)!;
      const batterLine = (id: string | null) => {
        if (!id) return null;
        const b = s.batters.find((x) => x.playerId === id);
        return { playerId: id, name: name(id), runs: b?.runs ?? 0, balls: b?.balls ?? 0, fours: b?.fours ?? 0, sixes: b?.sixes ?? 0 };
      };
      const bowlerId = s.currentBowlerId ?? [...s.balls].reverse().find((b) => b.bowlerId)?.bowlerId ?? null;
      const bw = s.bowlers.find((b) => b.playerId === bowlerId);
      live = {
        inningsId: current.id,
        number: current.number,
        battingSide: side(current.battingMatchTeamId),
        status: current.status,
        runs: s.runs,
        wickets: s.wickets,
        overs: s.overs,
        legalBalls: s.legalBalls,
        target: s.target,
        runRate: s.runRate,
        requiredRunRate: s.requiredRunRate,
        runsNeeded: s.runsNeeded,
        ballsRemaining: s.ballsRemaining,
        freeHitNext: s.freeHitNext,
        needs: s.needs,
        striker: batterLine(s.strikerId),
        nonStriker: batterLine(s.nonStrikerId),
        bowler: bw ? { playerId: bw.playerId, name: name(bw.playerId), overs: oversText(bw.legalBalls, bpo), maidens: bw.maidens, runs: bw.runs, wickets: bw.wickets } : null,
        bowlerContinuing: !!s.currentBowlerId,
        previousOverBowlerId: s.previousOverBowlerId,
        recentBalls: s.balls.slice(-18).map((b) => ({ ...b, bowlerName: name(b.bowlerId) })),
        lastSeq: current.lastSeq,
      };
    }

    const canScore = !!current && !!viewer && (await this.isScorer(auth!, ctx, current, this.dataSource.manager)) && this.playable(ctx, current);
    const canCorrect =
      !!viewer &&
      !['ABANDONED', 'CANCELLED'].includes(ctx.match.status) &&
      ctx.innings.some((i) => i.lastSeq > 0) &&
      (viewer.canControl || (await this.isScorer(auth!, ctx, [...ctx.innings].reverse().find((i) => i.lastSeq > 0)!, this.dataSource.manager)));

    return {
      matchId,
      status: ctx.match.status,
      statusReason: ctx.match.statusReason,
      innings: ctx.innings.map((i) => {
        const s = states.get(i.id)!;
        return { id: i.id, number: i.number, battingSide: side(i.battingMatchTeamId), status: i.status, runs: s.runs, wickets: s.wickets, overs: s.overs, target: i.target, endReason: i.endReason };
      }),
      live,
      result: result
        ? { resultType: result.resultType, winnerSide: result.winnerMatchTeamId ? side(result.winnerMatchTeamId) : null, margin: result.margin, marginType: result.marginType, summary: result.summary }
        : null,
      viewer: viewer && { canScore, canCorrect, canControl: viewer.canControl, scorerForSides: viewer.scorerForSides },
      scoring: canScore && current ? this.scoringOptions(ctx, current, states.get(current.id)!) : null,
    };
  }

  /** Full scorecard of each innings, ball by ball, with the correction history. */
  async scorecard(matchId: string, auth?: AuthContext) {
    const ctx = await this.load(matchId, this.dataSource.manager, false);
    const viewer = await this.access.viewer(ctx, auth);
    await this.access.assertCanView(ctx, auth, viewer);
    const bpo = ctx.match.ballsPerOver;
    const name = (id: string | null) => (id ? (ctx.names.get(id) ?? 'Unknown') : '');
    const result = await this.dataSource.getRepository(MatchResultRow).findOneBy({ matchId });
    const innings = [];
    for (const inn of ctx.innings) {
      const s = await this.stateOf(ctx, inn, this.dataSource.manager);
      const xi = this.battingXi(ctx, inn);
      const corrections: Array<{ action: string; reason: string | null; created_at: Date; full_name: string | null; seq: number }> = await this.dataSource.query(
        `SELECT c.action, c.reason, c.created_at, u.full_name, e.seq FROM ball_event_corrections c
           JOIN users u ON u.id = c.corrected_by JOIN ball_events e ON e.id = c.original_event_id
          WHERE c.innings_id = $1 ORDER BY c.created_at`,
        [inn.id],
      );
      innings.push({
        id: inn.id,
        number: inn.number,
        battingSide: ctx.sides.A.id === inn.battingMatchTeamId ? 'A' : 'B',
        battingTeamName: ctx.sides.A.id === inn.battingMatchTeamId ? ctx.sides.A.teamName : ctx.sides.B.teamName,
        status: inn.status,
        endReason: inn.endReason,
        target: inn.target,
        runs: s.runs,
        wickets: s.wickets,
        overs: s.overs,
        runRate: s.runRate,
        extras: s.extras,
        batting: s.batters.map((b) => ({
          playerId: b.playerId,
          name: name(b.playerId),
          dismissal: this.dismissalText(b, s, name),
          out: !!b.dismissal,
          runs: b.runs,
          balls: b.balls,
          fours: b.fours,
          sixes: b.sixes,
          strikeRate: b.balls ? Math.round((b.runs / b.balls) * 10000) / 100 : null,
        })),
        didNotBat: xi.filter((id) => !s.batters.some((b) => b.playerId === id)).map((id) => ({ playerId: id, name: name(id) })),
        bowling: s.bowlers.map((b) => ({
          playerId: b.playerId,
          name: name(b.playerId),
          overs: oversText(b.legalBalls, bpo),
          maidens: b.maidens,
          runs: b.runs,
          wickets: b.wickets,
          economy: b.legalBalls ? Math.round((b.runs / b.legalBalls) * bpo * 100) / 100 : null,
          wides: b.wides,
          noBalls: b.noBalls,
        })),
        fallOfWickets: s.fallOfWickets.map((f) => ({ ...f, name: name(f.playerId) })),
        balls: s.balls.map((b) => ({ ...b, bowlerName: name(b.bowlerId), strikerName: name(b.strikerId) })),
        corrections: corrections.map((c) => ({ action: c.action, seq: c.seq, reason: c.reason, by: c.full_name ?? 'Unnamed user', at: c.created_at })),
      });
    }
    return { matchId, status: ctx.match.status, result: result ? { summary: result.summary, resultType: result.resultType } : null, innings };
  }

  // ------------------------------------------------------------------ engine glue

  private async load(matchId: string, m: EntityManager, lock: boolean): Promise<ScoringContext> {
    const base = await this.access.load(matchId, m, lock);
    const innings = await m.getRepository(Innings).find({ where: { matchId }, order: { number: 'ASC' } });
    const rows = await m.getRepository(MatchSquad).find({ where: { matchId }, order: { battingOrder: 'ASC' } });
    const squads = new Map<string, { playing: string[]; substitutes: string[] }>();
    for (const side of [base.sides.A, base.sides.B]) {
      squads.set(side.id, {
        playing: rows.filter((r) => r.matchTeamId === side.id && r.role === 'PLAYING').map((r) => r.playerId),
        substitutes: rows.filter((r) => r.matchTeamId === side.id && r.role === 'SUBSTITUTE').map((r) => r.playerId),
      });
    }
    const players = rows.length ? await m.getRepository(Player).findBy({ id: In(rows.map((r) => r.playerId)) }) : [];
    return { ...base, innings, squads, names: new Map(players.map((p) => [p.id, p.displayName])) };
  }

  private rulesOf(match: Match): EngineRules {
    return { ...match.rules, overs: match.overs, ballsPerOver: match.ballsPerOver, playersPerSide: match.playersPerSide };
  }

  private battingXi(ctx: ScoringContext, inn: Innings) {
    return ctx.squads.get(inn.battingMatchTeamId)!.playing;
  }

  private async eventsOf(inningsId: string, m: EntityManager): Promise<InningsEvent[]> {
    const rows = await m.getRepository(BallEvent).find({ where: { inningsId, status: 'ACTIVE' }, order: { seq: 'ASC' } });
    return rows.map((r) =>
      r.eventType === 'RETIREMENT'
        ? { type: 'RETIREMENT' as const, id: r.id, seq: r.seq, playerId: r.dismissedPlayerId!, kind: r.wicketKind as 'RETIRED_HURT' | 'RETIRED_OUT', createdAt: r.createdAt }
        : { type: 'DELIVERY' as const, id: r.id, seq: r.seq, ...this.fieldsOf(r), createdAt: r.createdAt, corrected: !!r.replacesEventId },
    );
  }

  private async stateOf(ctx: ScoringContext, inn: Innings, m: EntityManager) {
    return replay(this.rulesOf(ctx.match), await this.eventsOf(inn.id, m), this.battingXi(ctx, inn), inn.target);
  }

  private fieldsOf(r: BallEvent): DeliveryFields {
    return {
      strikerId: r.strikerId!,
      nonStrikerId: r.nonStrikerId,
      bowlerId: r.bowlerId!,
      runsBat: r.runsBat,
      extraType: r.extraType,
      extraRuns: r.extraRuns,
      wicket: r.wicketKind ? { kind: r.wicketKind as WicketKind, dismissedPlayerId: r.dismissedPlayerId!, fielderId: r.fielderId } : null,
    };
  }

  private columns(ctx: ScoringContext, f: DeliveryFields) {
    const rules = ctx.match.rules;
    return {
      strikerId: f.strikerId,
      nonStrikerId: f.nonStrikerId,
      bowlerId: f.bowlerId,
      runsBat: f.runsBat,
      extraType: f.extraType,
      extraRuns: f.extraRuns,
      penaltyRuns: f.extraType === 'WIDE' ? rules.wideRuns : f.extraType === 'NO_BALL' ? rules.noBallRuns : 0,
      wicketKind: f.wicket?.kind ?? null,
      dismissedPlayerId: f.wicket?.dismissedPlayerId ?? null,
      fielderId: f.wicket?.fielderId ?? null,
    };
  }

  /** The innings being played or about to be played. */
  private currentInnings(ctx: ScoringContext): Innings | null {
    return ctx.innings.find((i) => i.status !== 'COMPLETED') ?? ctx.innings[ctx.innings.length - 1] ?? null;
  }

  /**
   * Recalculates the innings and moves the match on:
   * innings 1 complete → innings break + innings 2 (target = runs + 1); innings 2 complete → result.
   * Works backwards too, after an undo re-opens an innings.
   */
  /** After every scoring change: move the match on, then recalculate its player statistics (Phase 6). */
  private async afterChange(ctx: ScoringContext, inn: Innings, m: EntityManager, auth: AuthContext, meta: RequestMeta, closeReason?: string) {
    await this.moveMatchOn(ctx, inn, m, auth, meta, closeReason);
    await this.writeStats(ctx, m);
  }

  /**
   * Rewrites the match's rows in player_match_stats from the ACTIVE ball events, so undo and corrections are
   * always reflected (PRD Phase 6, acceptance criterion 4). Runs inside the scoring transaction.
   */
  private async writeStats(ctx: ScoringContext, m: EntityManager) {
    const innings = await m.getRepository(Innings).find({ where: { matchId: ctx.match.id }, order: { number: 'ASC' } });
    const inputs = [];
    for (const inn of innings) {
      inputs.push({ state: await this.stateOf(ctx, inn, m), battingMatchTeamId: inn.battingMatchTeamId, bowlingMatchTeamId: inn.bowlingMatchTeamId });
    }
    const sides = [ctx.sides.A, ctx.sides.B].map((side) => ({
      matchTeamId: side.id,
      teamId: side.teamId,
      playing: ctx.squads.get(side.id)?.playing ?? [],
      wicketKeeperId: side.wicketKeeperPlayerId,
    }));
    const lines = playerMatchLines(sides, inputs);
    await m.query(`DELETE FROM player_match_stats WHERE match_id = $1`, [ctx.match.id]);
    if (!lines.length) return;
    await m.query(
      `INSERT INTO player_match_stats (match_id, player_id, match_team_id, team_id, batted, bat_runs, bat_balls, fours, sixes, out, dismissal,
         bowl_balls, bowl_runs, bowl_wickets, maidens, wides, no_balls, catches, run_outs, stumpings)
       SELECT $1, x."playerId", x."matchTeamId", x."teamId", x.batted, x."batRuns", x."batBalls", x.fours, x.sixes, x.out, x.dismissal,
              x."bowlBalls", x."bowlRuns", x."bowlWickets", x.maidens, x.wides, x."noBalls", x.catches, x."runOuts", x.stumpings
         FROM jsonb_to_recordset($2::jsonb) AS x("playerId" uuid, "matchTeamId" uuid, "teamId" uuid, batted boolean, "batRuns" int, "batBalls" int,
              fours int, sixes int, out boolean, dismissal text, "bowlBalls" int, "bowlRuns" int, "bowlWickets" int, maidens int, wides int,
              "noBalls" int, catches int, "runOuts" int, stumpings int)`,
      [ctx.match.id, JSON.stringify(lines)],
    );
    // Players deleted by a platform admin keep their balls on the scorecard but have no statistics.
    await m.query(`DELETE FROM player_match_stats WHERE match_id = $1 AND player_id IN (SELECT id FROM players WHERE status = 'DELETED')`, [ctx.match.id]);
  }

  /** Recalculates one match's statistics (backfill and the stats:rebuild script). */
  async rebuildStats(matchId: string) {
    await this.dataSource.transaction(async (m) => this.writeStats(await this.load(matchId, m, true), m));
  }

  /** Matches scored before Phase 6 get their statistics when the API starts. */
  async onApplicationBootstrap() {
    const rows: Array<{ match_id: string }> = await this.dataSource.query(
      `SELECT DISTINCT e.match_id FROM ball_events e WHERE NOT EXISTS (SELECT 1 FROM player_match_stats s WHERE s.match_id = e.match_id)`,
    );
    for (const r of rows) await this.rebuildStats(r.match_id);
  }

  private async moveMatchOn(ctx: ScoringContext, inn: Innings, m: EntityManager, auth: AuthContext, meta: RequestMeta, closeReason?: string) {
    const events = await this.eventsOf(inn.id, m);
    const state = replay(this.rulesOf(ctx.match), events, this.battingXi(ctx, inn), inn.target);
    const endReason: InningsEndReason | null = closeReason ? 'CLOSED' : state.completed;
    const lastSeq = events.length ? events[events.length - 1].seq : 0;
    const wasCompleted = inn.status === 'COMPLETED';
    const status = endReason ? 'COMPLETED' : events.length ? 'IN_PROGRESS' : 'NOT_STARTED';
    await m.update(Innings, { id: inn.id }, {
      runs: state.runs,
      wickets: state.wickets,
      legalBalls: state.legalBalls,
      lastSeq,
      status,
      endReason,
      startedAt: inn.startedAt ?? (events.length ? new Date() : null),
      endedAt: endReason ? (inn.endedAt ?? new Date()) : null,
    });
    const match = ctx.match;
    const people = () => this.matches.matchPeople(ctx, m);
    const nameOf = (matchTeamId: string) => (ctx.sides.A.id === matchTeamId ? ctx.sides.A.teamName : ctx.sides.B.teamName);

    if (inn.number === 1) {
      const second = ctx.innings.find((i) => i.number === 2);
      if (endReason) {
        if (!second) {
          await m.getRepository(Innings).insert({
            matchId: match.id,
            number: 2,
            battingMatchTeamId: inn.bowlingMatchTeamId,
            bowlingMatchTeamId: inn.battingMatchTeamId,
            status: 'NOT_STARTED',
            target: state.runs + 1,
            runs: 0,
            wickets: 0,
            legalBalls: 0,
            lastSeq: 0,
          });
        } else if (second.lastSeq === 0) {
          await m.update(Innings, { id: second.id }, { target: state.runs + 1 });
        }
        if (match.status === 'LIVE') await m.update(Match, { id: match.id }, { status: 'INNINGS_BREAK' });
        if (!wasCompleted) {
          await this.notifications.notify(
            await people(),
            {
              type: 'MATCH_INNINGS_BREAK',
              title: `Innings break: ${nameOf(inn.battingMatchTeamId)} ${state.runs}/${state.wickets} (${state.overs})`,
              body: `${nameOf(inn.bowlingMatchTeamId)} need ${state.runs + 1} to win.`,
              link: `/matches/${match.id}`,
              entityType: 'match',
              entityId: match.id,
            },
            auth.user.id,
            m,
          );
        }
      } else {
        // Re-opened by an undo: drop the not-yet-started second innings.
        if (second && second.lastSeq === 0) await m.delete(Innings, { id: second.id });
        if (match.status === 'INNINGS_BREAK') await m.update(Match, { id: match.id }, { status: 'LIVE' });
      }
      return;
    }

    // Second innings.
    if (events.length && match.status === 'INNINGS_BREAK') await m.update(Match, { id: match.id }, { status: 'LIVE' });
    if (endReason) {
      const first = ctx.innings.find((i) => i.number === 1)!;
      const firstState = await this.stateOf(ctx, first, m);
      const r = endReason === 'CLOSED' ? { resultType: 'NO_RESULT' as const, winnerSide: null, margin: null, marginType: null } : decideResult(this.rulesOf(match), firstState, state);
      const winner = r.winnerSide === 'FIRST' ? first.battingMatchTeamId : r.winnerSide === 'SECOND' ? inn.battingMatchTeamId : null;
      const summary =
        r.resultType === 'TIE'
          ? 'Match tied'
          : r.resultType === 'NO_RESULT'
            ? `No result${closeReason ? ` (${closeReason})` : ''}`
            : `${nameOf(winner!)} won by ${r.margin} ${r.marginType === 'RUNS' ? (r.margin === 1 ? 'run' : 'runs') : r.margin === 1 ? 'wicket' : 'wickets'}`;
      await m.getRepository(MatchResultRow).save({ matchId: match.id, resultType: r.resultType, winnerMatchTeamId: winner, margin: r.margin, marginType: r.marginType, summary });
      await m.update(Match, { id: match.id }, { status: 'COMPLETED', statusReason: null });
      if (!wasCompleted) {
        await this.audit.log({ actorUserId: auth.user.id, action: 'MATCH_COMPLETED', entityType: 'match', entityId: match.id, metadata: { summary }, meta }, m);
        await this.notifications.notify(
          await people(),
          { type: 'MATCH_RESULT', title: `${match.title}: ${summary}`, body: null, link: `/matches/${match.id}`, entityType: 'match', entityId: match.id },
          auth.user.id,
          m,
        );
      }
    } else {
      // Not finished (again, after an undo): no result; back to live play, or to the break if no ball is left.
      await m.delete(MatchResultRow, { matchId: match.id });
      if (['LIVE', 'INNINGS_BREAK', 'COMPLETED'].includes(match.status)) {
        await m.update(Match, { id: match.id }, { status: events.length ? 'LIVE' : 'INNINGS_BREAK' });
      }
    }
  }

  // ------------------------------------------------------------------ permission and validation

  private inningsOrThrow(ctx: ScoringContext, inningsId: string) {
    const inn = ctx.innings.find((i) => i.id === inningsId);
    if (!inn) throw AppException.notFound('Innings');
    return inn;
  }

  private async isScorer(auth: AuthContext | undefined, ctx: ScoringContext, inn: Innings, m: EntityManager) {
    if (!auth) return false;
    const [row] = await m.query(`SELECT 1 FROM match_scorers WHERE match_team_id = $1 AND user_id = $2`, [inn.battingMatchTeamId, auth.user.id]);
    return !!row;
  }

  /** PRD §8.4: can score = assigned scorer of the batting side AND match live AND innings active. */
  private async assertScorer(auth: AuthContext, ctx: ScoringContext, inn: Innings, m: EntityManager) {
    if (!(await this.isScorer(auth, ctx, inn, m))) {
      const batting = ctx.sides.A.id === inn.battingMatchTeamId ? ctx.sides.A : ctx.sides.B;
      throw new AppException(403, ErrorCode.SCORING_NOT_ALLOWED, `Only ${batting.teamName}'s scorer can score while ${batting.teamName} are batting`);
    }
  }

  /** Corrections: the batting side's scorer, or the match controller (organiser / village admin). */
  private async assertCanCorrect(auth: AuthContext, ctx: ScoringContext, inn: Innings, m: EntityManager) {
    if (await this.isScorer(auth, ctx, inn, m)) return;
    const viewer: MatchViewer | null = await this.access.viewer(ctx, auth, m);
    if (!viewer?.canControl) throw new AppException(403, ErrorCode.SCORING_NOT_ALLOWED, 'Only the batting side\'s scorer or the organiser can correct the score');
  }

  private playable(ctx: ScoringContext, inn: Innings) {
    if (inn.status === 'COMPLETED') return false;
    if (inn.number === 1) return ctx.match.status === 'LIVE';
    return ctx.match.status === 'LIVE' || (ctx.match.status === 'INNINGS_BREAK' && ctx.innings[0].status === 'COMPLETED');
  }

  private assertPlayable(ctx: ScoringContext, inn: Innings) {
    if (inn.status === 'COMPLETED') throw this.inningsComplete();
    if (!this.playable(ctx, inn)) {
      throw AppException.conflict(
        ErrorCode.INVALID_STATE_TRANSITION,
        ctx.match.status === 'INTERRUPTED' ? 'Play is interrupted; the organiser must resume the match first' : `Scoring is not possible: the match is ${ctx.match.status.toLowerCase().replace('_', ' ')}`,
      );
    }
  }

  private assertFresh(inn: Innings, expectedSeq: number | undefined) {
    if (expectedSeq !== undefined && expectedSeq !== inn.lastSeq) {
      throw AppException.conflict(ErrorCode.STALE_SCORE, 'The score has changed since you last saw it; refresh and try again', { lastSeq: inn.lastSeq });
    }
  }

  private inningsComplete() {
    return AppException.conflict(ErrorCode.INNINGS_COMPLETE, 'This innings is over');
  }

  /** Batters and bowler of a new delivery must follow on from the innings so far. */
  private validatePositions(ctx: ScoringContext, inn: Innings, state: InningsState, f: DeliveryFields) {
    const bad = (msg: string) => AppException.badRequest(ErrorCode.INVALID_DELIVERY, msg);
    const name = (id: string) => ctx.names.get(id) ?? 'This player';
    const xi = this.battingXi(ctx, inn);
    const fielding = ctx.squads.get(inn.bowlingMatchTeamId)!.playing;
    const rules = this.rulesOf(ctx.match);
    const out = (id: string) => !!state.batters.find((b) => b.playerId === id)?.dismissal;

    if (!xi.includes(f.strikerId) || (f.nonStrikerId && !xi.includes(f.nonStrikerId))) throw bad('Both batters must be in the batting XI');
    if (f.strikerId === f.nonStrikerId) throw bad('Choose two different batters');
    for (const id of [f.strikerId, f.nonStrikerId]) if (id && out(id)) throw bad(`${name(id)} is out`);
    const atCrease = [state.strikerId, state.nonStrikerId].filter((x): x is string => !!x);
    for (const id of atCrease) {
      if (id !== f.strikerId && id !== f.nonStrikerId) throw bad(`${name(id)} is still batting; a new batter can only fill an empty place`);
    }
    if (f.nonStrikerId === null) {
      const others = xi.filter((id) => id !== f.strikerId && !out(id));
      if (!rules.lastManStands || others.length > 0) throw bad('Choose the non-striker');
    }
    if (!fielding.includes(f.bowlerId)) throw bad('The bowler must be in the fielding XI');
    if (state.currentBowlerId && f.bowlerId !== state.currentBowlerId) throw bad(`${name(state.currentBowlerId)} is bowling this over`);
    if (!state.currentBowlerId) {
      if (f.bowlerId === state.previousOverBowlerId) throw bad(`${name(f.bowlerId)} bowled the last over and cannot bowl two in a row`);
      const done = state.bowlers.find((b) => b.playerId === f.bowlerId)?.legalBalls ?? 0;
      if (rules.maxOversPerBowler && done >= rules.maxOversPerBowler * rules.ballsPerOver) {
        throw bad(`${name(f.bowlerId)} has bowled the maximum of ${rules.maxOversPerBowler} overs`);
      }
    }
  }

  /** Runs, extras and the dismissal of one ball, by the Laws and the match rules. */
  private validateBall(ctx: ScoringContext, inn: Innings, f: DeliveryFields, freeHit: boolean) {
    const bad = (msg: string) => AppException.badRequest(ErrorCode.INVALID_DELIVERY, msg);
    if (f.extraType === 'NONE' && f.extraRuns) throw bad('Extra runs need an extra type (bye, leg-bye, wide or no-ball)');
    if (f.extraType === 'WIDE' && f.runsBat) throw bad('A wide has no runs off the bat; record runs run as extra runs');
    if ((f.extraType === 'BYE' || f.extraType === 'LEG_BYE') && (f.runsBat || !f.extraRuns)) throw bad('Byes and leg-byes have extra runs and no runs off the bat');
    if (f.extraType === 'NO_BALL' && f.runsBat && f.extraRuns) throw bad('A no-ball has runs off the bat or byes, not both');
    if (!f.wicket) return;
    const w = f.wicket;
    const name = (id: string) => ctx.names.get(id) ?? 'This player';
    if (w.dismissedPlayerId !== f.strikerId && w.dismissedPlayerId !== f.nonStrikerId) throw bad('The dismissed batter must be one of the two batters');
    if (STRIKER_ONLY.includes(w.kind) && w.dismissedPlayerId !== f.strikerId) throw bad(`Only the striker can be ${w.kind.toLowerCase().replace(/_/g, ' ')}`);
    if (f.extraType === 'WIDE' && !WICKETS_ON_WIDE.includes(w.kind)) throw bad('Off a wide a batter can only be stumped, run out, hit wicket or obstructing the field');
    if (f.extraType === 'NO_BALL' && !WICKETS_ON_NO_BALL.includes(w.kind)) throw bad('Off a no-ball a batter can only be run out (or obstructing / hit the ball twice)');
    if ((f.extraType === 'BYE' || f.extraType === 'LEG_BYE') && !['RUN_OUT', 'OBSTRUCTING_THE_FIELD'].includes(w.kind)) throw bad('With byes or leg-byes, only a run-out is possible');
    if (freeHit && !WICKETS_ON_FREE_HIT.includes(w.kind)) throw bad('This is a free hit: the batter can only be run out');
    if (NO_RUNS_ON.includes(w.kind) && (f.runsBat || (f.extraRuns && f.extraType !== 'WIDE'))) throw bad(`No runs can be scored when a batter is ${w.kind.toLowerCase().replace(/_/g, ' ')}`);
    const fielders = [...ctx.squads.get(inn.bowlingMatchTeamId)!.playing, ...ctx.squads.get(inn.bowlingMatchTeamId)!.substitutes];
    if (w.kind === 'CAUGHT' && !w.fielderId) throw bad('Who took the catch? (Choose the bowler for caught and bowled)');
    if (w.fielderId && !fielders.includes(w.fielderId)) throw bad(`${name(w.fielderId)} is not fielding`);
    if (!BOWLER_WICKETS.includes(w.kind) && w.kind !== 'RUN_OUT' && w.fielderId) throw bad('This dismissal has no fielder');
  }

  /** Lists the scoring screen needs: who can come in to bat, who can bowl, who can field. */
  private scoringOptions(ctx: ScoringContext, inn: Innings, s: InningsState) {
    const rules = this.rulesOf(ctx.match);
    const name = (id: string) => ctx.names.get(id) ?? 'Unknown';
    const batting = this.battingXi(ctx, inn).map((id) => {
      const b = s.batters.find((x) => x.playerId === id);
      const status = id === s.strikerId || id === s.nonStrikerId ? 'BATTING' : b?.dismissal ? 'OUT' : b?.retiredHurt ? 'RETIRED_HURT' : 'YET_TO_BAT';
      return { playerId: id, name: name(id), status };
    });
    const squad = ctx.squads.get(inn.bowlingMatchTeamId)!;
    const bowlers = squad.playing.map((id) => {
      const line = s.bowlers.find((b) => b.playerId === id);
      const balls = line?.legalBalls ?? 0;
      const reason =
        s.currentBowlerId && id !== s.currentBowlerId
          ? 'Over in progress'
          : !s.currentBowlerId && id === s.previousOverBowlerId
            ? 'Bowled the last over'
            : !s.currentBowlerId && rules.maxOversPerBowler && balls >= rules.maxOversPerBowler * rules.ballsPerOver
              ? 'Overs used up'
              : null;
      return { playerId: id, name: name(id), overs: oversText(balls, rules.ballsPerOver), runs: line?.runs ?? 0, wickets: line?.wickets ?? 0, canBowl: !reason, reason };
    });
    return {
      rules: { ...rules },
      batting,
      bowlers,
      fielders: [...squad.playing, ...squad.substitutes].map((id) => ({ playerId: id, name: name(id), substitute: squad.substitutes.includes(id) })),
    };
  }

  private dismissalText(b: InningsState['batters'][number], s: InningsState, name: (id: string | null) => string) {
    if (!b.dismissal) return b.retiredHurt ? 'retired hurt' : 'not out';
    const d = b.dismissal;
    const bowler = name(d.bowlerId);
    switch (d.kind) {
      case 'BOWLED':
        return `b ${bowler}`;
      case 'CAUGHT':
        return d.fielderId && d.fielderId === d.bowlerId ? `c & b ${bowler}` : `c ${name(d.fielderId)} b ${bowler}`;
      case 'LBW':
        return `lbw b ${bowler}`;
      case 'STUMPED':
        return `st ${name(d.fielderId)} b ${bowler}`;
      case 'HIT_WICKET':
        return `hit wicket b ${bowler}`;
      case 'RUN_OUT':
        return d.fielderId ? `run out (${name(d.fielderId)})` : 'run out';
      case 'RETIRED_OUT':
        return 'retired out';
      default:
        return d.kind.toLowerCase().replace(/_/g, ' ');
    }
  }
}
