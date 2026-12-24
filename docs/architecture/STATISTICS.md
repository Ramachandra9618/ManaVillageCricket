# Match History and Statistics (Phase 6)

## Principle: statistics come only from the official ball records
Nobody types statistics in. After every scoring change (a ball, retirement, undo, correction, or closing an innings), `ScoringService.afterChange` replays the match's **ACTIVE** ball events with the scoring engine. It then rewrites that match's rows in `player_match_stats`, all inside the same transaction as the change. So:

* **A correction or undo is reflected immediately** (acceptance criterion 4). Superseded and undone balls are not ACTIVE, so they never count.
* **Statistics can always be rebuilt from the ball log.** `ScoringService.rebuildStats(matchId)` does it for one match. On start-up, the API backfills any match that has balls but no statistics rows.

```
ball_events (ACTIVE) ──replay──▶ InningsState (batters, bowlers, dismissals)
        │                                │
        └──── scoring transaction ───────┴─▶ playerMatchLines() ──▶ player_match_stats (one row per player per match)
                                                                         │
        GET /players/:id/stats, /teams/:id/stats, /villages/:id/stats, /leaderboards  ◀── SQL sums with filters
```

## `player_match_stats`
There is one row for every player in either playing XI, whether they batted or not. Playing counts as a match played. The row holds:
* **Batting:** `batted`, runs, balls, 4s, 6s, `out`, dismissal.
* **Bowling:** legal balls, runs conceded, wickets, maidens, wides, no-balls.
* **Fielding:** catches, run-outs, stumpings.
* **Team:** `team_id` and `match_team_id`, the team the player played for in that match.

`playerMatchLines()` in `src/statistics/stat-lines.ts` is a pure function and has unit tests. Fielding credit comes from the dismissals:
* the catcher (caught and bowled: the bowler);
* the fielder of a run-out;
* for a stumping, the named fielder, or else the bowling side's wicket-keeper.

Substitute fielders, who aren't in a playing XI, get no row.

## What counts
* **Only `COMPLETED` and `PUBLIC` matches count.** A match in progress counts once it finishes; an undo that reopens a finished match removes it again until it ends.
* **Abandoned and cancelled matches don't count.**
* **Private matches don't count,** so a player's public figures never reveal a private match.
* **Rows are kept for every match,** so these rules can change without recalculating anything.

## Definitions
| Figure | Rule |
|---|---|
| Innings (batting) | Matches in which the player came in to bat. Not outs include retired hurt and batters still in at the end |
| Batting average | runs ÷ dismissals; `null` with no dismissals |
| Strike rate | runs × 100 ÷ balls faced |
| Highest score | Most runs in a match, not out first on equal runs (`40*`) |
| Fifties / hundreds | 50–99 / 100+ in a match |
| Overs | Legal balls ÷ 6 |
| Economy | Runs conceded × 6 ÷ legal balls. Wides and no-balls count against the bowler; byes and leg-byes don't |
| Bowling average / strike rate | Runs ÷ wickets / balls ÷ wickets |
| Best bowling | Most wickets, then fewest runs (`3/12`) |
| Team totals | Highest and lowest completed innings |
| Win % | Won ÷ matches with a result |
| Village record | Wins and losses count only matches against other villages. A village derby is always won by the village |

Leaderboard qualification lives in `QUALIFY`, in `src/statistics/statistics.service.ts`; see `API_CONTRACTS.md`. Ties share a rank.

## Filters
Season is the calendar year in India time. The date range is inclusive. The village filter uses the player's own village, so a guest playing for another village's team still counts for their home village. The team filter means matches played for that team.

## History stays linked (acceptance criterion 5)
* Match rows, `match_teams` name snapshots and ball events are never deleted.
* Statistics point at the player and team IDs, not names.
* A player leaving a team, or a team being renamed, changes nothing in past records. The player's history shows the team name as it was in that match.

## Scale
Each scoring change rewrites about 22 small rows for one match. Statistics queries sum indexed rows (`ix_pms_player`, `ix_pms_team`). If leaderboards over many seasons get slow, a materialised view per season is the next step. The row table stays the single source.
