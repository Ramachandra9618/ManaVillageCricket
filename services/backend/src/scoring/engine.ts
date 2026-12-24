/**
 * Pure cricket scoring engine: replays an innings from its ball events.
 * No I/O; the service stores events and calls `replay` to derive every number on the scorecard
 * (PRD §9.4: "Scorecards must be calculated from the ball-event records").
 *
 * Laws applied (with the match's configurable rules, PRD §9.3):
 *  - Wide: `wideRuns` penalty + runs run, all charged to the bowler; not a ball faced; re-bowled if `wideIsReball`.
 *  - No-ball: `noBallRuns` penalty + bat runs (to the batter) + byes; the batter faces it; re-bowled if `noBallIsReball`;
 *    the next delivery is a free hit if `freeHitOnNoBall` (it stays a free hit until a legal delivery).
 *  - Bye / leg-bye: extras, not charged to the bowler; the batter faces the ball.
 *  - Strike changes on an odd number of runs actually run, and at the end of each over.
 *  - Caught: the new batter takes strike (2022 Laws); run-outs can be at either end.
 *  - All out when no batter can come in (or the last batter is out, with `lastManStands`).
 */

export type ExtraType = 'NONE' | 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';
export const WICKET_KINDS = ['BOWLED', 'CAUGHT', 'LBW', 'RUN_OUT', 'STUMPED', 'HIT_WICKET', 'OBSTRUCTING_THE_FIELD', 'HIT_BALL_TWICE', 'TIMED_OUT'] as const;
export type WicketKind = (typeof WICKET_KINDS)[number];
export type RetirementKind = 'RETIRED_HURT' | 'RETIRED_OUT';

/** Dismissals credited to the bowler. */
export const BOWLER_WICKETS: WicketKind[] = ['BOWLED', 'CAUGHT', 'LBW', 'STUMPED', 'HIT_WICKET'];
/** Dismissals possible off a wide / a no-ball / a free hit. */
export const WICKETS_ON_WIDE: WicketKind[] = ['STUMPED', 'RUN_OUT', 'HIT_WICKET', 'OBSTRUCTING_THE_FIELD'];
export const WICKETS_ON_NO_BALL: WicketKind[] = ['RUN_OUT', 'OBSTRUCTING_THE_FIELD', 'HIT_BALL_TWICE'];
export const WICKETS_ON_FREE_HIT: WicketKind[] = ['RUN_OUT', 'OBSTRUCTING_THE_FIELD', 'HIT_BALL_TWICE'];

export interface EngineRules {
  overs: number;
  ballsPerOver: number;
  playersPerSide: number;
  wideRuns: number;
  noBallRuns: number;
  wideIsReball: boolean;
  noBallIsReball: boolean;
  freeHitOnNoBall: boolean;
  maxOversPerBowler: number | null;
  lastManStands: boolean;
}

export interface DeliveryEvent {
  type: 'DELIVERY';
  id: string;
  seq: number;
  strikerId: string;
  nonStrikerId: string | null;
  bowlerId: string;
  runsBat: number;
  extraType: ExtraType;
  /** Runs run (or boundary) for byes / leg-byes / wides / byes off a no-ball. */
  extraRuns: number;
  wicket: { kind: WicketKind; dismissedPlayerId: string; fielderId: string | null } | null;
  createdAt?: Date | string;
  corrected?: boolean;
}

export interface RetirementEvent {
  type: 'RETIREMENT';
  id: string;
  seq: number;
  playerId: string;
  kind: RetirementKind;
  createdAt?: Date | string;
}

export type InningsEvent = DeliveryEvent | RetirementEvent;

export interface BatterLine {
  playerId: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  /** null = not out (still batting, retired hurt, or did not bat) */
  dismissal: { kind: WicketKind | 'RETIRED_OUT'; bowlerId: string | null; fielderId: string | null } | null;
  retiredHurt: boolean;
  /** Order in which the batter came in (1 = opener). */
  order: number;
}

export interface BowlerLine {
  playerId: string;
  legalBalls: number;
  runs: number;
  wickets: number;
  maidens: number;
  wides: number;
  noBalls: number;
  dots: number;
}

