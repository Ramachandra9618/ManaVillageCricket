# Phase 4 Implementation Report: Live Ball-by-Ball Scoring

**Status:** Complete and tested. Awaiting approval before starting Phase 5 (live match viewer with real-time updates).
**Date:** 24 Dec 2026

## 1. Summary

Matches can now be scored ball by ball, from the first delivery to the result, on Android and on the website. The scorer of the batting team enters each ball. The server checks the scorer's permission and the Laws of cricket on every ball, and applies the match's local rules. It switches scoring to the other team's scorer at the innings break and works out the result.

The server never keeps a running total. Every ball is a permanent event, and the score is recalculated from those events each time. Undo and corrections never delete or overwrite anything: the original stays in the record with who changed it and why.

The approach you approved ("go ahead with your thoughts") is what was built:
* scoring on both Android and the website;
* undo the last ball, and correct any ball of the current innings with a reason;
* retired hurt / retired out and run-outs at either end included;
* Super Over left for later.

| Acceptance criterion (PRD Phase 4) | Where it is proven |
|---|---|
| 1. Only the current batting team's assigned scorer can enter official scores | `scoring.int-spec.ts` (the other scorer, the organiser, an outsider and an anonymous user are all refused) · Playwright · Flutter widget and live tests |
| 2. The non-batting team's scorer has read-only access | `scoring.int-spec.ts` (`canScore: false`, no scoring options, 403 SCORING_NOT_ALLOWED) · Flutter live test |
| 3. Scoring permission changes automatically when the innings changes | `scoring.int-spec.ts` (innings break: scorer A refused, scorer B allowed) · Playwright · Flutter live test |
| 4. Duplicate ball submissions are prevented | `scoring.int-spec.ts` (3 simultaneous identical submissions store one ball; a stale screen is refused with STALE_SCORE) |
| 5. Score corrections are recorded in audit history | `scoring.int-spec.ts` (original kept as SUPERSEDED, correction record and audit log with before/after and reason, database refuses edits/deletes) · Playwright (correction appears on the public scorecard) |
| 6. Score calculations follow configured match rules | `engine.spec.ts` (11 unit tests) · `scoring.int-spec.ts` (local rules: no wide penalty, wides counted as balls, no free hit) |

## 2. What was built

**Scoring engine** (`services/backend/src/scoring/engine.ts`). This is a pure function with no database access, so it can be tested on its own. It replays an innings from its balls. It handles:
* **Runs:** runs, 4s and 6s; strike changes on odd runs and at the end of each over.
* **Wides and no-balls:** penalty runs set by the match rules; re-bowled or not, as the match rules say.
* **Free hits:** after a no-ball, and they continue through illegal balls.
* **Byes and leg-byes:** extras, not charged to the bowler.
* **Wickets:** bowled, caught (the new batter takes strike), lbw, stumped, hit wicket, run out at either end, obstructing the field, hit the ball twice.
* **Retirements:** retired hurt (can return) and retired out.
* **End of innings:** all out (including "last man stands"), overs complete, or target reached.
* **Figures:** maidens, fall of wickets, run rate, required run rate, runs needed and balls left.
* **Result:** won by runs, won by wickets, or tie.

**Scoring service and API:**
* **Recording:** record a ball or a retirement; undo; correct a ball; the organiser can close an innings early. You can fetch the live score and the full scorecard.
* **Per-ball checks:** the scorer's permission, the batters at the crease, the bowler (not two overs in a row, the over limit), runs and extras, and which wickets are possible on that ball (e.g. only a run-out on a free hit).
* **Automatic flow:**
  * innings break, with the target set;
  * the second innings opens for the other team's scorer;
  * the result is saved;
  * notifications go out at the innings break and at the result.
* **Safety:** "Start match" now creates the first innings. Resuming an interruption during the innings break goes back to the break.

