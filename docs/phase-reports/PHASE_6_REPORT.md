# Phase 6 Implementation Report: Match History and Statistics

**Status:** Complete and tested. Awaiting approval before starting Phase 7 (tournament management).
**Date:** 25 Dec 2026

## 1. Summary
Every completed match now feeds statistics automatically, from the official ball-by-ball records. That covers:
* player career figures, the PRD §5.4 list in full;
* team and village records;
* 8 leaderboards with filters.

Match history can be searched by text, player, team, village, match type and date. A correction or undo recalculates the affected statistics at once, in the same transaction as the change.

| Acceptance criterion (PRD Phase 6) | Where it is proven |
|---|---|
| 1. Completed matches remain accessible | `statistics.int-spec.ts` (completed matches keep their detail and full scorecard) · Playwright `history.spec.ts` (results list, search) |
| 2. Match history can be searched | `statistics.int-spec.ts` (text, player, team, village, type, date range; `%` matched literally) · Playwright (search box and type filter) · Flutter widget and live tests |
| 3. Player statistics are calculated from official match records | `stat-lines.spec.ts` (pure calculation from the replayed innings) · `statistics.int-spec.ts` (runs, strike rate, economy, catches, best figures from real scored matches; live and private matches not counted) · Playwright (player page after a match) |
| 4. Corrections are reflected in recalculated statistics | `statistics.int-spec.ts`: a 6 corrected to 2 counts as 2. An undo that reopens a finished match removes it from the statistics until it ends again, then the new balls count |
| 5. Historical data remains linked correctly | `statistics.int-spec.ts`: after a player leaves the team and the team is renamed, the player's history and the team's leaderboard still hold, showing the team name as it was in that match |

## 2. What was built
**Statistics engine** (`services/backend/src/statistics/`, design in `docs/architecture/STATISTICS.md`):
* **One row per player per match** (`player_match_stats`), rewritten after every ball, undo or correction from the ACTIVE ball events. Totals are never typed in or patched.
* **Player:**
  * **Batting:** matches, innings, not outs, runs, balls, average, strike rate, highest (e.g. `40*`), 4s, 6s, 50s, 100s.
  * **Bowling:** overs, runs, wickets, maidens, average, economy, strike rate, best (e.g. `3/12`).
  * **Fielding:** catches, run-outs, stumpings.
  * **History:** match-by-match record with links to each match.
* **Team:** played/won/lost/tied/no result, win %, last-5 form, highest and lowest totals, top run scorers and wicket takers.
* **Village:** teams, players, matches, record against other villages, top players.
* **Leaderboards:**
  * Categories: most runs, most wickets, best average, best strike rate, best economy, most sixes, most fours, best all-rounders.
  * Filters: village, team, season, date range.
  * **Minimum qualification** before rate-based rankings are shown, as the PRD requires (§12.3).
* **Match search:** `GET /matches` also takes text (title, team, village, venue), player, match type and date range.
* Matches scored before this phase are filled in automatically when the API starts.

**Website:**
* **Leaderboards** in the main navigation. Filters are kept in the address, so a leaderboard can be shared.
* **Statistics section on every player page,** with Career / this year / last year chips and the match-by-match table.
* **Record section on team pages.**
* **New Stats tab on village pages.**
* **Search and filters on the Matches page.**

**Android:**
* **Player profile:** a Statistics section (season chips; batting, bowling and fielding cards; best figures; match-by-match history opening the match).
* **Team page:** a Record section.
* **Village page:** a Statistics section, with a button to that village's leaderboards.
* **Leaderboards screen** (category chips, village and season filters, qualification banner), reachable from Home, Matches and villages.
* **Matches:** a search box, match type chips and a date-range filter on every tab.

**Sample data:**
* `npm run seed:history -- Gollapalle Dargipalle` plays complete matches ball by ball through the real scoring service. Your dev database now has **8 completed matches**: 3 in each village and 2 between the villages.
* Their dates are spread over the past weeks.
* `seed:squad` (Phase 5) gave each village 20 players and 2 teams.

## 3. Database and API
* Migration `1766900000000-Phase6Statistics` adds `player_match_stats` and two search indexes. It is reversible, and it is applied, rolled back and applied again on every test run. No existing data changes.
* New endpoints:
  * `GET /players/:id/stats`
  * `GET /teams/:id/stats`
  * `GET /villages/:id/stats`
  * `GET /leaderboards`
* `GET /matches` gains search filters.
* Everything is documented in `docs/api/API_CONTRACTS.md`, `openapi.json` is regenerated, and the shared types are added.

## 4. Test results (run on this machine, 25 Dec 2026)
| Suite | Result |
|---|---|
| Backend unit | **53 / 53** (2 new for the statistics calculation) |
| Backend integration (real PostgreSQL) | **121 / 121** (7 new for Phase 6) |
| Web E2E (Playwright, real API + production build) | **20 / 20** (1 new: completed match → player, team, village statistics, leaderboards, search) |
| Web typecheck + production build | Passed |
| Android `flutter analyze` | **No issues** |
| Android `flutter test` | **135 passed** (24 new), 6 live-API tests skipped without a server |
| Android ↔ live API tests | **6 / 6** (1 new: a match played to completion, then player, team and village statistics, leaderboards and match search checked) |

## 5. Decisions I made (please confirm)
1. **Which matches count:** only **completed, public** matches.
   * A match in progress counts once it ends.
   * Abandoned and cancelled matches don't count.
   * **Private matches never count,** so public figures can't reveal them.
2. **Qualification for rate-based leaderboards** (village matches are short, so the bars are lower than professional cricket):
   * batting average: 3 innings and 1 dismissal;
   * strike rate: 30 balls faced;
   * economy: 5 overs bowled;
   * all-rounders: 30 runs and 2 wickets, ranked by runs + 20 per wicket.
3. **Village filter = the player's own village.** A guest playing for another village's team still counts for their home village.
4. **Village record counts wins and losses only against other villages.** A match between two teams of the same village is listed but not counted as a win or a loss.
5. **Season = calendar year.**
6. **Matches played = being in the playing XI,** whether or not the player batted or bowled.

## 6. Known limitations
1. **No tournament filter yet.** Tournaments are Phase 7; the filters are built to take one.
2. **Economy assumes 6-ball overs.** For matches with 4–8 balls an over, overs on the statistics pages are counted in 6-ball overs.
3. **Substitute fielders** (not in the playing XI) don't get catch or run-out credit.
4. **Seeded sample matches** all happen to be 6 overs and 8 a side.

## 7. How to try it
Your dev servers already have Phase 6.
1. Open **Leaderboards** in the top bar.
2. Open **Dargipalle → Stats**.
3. Open a player such as **Upender Rao** (81 runs in 5 matches).
4. Open **Matches → Results** and search "Trophy".
