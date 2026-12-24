import type { InningsState } from '../scoring/engine';

/** One player's figures in one match: a row of player_match_stats. */
export interface StatLine {
  playerId: string;
  matchTeamId: string;
  teamId: string;
  batted: boolean;
  batRuns: number;
  batBalls: number;
  fours: number;
  sixes: number;
  out: boolean;
  dismissal: string | null;
  bowlBalls: number;
  bowlRuns: number;
  bowlWickets: number;
  maidens: number;
  wides: number;
  noBalls: number;
  catches: number;
  runOuts: number;
  stumpings: number;
}

export interface SideInput {
  matchTeamId: string;
  teamId: string;
  /** The playing XI: everyone here has played the match, batted or not. */
  playing: string[];
  wicketKeeperId: string | null;
}

export interface InningsInput {
  state: InningsState;
  battingMatchTeamId: string;
  bowlingMatchTeamId: string;
}

/**
 * Per-player figures for a match, from the replayed innings (PRD §5.4, §12.1). Pure: the caller stores them.
 * Fielding credit comes from the dismissals: the catcher (caught and bowled: the bowler), the fielder of a
 * run-out, and for stumpings the named fielder or else the bowling side's wicket-keeper. Fielders who are not
 * in either playing XI (substitutes) get no line.
 */
export function playerMatchLines(sides: SideInput[], innings: InningsInput[]): StatLine[] {
  const lines = new Map<string, StatLine>();
  for (const side of sides) {
    for (const playerId of side.playing) {
      lines.set(playerId, {
        playerId,
        matchTeamId: side.matchTeamId,
        teamId: side.teamId,
        batted: false,
        batRuns: 0,
        batBalls: 0,
        fours: 0,
        sixes: 0,
        out: false,
        dismissal: null,
        bowlBalls: 0,
        bowlRuns: 0,
        bowlWickets: 0,
        maidens: 0,
        wides: 0,
        noBalls: 0,
        catches: 0,
        runOuts: 0,
        stumpings: 0,
      });
    }
  }
  const keeperOf = (matchTeamId: string) => sides.find((s) => s.matchTeamId === matchTeamId)?.wicketKeeperId ?? null;

  for (const inn of innings) {
    for (const b of inn.state.batters) {
      const line = lines.get(b.playerId);
      if (line) {
        line.batted = true;
        line.batRuns += b.runs;
        line.batBalls += b.balls;
        line.fours += b.fours;
        line.sixes += b.sixes;
        line.out = b.dismissal !== null;
        line.dismissal = b.dismissal?.kind ?? (b.retiredHurt ? 'RETIRED_HURT' : null);
      }
      const d = b.dismissal;
      if (!d) continue;
      const fielder =
        d.kind === 'CAUGHT' ? d.fielderId : d.kind === 'RUN_OUT' ? d.fielderId : d.kind === 'STUMPED' ? (d.fielderId ?? keeperOf(inn.bowlingMatchTeamId)) : null;
      const f = fielder ? lines.get(fielder) : undefined;
      if (!f) continue;
      if (d.kind === 'CAUGHT') f.catches++;
      else if (d.kind === 'RUN_OUT') f.runOuts++;
      else f.stumpings++;
    }
    for (const bw of inn.state.bowlers) {
      const line = lines.get(bw.playerId);
      if (!line) continue;
      line.bowlBalls += bw.legalBalls;
      line.bowlRuns += bw.runs;
      line.bowlWickets += bw.wickets;
      line.maidens += bw.maidens;
      line.wides += bw.wides;
      line.noBalls += bw.noBalls;
    }
  }
  return [...lines.values()];
}
