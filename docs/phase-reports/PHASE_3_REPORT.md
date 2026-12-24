# Phase 3 Implementation Report: Match Creation and Setup

**Status:** Complete and tested. Awaiting approval before starting Phase 4 (live ball-by-ball scoring).
**Date:** 24 Dec 2026

## 1. Summary

Teams can now arrange matches, both within a village and between villages, and set them up completely:
* squads (playing XI, substitutes and guests), with a captain and wicket-keeper;
* one scorer per team, and umpires;
* local rules, and the toss;
* a readiness check before the match starts.

The other village's team must accept an invitation before a match between villages is on. In-app notifications tell people about invitations, acceptances, squads, the toss and status changes.

The rules are the ones you approved on 24 Dec 2026, written up in `docs/architecture/MATCHES.md`. All five Phase 3 acceptance criteria are implemented in the backend and covered by automated tests against a real PostgreSQL database, and both the website and the Android app have the screens.

| Acceptance criterion (PRD Phase 3) | Where it is proven |
|---|---|
| 1. Two teams from the same village can play a match | `matches.int-spec.ts` · Playwright (full setup through the website, to a live match) · Flutter live-API test |
| 2. Two teams from different villages can play a match | `matches.int-spec.ts` (invite, accept, decline, withdraw, re-accept after changes, expiry) · Playwright (invite → notification → accept) |
| 3. Each team can assign one scorer | `matches.int-spec.ts` (one per team, enforced by the database; the scorer must be a member of that team's village) · Playwright · Flutter widget test |
| 4. Toss information is recorded | `matches.int-spec.ts` (toss, correction before the start, audit log) · Playwright · Flutter widget test |
| 5. Match setup is validated before starting | `matches.int-spec.ts` (toss and start refused with a list of what is missing) · Playwright (checklist) · Flutter widget test |

## 2. What was built

**Creating a match**
* **Who can create one:** the owner or captain of a team, or a village admin.
* **Settings:** date and time, venue, overs (5, 6, 10, 15, 20 or a custom number), players per side (2–15), guests per team (0–4, default 2), public or private, and local rules:
  * runs for a wide and a no-ball;
  * whether wides and no-balls are bowled again;
  * free hit after a no-ball;
  * maximum overs per bowler;
  * last man stands.
* **Same village:** scheduled immediately. The organiser can run everything: both squads, both scorers (they can score both sides), the toss, the start and the status. The other team's owner and captain are notified and can still correct their own squad until the toss.
* **Between villages:** the organiser's team is side A, and the other team is invited.
  * Its owner, captain or village admins accept, or decline with a reason.
  * The invitation expires 48 hours before the start.
  * After a decline or expiry, the organiser can invite another team or cancel.
  * Changing the time, venue or format after acceptance means the other team must accept again.
  * Each team picks only its own squad and scorer.
  * An accepted team can withdraw before the toss.

**Squads, scorers, umpires**
* **Squads:** the playing XI is in batting order, with up to 5 substitutes and a captain and wicket-keeper from the XI.
* **Guests:** players not in the team's squad count as guests. A guest must be a registered player from any village, is shown as "Guest" with their village, and the number of guests is limited.
* **One side only:** a player can be on only one side of a match. Squads lock at the toss.
* **Scorers:** one per team, a member of that team's village.
* **Umpires and referee:** recorded by name. They get no permissions, as the requirements specify.

**Toss, start and status**
* The toss is recorded only once both squads are complete. It can be corrected until the match starts.
* The start is allowed only when everything is ready. A checklist shows what is still missing.
* Statuses: Draft (waiting for the opponent) → Scheduled → Toss done → Live. A live match can be interrupted and resumed. A match can be cancelled (before the start) or abandoned (after the toss), with a reason. Every step is recorded in the audit log.

**Notifications (in-app):** a bell with an unread count on the website and in the Android app, plus a notifications page; "mark all as read" is available. People are told about:
* invitations, acceptances, declines and expiry;
* "match scheduled against your team", and squads picked for their team;
* being made scorer or umpire;
* the toss, the start, cancellations and interruptions.

**Website**
* New pages:
  * **Matches**: Upcoming, Live, Results and My matches.
  * **Create match**: your team, opponent search, format and local rules.
  * **Match centre**: both teams, squads with C, WK and Guest markers, scorers, toss, setup checklist and controls.
  * **Notifications**.
* Matches also appear on the home page (upcoming matches), on team pages (with a "Create match" button for owners and captains), in a new **Matches** tab on village pages, and on "My cricket", which highlights invitations waiting for you.

**Android:** the same features: matches list, create match, match details with accept/decline, squad picker, scorer, toss, start and status controls, edit match, umpires, inviting another team, and notifications with a bell.

**Sample data:** `npm run seed:dev` now also adds three matches:
* a live village match, the Kothapalli Sunday Derby;
* a scheduled match between villages;
* an invitation waiting for **Ravi Kumar (+91 90000 00100)** to accept, so you can try the flow.

## 3. Database
* Migration `1766700000000-Phase3Matches` adds `matches`, `match_teams`, `match_squads`, `match_scorers`, `match_officials`, `match_tosses` and `notifications`.
* The migration is reversible, and the test setup applies it, rolls it back and applies it again on every run.
* Rules enforced by the database:
  * one scorer per team in a match;
  * a player on one side only;
  * two sides per match;
  * team and village names saved with the match, so old matches still read correctly after a rename;
  * fixed lists of allowed statuses and settings.
* Ball-by-ball tables (`innings`, `ball_events`, results) come with Phase 4. Details are in `docs/architecture/DATABASE.md`.

## 4. API
There are 17 new endpoints, for 78 in total:
* 14 for matches, following the PRD paths `/matches`, `/matches/:id/toss`, `/matches/:id/scorers`, `/matches/:id/playing-xi` and `/matches/:id/start`, plus respond, opponent, eligible players, scorer candidates, officials and status;
* 3 for notifications.

New error codes: `MATCH_NOT_READY` (with the list of problems), `MATCH_LOCKED`, `INVITATION_CLOSED` and `TEAM_NOT_AVAILABLE`.

All endpoints are documented in `docs/api/API_CONTRACTS.md` and `docs/api/openapi.json`. The PRD endpoints `innings-transition`, `complete` and the scoring APIs belong to Phase 4.

## 5. Test results (all run on this machine, 24 Dec 2026)

| Suite | Result |
|---|---|
| Backend unit | **37 / 37 passed** |
| Backend integration (real PostgreSQL 16) | **96 / 96 passed** (21 new for matches and notifications, including simultaneous responses to one invitation) |
| Backend coverage (integration) | 92.5% lines · 90.1% statements · 91.8% functions · 70.5% branches (match services 97–100% lines) |
| Web E2E (Playwright, real API + production build) | **16 / 16 passed** (2 new: full village match setup to live; inter-village invitation → notification → accept) |
| Web typecheck + production build | Passed |
| Android `flutter analyze` | **No issues** |
| Android `flutter test` | **62 / 62 passed** (25 new) |
| Android ↔ live API tests | **3 / 3 passed** against the running backend (1 new: same-village match to LIVE) |

I also checked the match pages in a browser on desktop and phone sizes, which led to fixing the match card layout.

**Also fixed:** the end-to-end tests now build the website and API into their own folders (`.next-e2e` and `dist-e2e`). Before this, they used the same folders as `npm run dev`, so running the tests stopped or broke your dev servers.

## 6. Known issues and limitations
1. **A live match cannot be scored yet.** Live is the end of setup; ball-by-ball scoring, innings and the result come in Phase 4. Until then a live match can only be interrupted, resumed or abandoned.
2. **Invitations expire only when someone looks.** An expired invitation is marked when the match is next viewed or listed, and the organiser is notified then. A scheduled background job can come with Phase 8.
3. **Notifications are in-app only.** SMS and phone push notifications (Firebase) are Phase 8, as agreed. The Android bell refreshes when you return to the home screen, not in the background.
4. **The Android app has still not run on a real phone or emulator.** This machine has no Android SDK. It passes static analysis, 62 widget and unit tests, and 3 live API tests.
5. **Umpires are display-only.** Umpire confirmation of decisions (PRD §2.9) can be added in Phase 4 if you want it.
6. **No tournaments yet.** Matches are standalone; tournaments are Phase 7.

## 7. Decisions I made that need your confirmation
1. **At least 2 hours' notice for matches between villages**, so the other team has time to respond. Matches within a village can start at any time.
2. **Organisers may correct the toss** until the match starts (every correction is recorded).
3. **Up to 5 substitutes**, and the playing XI can be saved partly filled. It must be complete before the toss.
4. **Scorers must be members of their team's village**, so a guest player can't be a scorer.
5. **Private matches** are visible to members of both villages. Matches waiting for the opponent are visible only to the people involved.
6. **Organisers can change the opponent** before acceptance. If the new opponent is from the same village, the match becomes a village match and is scheduled immediately.

## 8. Questions before Phase 4 (live scoring)
1. **Scoring screen:** Android only, or the website too? The requirements focus on Android for scorers.
2. **Corrections:** may the scorer correct only the last ball, or any ball in the current over? Corrections are always recorded with a reason (PRD §8.6).
3. **Retired batters and run-outs at either end:** should these be supported in the first version?
4. **Super Over:** the requirements call it a "future extension". Shall I leave it out of Phase 4?

## 9. Setup
On an existing database run `npm run backend:migrate`, and optionally `npm run seed:dev -w services/backend` for the sample matches. Then run `npm run dev`. To try the invitation, log in as Ravi Kumar (+91 90000 00100) and open the bell.
