import { DeliveryEvent, EngineRules, InningsEvent, replay } from '../scoring/engine';
import { playerMatchLines, SideInput } from './stat-lines';

const RULES: EngineRules = {
  overs: 2,
  ballsPerOver: 6,
  playersPerSide: 3,
  wideRuns: 1,
  noBallRuns: 1,
  wideIsReball: true,
  noBallIsReball: true,
  freeHitOnNoBall: true,
  maxOversPerBowler: null,
  lastManStands: false,
};
const A: SideInput = { matchTeamId: 'mtA', teamId: 'tA', playing: ['a1', 'a2', 'a3'], wicketKeeperId: 'a3' };
const B: SideInput = { matchTeamId: 'mtB', teamId: 'tB', playing: ['b1', 'b2', 'b3'], wicketKeeperId: 'b2' };

let seq = 0;
const ball = (e: Partial<DeliveryEvent>): InningsEvent => ({
  type: 'DELIVERY',
  id: `e${++seq}`,
  seq,
  strikerId: 'a1',
  nonStrikerId: 'a2',
  bowlerId: 'b1',
  runsBat: 0,
  extraType: 'NONE',
  extraRuns: 0,
  wicket: null,
  ...e,
});

describe('player match lines', () => {
  it('builds batting, bowling and fielding figures for every player in both XIs', () => {
    seq = 0;
    const first = replay(
      RULES,
      [
        ball({ runsBat: 4 }),
        ball({ runsBat: 6 }),
        ball({ extraType: 'WIDE' }),
        ball({ wicket: { kind: 'CAUGHT', dismissedPlayerId: 'a1', fielderId: 'b3' } }),
        ball({ strikerId: 'a3', runsBat: 1 }),
        ball({ strikerId: 'a2', nonStrikerId: 'a3', wicket: { kind: 'STUMPED', dismissedPlayerId: 'a2', fielderId: null } }),
      ],
      A.playing,
      null,
    );
    const lines = playerMatchLines([A, B], [{ state: first, battingMatchTeamId: 'mtA', bowlingMatchTeamId: 'mtB' }]);
    expect(lines).toHaveLength(6);
    const by = (id: string) => lines.find((l) => l.playerId === id)!;
    expect(by('a1')).toMatchObject({ batted: true, batRuns: 10, batBalls: 3, fours: 1, sixes: 1, out: true, dismissal: 'CAUGHT', teamId: 'tA' });
    expect(by('a3')).toMatchObject({ batted: true, batRuns: 1, out: false, dismissal: null });
    expect(by('b1')).toMatchObject({ batted: false, bowlBalls: 5, bowlRuns: 12, bowlWickets: 2, wides: 1, teamId: 'tB' });
    expect(by('b3')).toMatchObject({ catches: 1, runOuts: 0 });
    // Stumped with no fielder named: credited to the bowling side's keeper.
    expect(by('b2')).toMatchObject({ stumpings: 1, batted: false, bowlBalls: 0 });
  });

  it('credits run-outs, ignores substitute fielders, and keeps a retired-hurt batter not out', () => {
    seq = 0;
    const s = replay(
      RULES,
      [
        ball({ runsBat: 1 }),
        { type: 'RETIREMENT', id: 'r1', seq: ++seq, playerId: 'a2', kind: 'RETIRED_HURT' },
        ball({ strikerId: 'a3', nonStrikerId: 'a1', wicket: { kind: 'RUN_OUT', dismissedPlayerId: 'a3', fielderId: 'b2' } }),
      ],
      A.playing,
      null,
    );
    const lines = playerMatchLines([A, B], [{ state: s, battingMatchTeamId: 'mtA', bowlingMatchTeamId: 'mtB' }]);
    const by = (id: string) => lines.find((l) => l.playerId === id)!;
    expect(by('b2').runOuts).toBe(1);
    expect(by('a2')).toMatchObject({ out: false, dismissal: 'RETIRED_HURT' });
    expect(by('a3')).toMatchObject({ out: true, dismissal: 'RUN_OUT' });
    expect(by('b1').bowlWickets).toBe(0); // a run-out is not the bowler's

    seq = 0;
    const caughtBySub = replay(RULES, [ball({ wicket: { kind: 'CAUGHT', dismissedPlayerId: 'a1', fielderId: 'sub9' } })], A.playing, null);
    const withSub = playerMatchLines([A, B], [{ state: caughtBySub, battingMatchTeamId: 'mtA', bowlingMatchTeamId: 'mtB' }]);
    expect(withSub.find((l) => l.playerId === 'sub9')).toBeUndefined();
    expect(withSub.reduce((n, l) => n + l.catches, 0)).toBe(0);
    expect(withSub.find((l) => l.playerId === 'b1')!.bowlWickets).toBe(1);
  });
});
