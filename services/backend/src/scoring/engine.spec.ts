import { decideResult, DeliveryEvent, EngineRules, InningsEvent, replay } from './engine';

const RULES: EngineRules = {
  overs: 2,
  ballsPerOver: 6,
  playersPerSide: 4,
  wideRuns: 1,
  noBallRuns: 1,
  wideIsReball: true,
  noBallIsReball: true,
  freeHitOnNoBall: true,
  maxOversPerBowler: null,
  lastManStands: false,
};
const XI = ['p1', 'p2', 'p3', 'p4'];

/** Builds events with a running seq; the striker/non-striker are taken from the previous state unless given. */
function innings(rules: EngineRules, steps: Array<Partial<DeliveryEvent> | { retire: string; kind: 'RETIRED_HURT' | 'RETIRED_OUT' }>, opts: { xi?: string[]; target?: number | null } = {}) {
  const xi = opts.xi ?? XI;
  const events: InningsEvent[] = [];
  let state = replay(rules, [], xi, opts.target ?? null);
  let striker = xi[0];
  let nonStriker: string | null = xi[1];
  let nextIn = 2;
  let bowler = 'b1';
  for (const [i, step] of steps.entries()) {
    if ('retire' in step) {
      events.push({ type: 'RETIREMENT', id: `e${i}`, seq: i + 1, playerId: step.retire, kind: step.kind });
    } else {
      if (i > 0) {
        striker = state.strikerId ?? xi[nextIn++];
        nonStriker = state.nonStrikerId ?? (state.needs.newBatter ? xi[nextIn++] : null);
        if (state.needs.newBowler) bowler = bowler === 'b1' ? 'b2' : 'b1';
      }
      events.push({ type: 'DELIVERY', id: `e${i}`, seq: i + 1, strikerId: striker, nonStrikerId: nonStriker, bowlerId: bowler, runsBat: 0, extraType: 'NONE', extraRuns: 0, wicket: null, ...step });
    }
    state = replay(rules, events, xi, opts.target ?? null);
  }
  return state;
}