**Website:**
* **Match page:** a live scoreboard showing both innings, batters with the striker marked, the bowler, run rate, target / "Need X off Y balls" / required rate, a free-hit badge, and the recent balls colour-coded (4s, 6s, wickets, extras, corrected balls). It refreshes every 10 seconds; instant push updates come in Phase 5. There's a "Score this match" button for the scorer and a "Full scorecard" link.
* **Scoring screen:**
  * set-up for openers, the new batter or the new bowler, shown only when needed (bowlers who can't bowl are greyed out with the reason);
  * a big run keypad, toggles for wide, no-ball, bye and leg-bye, and a wicket dialog that offers only the dismissals possible on that ball;
  * a free-hit banner;
  * undo, retire, correct a ball (tap a ball, change it, give a reason) and close innings.
* **Full scorecard page:** batting and bowling tables, extras, did not bat, fall of wickets, ball by ball, and the correction history (who, when, why).
* **Match cards** now show the scores and the result.

**Android:** the same scoreboard (refreshed every 10 s), the scoring screen with the same rules and dialogs, and a full scorecard screen with one tab per innings.

**Sample data:** the live "Kothapalli Sunday Derby" now has 2.2 overs played (26/1). Ravi Kumar (+91 90000 00100) is its Warriors scorer and can carry on scoring.

## 3. Database
* Migration `1766800000000-Phase4Scoring` adds:
  * `innings`, with cached totals for lists;
  * `ball_events`, the append-only log of every ball. A database trigger allows only the status to change (ACTIVE → SUPERSEDED or UNDONE) and blocks deletes;
  * `ball_event_corrections`;
  * `match_results`.
* Duplicate protection:
  * one stored ball per client submission ID;
  * one active ball per position in the innings.
* The migration is reversible, and it is applied, rolled back and applied again on every test run.
* Details are in `docs/architecture/DATABASE.md` and `docs/architecture/SCORING.md`.

## 4. API
There are 7 new endpoints, for 85 in total, using the PRD's paths:
* `POST /matches/:id/innings/:inningsId/balls`
* `GET /matches/:id/score`
* `GET /matches/:id/scorecard`
* `POST /matches/:id/balls/:eventId/corrections`
* `POST /matches/:id/innings-transition`
* retirements and undo

New error codes: SCORING_NOT_ALLOWED, STALE_SCORE, INNINGS_COMPLETE, INVALID_DELIVERY. Everything is documented in `docs/api/API_CONTRACTS.md`, and `openapi.json` has been regenerated.

## 5. Test results (all run on this machine, 24 Dec 2026)

| Suite | Result |
|---|---|
| Backend unit | **48 / 48 passed** (11 new for the scoring engine) |
| Backend integration (real PostgreSQL 16) | **108 / 108 passed** (12 new for scoring) |
| Backend coverage (integration) | 92.4% lines (scoring service 92%, engine 94%) |
| Web E2E (Playwright, real API + production build) | **18 / 18 passed** (2 new: a full innings with a wide, an undo and a correction; the chase to a result, with spectators read-only and the correction visible on the scorecard) |
| Web typecheck + production build | Passed |
| Android `flutter analyze` | **No issues** |
| Android `flutter test` | **88 / 88 passed** (26 new) |
| Android ↔ live API tests | **4 / 4 passed** (1 new: a match scored to a result by two different scorers, including a refused scorer, a stale screen and an undo) |

I also looked at the scoreboard and scorecard in a browser with the sample data. The scorecard adds up (batters 24 + extras 2 = 26).

## 6. Fixed along the way
1. **Local rules bug from Phase 3.** If an organiser set only some local rules, the ones left unset were stored empty instead of using the defaults. Matches created that way could give the scoring engine missing values. This is fixed, and a test covers it.
2. **Scoring screen:**
   * choosing "Wide" while the previous ball was still saving lost the choice;
   * undoing the first ball made the scorer pick the openers again.

   Both are fixed.
3. **Android live tests now run against the test database,** so they no longer leave sample villages in your dev data. They used to; you'll see a few "Rampur …" and "Kondapur …" test villages from earlier runs, which can be removed.

## 7. Known issues and limitations
1. **Spectators see updates every 10 seconds, not instantly.** Push updates over WebSockets, sharing links and reconnection are Phase 5, as the requirements plan it.
2. **Corrections are limited by design.** A correction can change runs, extras, the type of dismissal and the fielder. To change who batted or bowled, whether a ball was legal, or who was out, undo back to that ball. Changing those mid-innings would silently shift every later ball.
3. **One scorer per team.** If a scorer's phone dies, the organiser must assign another scorer (Assign scorer on the match page).
4. **No Super Over, no Duckworth-Lewis.** A tie is recorded as a tie. A rain-shortened chase is closed by the organiser as "no result".
5. **Player statistics (career runs, averages) are not yet calculated.** The ball records are complete, so Phase 6 can derive them.
6. **The Android app still hasn't run on a real phone or emulator.**

## 8. Decisions I made that need your confirmation
1. **The match organiser can also correct or undo** balls, not only the batting team's scorer (for disputes). Only the batting team's scorer can enter new balls.
2. **A catch must name the catcher.** For caught-and-bowled, choose the bowler.
3. **Closing the second innings early gives "no result"**, rather than a result on runs.
4. **Undo can reopen a finished innings or match.** This covers a wrong final ball; the result is removed until the match ends again.

## 9. Questions before Phase 5 (live viewer)
1. **Share links:** a public page at a short link (e.g. `…/m/AbC123`) that works without logging in, with a WhatsApp share button. OK?
2. **Live updates:** Phase 5 replaces 10-second refreshing with instant updates over WebSockets (Socket.IO, with Redis later, as in your stack). Anything else for the spectator screen?

## 10. Setup
Run `npm run backend:migrate`, then optionally `npm run seed:dev -w services/backend`, then `npm run dev`. To try scoring, log in as Ravi Kumar (+91 90000 00100), open the "Kothapalli Sunday Derby" and tap **Score this match**.