export interface BallView {
  id: string;
  seq: number;
  over: number;
  /** Legal-ball number within the over after this event (1..ballsPerOver), unchanged by wides/no-balls. */
  ballInOver: number;
  label: string;
  /** Runs added to the total by this event. */
  runs: number;
  isLegal: boolean;
  isWicket: boolean;
  freeHit: boolean;
  bowlerId: string | null;
  strikerId: string | null;
  corrected: boolean;
}

export type InningsEndReason = 'ALL_OUT' | 'OVERS_COMPLETE' | 'TARGET_REACHED';

export interface InningsState {
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  extras: { wides: number; noBalls: number; byes: number; legByes: number; total: number };
  batters: BatterLine[];
  bowlers: BowlerLine[];
  fallOfWickets: Array<{ wicket: number; runs: number; overs: string; playerId: string }>;
  balls: BallView[];
  strikerId: string | null;
  nonStrikerId: string | null;
  /** Bowler of the over in progress; null at the start of an over. */
  currentBowlerId: string | null;
  /** Bowler of the last completed over (cannot bowl the next one). */
  previousOverBowlerId: string | null;
  freeHitNext: boolean;
  needs: { openers: boolean; newBatter: boolean; newBowler: boolean };
  completed: InningsEndReason | null;
  target: number | null;
  runRate: number;
  requiredRunRate: number | null;
  runsNeeded: number | null;
  ballsRemaining: number;
  lastSeq: number;
}

export const isLegal = (extraType: ExtraType, rules: EngineRules) =>
  !((extraType === 'WIDE' && rules.wideIsReball) || (extraType === 'NO_BALL' && rules.noBallIsReball));

export const oversText = (legalBalls: number, ballsPerOver: number) => `${Math.floor(legalBalls / ballsPerOver)}.${legalBalls % ballsPerOver}`;

/** Wickets that end an innings: one fewer than the side, or all of them with last man stands. */
export const maxWickets = (rules: EngineRules) => (rules.lastManStands ? rules.playersPerSide : rules.playersPerSide - 1);

export function deliveryLabel(e: DeliveryEvent) {
  const base =
    e.extraType === 'WIDE' ? `Wd${e.extraRuns ? `+${e.extraRuns}` : ''}` :
    e.extraType === 'NO_BALL' ? `Nb${e.runsBat ? `+${e.runsBat}` : ''}${e.extraRuns ? `+${e.extraRuns}b` : ''}` :
    e.extraType === 'BYE' ? `${e.extraRuns}b` :
    e.extraType === 'LEG_BYE' ? `${e.extraRuns}lb` :
    String(e.runsBat);
  return e.wicket ? (base === '0' ? 'W' : `${base}+W`) : base;
}

/**
 * Replays the events (ACTIVE only, in seq order) of one innings.
 * `battingXi` is in batting order; `target` is set for the second innings.
 */