describe('scoring engine', () => {
  it('counts runs, balls, boundaries and rotates strike on odd runs and at the end of the over', () => {
    const s = innings(RULES, [{ runsBat: 1 }, { runsBat: 4 }, { runsBat: 0 }, { runsBat: 2 }, { runsBat: 6 }, { runsBat: 3 }]);
    expect(s).toMatchObject({ runs: 16, wickets: 0, legalBalls: 6, overs: '1.0', runRate: 16 });
    const p1 = s.batters.find((b) => b.playerId === 'p1')!;
    const p2 = s.batters.find((b) => b.playerId === 'p2')!;
    expect(p1).toMatchObject({ runs: 1, balls: 1 });
    expect(p2).toMatchObject({ runs: 15, balls: 5, fours: 1, sixes: 1 });
    // p2 ran 3 off the last ball (now non-striker), then ends changed: p2 faces the next over.
    expect(s.strikerId).toBe('p2');
    expect(s.needs.newBowler).toBe(true);
    expect(s.previousOverBowlerId).toBe('b1');
    expect(s.bowlers[0]).toMatchObject({ playerId: 'b1', legalBalls: 6, runs: 16, maidens: 0, dots: 1 });
  });

  it('charges wides and no-balls by the match rules, re-bowls them, and gives a free hit after a no-ball', () => {
    const s = innings(RULES, [{ extraType: 'WIDE' }, { extraType: 'WIDE', extraRuns: 2 }, { extraType: 'NO_BALL', runsBat: 4 }, { runsBat: 1 }]);
    expect(s.runs).toBe(1 + 3 + 5 + 1);
    expect(s.legalBalls).toBe(1);
    expect(s.extras).toEqual({ wides: 4, noBalls: 1, byes: 0, legByes: 0, total: 5 });
    expect(s.bowlers[0]).toMatchObject({ wides: 2, noBalls: 1, runs: 10, legalBalls: 1 });
    expect(s.batters[0]).toMatchObject({ playerId: 'p1', runs: 5, balls: 2 }); // faced the no-ball and the next ball, not the wides
    expect(s.balls.map((b) => b.freeHit)).toEqual([false, false, false, true]);
    expect(s.balls.map((b) => b.label)).toEqual(['Wd', 'Wd+2', 'Nb+4', '1']);
  });

  it('supports local rules: no penalty for a wide, and wides that count as a ball', () => {
    const local = { ...RULES, wideRuns: 0, wideIsReball: false, freeHitOnNoBall: false };
    const s = innings(local, [{ extraType: 'WIDE' }, { extraType: 'NO_BALL' }, { runsBat: 0 }]);
    expect(s).toMatchObject({ runs: 1, legalBalls: 2 });
    expect(s.balls.every((b) => !b.freeHit)).toBe(true);
  });

  it('keeps byes and leg-byes off the bowler and records a maiden', () => {
    const s = innings(RULES, [{ extraType: 'BYE', extraRuns: 4 }, { extraType: 'LEG_BYE', extraRuns: 1 }, {}, {}, {}, {}]);
    expect(s.extras).toMatchObject({ byes: 4, legByes: 1, total: 5 });
    expect(s.bowlers[0]).toMatchObject({ runs: 0, maidens: 1 });
    expect(s.runs).toBe(5);
  });

  it('records wickets, the fall of wickets, and puts the new batter on strike after a catch', () => {
    const s = innings(RULES, [{ runsBat: 2 }, { wicket: { kind: 'CAUGHT', dismissedPlayerId: 'p1', fielderId: 'f9' } }]);
    expect(s.wickets).toBe(1);
    expect(s.fallOfWickets).toEqual([{ wicket: 1, runs: 2, overs: '0.2', playerId: 'p1' }]);
    expect(s.batters[0].dismissal).toEqual({ kind: 'CAUGHT', bowlerId: 'b1', fielderId: 'f9' });
    expect(s.bowlers[0].wickets).toBe(1);
    expect(s.strikerId).toBeNull(); // the incoming batter faces next
    expect(s.nonStrikerId).toBe('p2');
    expect(s.needs.newBatter).toBe(true);
  });

  it('handles a run-out at the non-striker end after a run, not credited to the bowler', () => {
    const s = innings(RULES, [{ runsBat: 1, wicket: { kind: 'RUN_OUT', dismissedPlayerId: 'p1', fielderId: null } }]);
    // They crossed for the run: p1 was going to the far end and was run out there; p2 is on strike.
    expect(s).toMatchObject({ runs: 1, wickets: 1, strikerId: 'p2', nonStrikerId: null });
    expect(s.bowlers[0].wickets).toBe(0);
  });

  it('ends the innings when all out, when the overs are done, or when the target is reached', () => {
    const out = innings(RULES, [1, 2, 3].map((n) => ({ wicket: { kind: 'BOWLED' as const, dismissedPlayerId: `p${n}`, fielderId: null } })));
    // Wickets fall on the striker; the third wicket of a 4-a-side team ends it.
    expect(out.completed).toBe('ALL_OUT');
    expect(out.wickets).toBe(3);
    const overs = innings(RULES, Array.from({ length: 12 }, () => ({})));
    expect(overs).toMatchObject({ completed: 'OVERS_COMPLETE', overs: '2.0', ballsRemaining: 0 });
    const chase = innings(RULES, [{ runsBat: 6 }, { runsBat: 4 }], { target: 10 });
    expect(chase).toMatchObject({ completed: 'TARGET_REACHED', runsNeeded: 0 });
  });

  it('shows the required run rate in a chase', () => {
    const s = innings(RULES, [{ runsBat: 2 }], { target: 13 });
    expect(s).toMatchObject({ runsNeeded: 11, ballsRemaining: 11, requiredRunRate: 6 });
  });

  it('lets the last batter continue alone with last man stands', () => {
    const lms = { ...RULES, lastManStands: true };
    const s = innings(lms, [1, 2, 3].map((n) => ({ wicket: { kind: 'BOWLED' as const, dismissedPlayerId: `p${n}`, fielderId: null } })));
    expect(s.completed).toBeNull();
    expect(s.wickets).toBe(3);
    expect(s.needs.newBatter).toBe(false);
  });

  it('handles retirements: retired hurt can return, retired out counts as a wicket', () => {
    const s = innings(RULES, [{ runsBat: 1 }, { retire: 'p2', kind: 'RETIRED_HURT' }]);
    expect(s.wickets).toBe(0);
    expect(s.batters.find((b) => b.playerId === 'p2')!.retiredHurt).toBe(true);
    expect(s.needs.newBatter).toBe(true);
    const r = innings(RULES, [{ retire: 'p1', kind: 'RETIRED_OUT' }]);
    expect(r.wickets).toBe(1);
    expect(r.batters[0].dismissal?.kind).toBe('RETIRED_OUT');
  });

  it('decides results by runs, by wickets, or a tie', () => {
    const first = innings(RULES, [{ runsBat: 6 }, { runsBat: 4 }]);
    expect(decideResult(RULES, first, innings(RULES, [{ runsBat: 6 }, { runsBat: 6 }], { target: 11 }))).toEqual({ resultType: 'WIN', winnerSide: 'SECOND', margin: 3, marginType: 'WICKETS' });
    expect(decideResult(RULES, first, innings(RULES, [{ runsBat: 4 }], { target: 11 }))).toEqual({ resultType: 'WIN', winnerSide: 'FIRST', margin: 6, marginType: 'RUNS' });
    expect(decideResult(RULES, first, innings(RULES, [{ runsBat: 6 }, { runsBat: 4 }], { target: 11 }))).toMatchObject({ resultType: 'TIE' });
  });
});
