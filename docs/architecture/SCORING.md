# Live scoring engine (Phase 4)

Approved on 24 Dec 2026:
* scoring on Android and on the website;
* undo the last ball, and correct any ball of the current innings with a reason;
* retired hurt / retired out, and run-outs at either end;
* no Super Over yet.

## Event log, not counters

* **Events:** every ball is stored as a `ball_events` row (type DELIVERY or RETIREMENT), with a running `seq` within the innings.
* **Recalculation:** the score, scorecard, run rates, strike and bowler state are always recalculated by replaying the ACTIVE events through `src/scoring/engine.ts`, a pure function with its own unit tests. This follows PRD §9.4: "Scorecards must be calculated from the ball-event records".
* **Cached totals:** `innings.runs`, `wickets`, `legal_balls` and `last_seq` hold a copy of the totals, refreshed after every change, for lists.
* **Append-only:** a database trigger allows only `status` to change (ACTIVE → SUPERSEDED / UNDONE) and blocks deletes. History therefore can't be silently rewritten (PRD §8.6).

## Writing a ball

1. Lock the match row. This serialises all scoring for the match (PRD §8.5, single official source).
2. If the `clientEventId` is already stored, return the current state. Retries and double taps are harmless.
3. Check that the user is the scorer of the side batting in this innings, and that the match is live and the innings not over (PRD §8.4). Otherwise 403 / 409.
4. If `expectedSeq` is sent and differs from `innings.last_seq`: 409 STALE_SCORE.
5. Validate the ball against the replayed state:
   * positions (see the API contract);
   * the Laws (wicket types by ball type, free hit);
   * the match rules.
6. Insert the event, recalculate, and move the match on:
   * innings 1 over: INNINGS_BREAK, and innings 2 is created with target = runs + 1;
   * first ball of innings 2: LIVE;
   * innings 2 over: COMPLETED, and the result is saved.

## Laws and match rules applied

| Situation | Treatment |
|---|---|
| Wide | `wideRuns` penalty plus runs run, all extras charged to the bowler. Not a ball faced. Re-bowled when `wideIsReball` |
| No-ball | `noBallRuns` penalty, plus bat runs credited to the batter (or byes). The batter faces it. Re-bowled when `noBallIsReball`. The next ball is a free hit when `freeHitOnNoBall`, and it stays a free hit through illegal balls |
| Byes and leg-byes | Extras. Not charged to the bowler; the batter faces the ball |
| Strike | Changes on an odd number of runs actually run (penalties are not run) and at the end of each over |
| Caught | The new batter takes strike (2022 Laws) |
| Run out | At either end; runs completed count |
| Bowler's wicket | Bowled, caught, lbw, stumped and hit wicket count for the bowler; run-outs don't |
| All out | `playersPerSide − 1` wickets, or when nobody is left to come in. With `lastManStands`, the last batter bats alone and keeps strike |
| Retired hurt | Not out; may return when a place is free |
| Retired out | A wicket, not credited to the bowler |
| Maiden | An over with no runs charged to the bowler |
| Result | Chasing side reaches the target: won by (max wickets − wickets) wickets. Scores level: tie. Otherwise: won by the run difference. Second innings closed early: no result |

## Corrections (PRD §8.6)

* **Undo:** the latest event only, by the batting side's scorer or the match controller. You send `expectedSeq`, so you can't undo a ball you haven't seen. The event becomes UNDONE. Undoing can reopen a finished innings or remove a result.
* **Correct:** any delivery of the innings in progress, with a reason.
  * You can change runs, the extra type (within the same legality), extra runs, the wicket kind and the fielder.
  * You can't change the batters, the bowler, whether the ball was legal, or who was out. Those would shift the order of later balls, so undo instead.
  * The original becomes SUPERSEDED, and a replacement with the same `seq` and `replaces_event_id` becomes ACTIVE.
* **Records:** both actions write a `ball_event_corrections` row (who, why, when) and an audit-log entry. The scorecard shows corrected balls and the correction history.