export function replay(rules: EngineRules, events: InningsEvent[], battingXi: string[], target: number | null): InningsState {
  const bpo = rules.ballsPerOver;
  const batters = new Map<string, BatterLine>();
  const bowlers = new Map<string, BowlerLine>();
  const fall: InningsState['fallOfWickets'] = [];
  const balls: BallView[] = [];
  const extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 };
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let striker: string | null = null;
  let nonStriker: string | null = null;
  let currentBowler: string | null = null;
  let previousOverBowler: string | null = null;
  let freeHitNext = false;
  let overRuns = 0; // runs charged to the bowler in the over in progress (for maidens)
  let completed: InningsEndReason | null = null;
  let lastSeq = 0;
  let order = 0;

  const batter = (id: string) => {
    let b = batters.get(id);
    if (!b) {
      b = { playerId: id, runs: 0, balls: 0, fours: 0, sixes: 0, dismissal: null, retiredHurt: false, order: ++order };
      batters.set(id, b);
    }
    return b;
  };
  const bowler = (id: string) => {
    let b = bowlers.get(id);
    if (!b) {
      b = { playerId: id, legalBalls: 0, runs: 0, wickets: 0, maidens: 0, wides: 0, noBalls: 0, dots: 0 };
      bowlers.set(id, b);
    }
    return b;
  };

  for (const e of events) {
    lastSeq = e.seq;
    if (e.type === 'RETIREMENT') {
      const b = batter(e.playerId);
      if (e.kind === 'RETIRED_OUT') {
        b.dismissal = { kind: 'RETIRED_OUT', bowlerId: null, fielderId: null };
        b.retiredHurt = false;
        wickets++;
        fall.push({ wicket: wickets, runs, overs: oversText(legalBalls, bpo), playerId: e.playerId });
      } else {
        b.retiredHurt = true;
      }
      if (striker === e.playerId) striker = null;
      if (nonStriker === e.playerId) nonStriker = null;
      balls.push({ id: e.id, seq: e.seq, over: Math.floor(legalBalls / bpo), ballInOver: legalBalls % bpo, label: e.kind === 'RETIRED_OUT' ? 'Ret out' : 'Ret hurt', runs: 0, isLegal: false, isWicket: e.kind === 'RETIRED_OUT', freeHit: false, bowlerId: null, strikerId: e.playerId, corrected: false });
      if (wickets >= maxWickets(rules) || !canContinue()) completed = 'ALL_OUT';
      continue;
    }

    // ----- delivery -----
    striker = e.strikerId;
    nonStriker = e.nonStrikerId;
    const s = batter(e.strikerId);
    if (e.nonStrikerId) batter(e.nonStrikerId);
    if (s.retiredHurt) s.retiredHurt = false; // came back in
    if (e.nonStrikerId) batters.get(e.nonStrikerId)!.retiredHurt = false;
    const bw = bowler(e.bowlerId);
    currentBowler = e.bowlerId;
    const freeHit = freeHitNext;
    const legal = isLegal(e.extraType, rules);
    const penalty = e.extraType === 'WIDE' ? rules.wideRuns : e.extraType === 'NO_BALL' ? rules.noBallRuns : 0;
    const total = e.runsBat + e.extraRuns + penalty;
    runs += total;

    // Batter: faces every ball except a wide; scores bat runs.
    if (e.extraType !== 'WIDE') s.balls++;
    s.runs += e.runsBat;
    if (e.runsBat === 4) s.fours++;
    if (e.runsBat === 6) s.sixes++;

    // Extras and bowler figures.
    let chargedToBowler = e.runsBat;
    if (e.extraType === 'WIDE') {
      extras.wides += penalty + e.extraRuns;
      chargedToBowler = penalty + e.extraRuns;
      bw.wides++;
    } else if (e.extraType === 'NO_BALL') {
      extras.noBalls += penalty;
      extras.byes += e.extraRuns; // byes off a no-ball
      chargedToBowler = penalty + e.runsBat;
      bw.noBalls++;
    } else if (e.extraType === 'BYE') {
      extras.byes += e.extraRuns;
    } else if (e.extraType === 'LEG_BYE') {
      extras.legByes += e.extraRuns;
    }
    bw.runs += chargedToBowler;
    overRuns += chargedToBowler;
    if (legal) {
      bw.legalBalls++;
      legalBalls++;
      if (total === 0 && !e.wicket) bw.dots++;
    }

    // Wicket.
    if (e.wicket) {
      const d = batter(e.wicket.dismissedPlayerId);
      d.dismissal = { kind: e.wicket.kind, bowlerId: BOWLER_WICKETS.includes(e.wicket.kind) ? e.bowlerId : null, fielderId: e.wicket.fielderId };
      if (BOWLER_WICKETS.includes(e.wicket.kind)) bw.wickets++;
      wickets++;
      fall.push({ wicket: wickets, runs, overs: oversText(legalBalls, bpo), playerId: d.playerId });
    }

    // Strike rotation on runs actually run (penalties are not run).
    const ran = e.runsBat + e.extraRuns;
    if (ran % 2 === 1 && nonStriker) [striker, nonStriker] = [nonStriker, striker];
    if (e.wicket) {
      if (striker === e.wicket.dismissedPlayerId) striker = null;
      if (nonStriker === e.wicket.dismissedPlayerId) nonStriker = null;
      // The incoming batter takes the dismissed batter's end, so after a catch (no runs) they face the next ball.
    }

    const overComplete = legal && legalBalls % bpo === 0;
    balls.push({
      id: e.id,
      seq: e.seq,
      over: Math.floor((legalBalls - (legal ? 1 : 0)) / bpo),
      ballInOver: legal ? ((legalBalls - 1) % bpo) + 1 : legalBalls % bpo,
      label: deliveryLabel(e),
      runs: total,
      isLegal: legal,
      isWicket: !!e.wicket,
      freeHit,
      bowlerId: e.bowlerId,
      strikerId: e.strikerId,
      corrected: !!e.corrected,
    });

    // Free hit: set by a no-ball, kept through illegal deliveries, cleared by a legal one.
    if (e.extraType === 'NO_BALL' && rules.freeHitOnNoBall) freeHitNext = true;
    else if (legal) freeHitNext = false;

    if (overComplete) {
      if (overRuns === 0) bw.maidens++;
      overRuns = 0;
      previousOverBowler = e.bowlerId;
      currentBowler = null;
      // Ends change. Only a lone batter under last man stands (nobody left to come in) keeps strike.
      if (!(e.nonStrikerId === null && nonStriker === null && striker !== null)) [striker, nonStriker] = [nonStriker, striker];
    }

    if (target !== null && runs >= target) completed = 'TARGET_REACHED';
    else if (wickets >= maxWickets(rules) || !canContinue()) completed = 'ALL_OUT';
    else if (legalBalls >= rules.overs * bpo) completed = 'OVERS_COMPLETE';
    if (completed) break;
  }

  /** Someone can still bat: a vacant crease can be filled, or last man stands allows batting alone. */
  function canContinue(): boolean {
    const atCrease = [striker, nonStriker].filter((x): x is string => !!x);
    const available = battingXi.filter((id) => !atCrease.includes(id) && !batters.get(id)?.dismissal);
    const vacancies = 2 - atCrease.length;
    if (vacancies === 0) return true;
    if (available.length >= vacancies) return true;
    // With last man stands a single batter may continue alone.
    return rules.lastManStands && atCrease.length + available.length >= 1;
  }

  const atCrease = [striker, nonStriker].filter(Boolean).length;
  const availableIn = battingXi.filter((id) => id !== striker && id !== nonStriker && !batters.get(id)?.dismissal).length;
  const ballsRemaining = Math.max(0, rules.overs * bpo - legalBalls);
  const runsNeeded = target !== null ? Math.max(0, target - runs) : null;
  const started = events.some((e) => e.type === 'DELIVERY');

  return {
    runs,
    wickets,
    legalBalls,
    overs: oversText(legalBalls, bpo),
    extras: { ...extras, total: extras.wides + extras.noBalls + extras.byes + extras.legByes },
    batters: [...batters.values()].sort((a, b) => a.order - b.order),
    bowlers: [...bowlers.values()],
    fallOfWickets: fall,
    balls,
    strikerId: striker,
    nonStrikerId: nonStriker,
    currentBowlerId: currentBowler,
    previousOverBowlerId: previousOverBowler,
    freeHitNext,
    needs: {
      openers: !started,
      newBatter: started && !completed && atCrease < 2 && availableIn > 0,
      newBowler: started && !completed && currentBowler === null,
    },
    completed,
    target,
    runRate: legalBalls ? Math.round((runs / legalBalls) * bpo * 100) / 100 : 0,
    requiredRunRate: runsNeeded !== null && ballsRemaining > 0 ? Math.round((runsNeeded / ballsRemaining) * bpo * 100) / 100 : null,
    runsNeeded,
    ballsRemaining,
    lastSeq,
  };
}

/** Overs a bowler has bowled, counting the over in progress as unfinished. */
export const bowlerOvers = (b: BowlerLine, ballsPerOver: number) => oversText(b.legalBalls, ballsPerOver);

export interface MatchResult {
  resultType: 'WIN' | 'TIE' | 'NO_RESULT';
  winnerSide: 'FIRST' | 'SECOND' | null;
  margin: number | null;
  marginType: 'RUNS' | 'WICKETS' | null;
}

/** Result once both innings are complete (or the chase ended). */
export function decideResult(rules: EngineRules, first: InningsState, second: InningsState): MatchResult {
  const target = first.runs + 1;
  if (second.runs >= target) return { resultType: 'WIN', winnerSide: 'SECOND', margin: maxWickets(rules) - second.wickets, marginType: 'WICKETS' };
  if (second.runs === first.runs) return { resultType: 'TIE', winnerSide: null, margin: null, marginType: null };
  return { resultType: 'WIN', winnerSide: 'FIRST', margin: first.runs - second.runs, marginType: 'RUNS' };
}
