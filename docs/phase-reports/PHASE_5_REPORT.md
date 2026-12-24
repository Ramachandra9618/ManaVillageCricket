# Phase 5 Implementation Report: Live Match Viewer

**Status:** Complete and tested. Awaiting approval before starting Phase 6 (match history and statistics).
**Date:** 24 Dec 2026

## 1. Summary
Spectators now see every ball the moment it is scored, on the website and on Android, without refreshing. If their connection drops, they catch up automatically when it comes back. Every match has a short share link that opens without logging in (for public matches), and a WhatsApp button that sends the live score with the link.

| Acceptance criterion (PRD Phase 5) | Where it is proven |
|---|---|
| 1. Spectators can view live scores | `live.int-spec.ts` (anonymous viewer gets a ticket and the score) · Playwright `live.spec.ts` (logged-out visitor) · Flutter live test |
| 2. Score updates appear without manual page refresh | `live.int-spec.ts` (update pushed after ball, undo, interruption) · Playwright: each ball must appear on the spectator's page **within 3 s**, faster than any polling · Flutter live test (update within 3 s) |
| 3. Reconnected users receive the latest score | `live.int-spec.ts` (disconnect, 2 balls, reconnect: score complete, each ball once) · Playwright: the spectator's connection is cut, 2 balls are bowled, the page catches up after reconnecting · Flutter unit tests (rejoin with a fresh ticket on reconnect) |
| 4. Spectators cannot modify official scores | The socket accepts no writes; a spectator's REST attempt is refused (403) and nothing is broadcast (`live.int-spec.ts`) · Playwright and Flutter: no scoring controls for spectators |

## 2. What was built
**Backend** (`services/backend/src/live/`, details in `docs/architecture/LIVE.md`):
* **Socket.IO** namespace `/live`. After every successful change to a match (ball, undo, correction, retirement, innings close, toss, start, interruption, squads, scorers, edits, invitation answers), everyone watching gets `match:update`. Refused requests send nothing.
* **No score data in the push.** Viewers refetch the score through the normal API with their own permissions, so private matches never leak, and the score always comes from one place.
* **Join tickets:** a 5-minute signed ticket, given only to people allowed to see the match (anyone for public matches; for private ones, people involved and members of the two villages).
* **Share links:** `GET /matches/share/:slug` resolves the short code every match already has.
* No database changes were needed.

**Website:**
* The match page, scorecard and scoring screen update instantly.
* A **"● Live updates" pill** shows the connection; it shows "Reconnecting…" while the connection is down.
* Polling stays as a safety net: every 10 s while disconnected, every 30 s while connected.
* **Share card** on every match: the short link, **Share on WhatsApp** (teams, scores, status, link), **Copy link**, and the phone's share sheet where available.
* **`/m/<code>`** opens the match; private or unknown links show "Match not found" with a log-in link.

**Android:**
* The same live updates on the match centre, scorecard and scoring screen, with the Live / Reconnecting indicator.
* It refetches when the app returns to the foreground.
* **Share** (system share sheet: WhatsApp etc.) and **Copy link** on the match centre.
* The scoring screen ignores the echo of the scorer's own ball, so their picks for the next ball are kept.

**Also done today:** you couldn't create a match because your villages had no teams. Gollapalle and Dargipalle now have 20 players and 2 teams each. A new command, `npm run seed:squad -w services/backend -- <village>`, does the same for any village.

## 3. API
* Two new endpoints, `POST /matches/:id/live-ticket` and `GET /matches/share/:slug`, plus the Socket.IO events. All are documented in `docs/api/API_CONTRACTS.md` ("Live viewer").
* `openapi.json` has been regenerated.
* New shared types: `LiveTicket`, `MatchUpdate`.

## 4. Test results (run on this machine, 24 Dec 2026)
| Suite | Result |
|---|---|
| Backend unit | **51 / 51** (3 new: ticket signing, expiry, tampering) |
| Backend integration (real PostgreSQL) | **114 / 114** (6 new for live viewing) |
| Web E2E (Playwright, real API + production build) | **19 / 19** (1 new: instant updates, connection cut and reconnect, WhatsApp text, share link, spectator read-only) |
| Web typecheck + production build | Passed |
| Android `flutter analyze` | **No issues** |
| Android `flutter test` | **111 passed** (23 new), 5 live-API tests skipped without a server |
| Android ↔ live API tests | **5 / 5** (1 new: real socket as a logged-out spectator, update within 3 s, forged ticket refused) |

## 5. Known limitations
1. **One API server.** With more than one API instance, a Redis adapter must be added (planned in Phase 8). It's a small change.
2. **Pushes carry no score,** so each update costs every viewer one small API call. That's fine for village audiences; for a very large audience it would need caching.
3. **Android doesn't yet open `/m/...` links inside the app.** They open in the browser, which shows the match.
4. **WhatsApp link previews** show the site's generic title, not the live score.
5. The Android app still hasn't been run on a real phone.

## 6. Decisions I made (please confirm)
1. **Who can open a share link:** anyone for public matches, as you said. For private matches, only people who can already see the match; everyone else sees "Match not found".
2. **The WhatsApp message** includes the current score, for example "🏏 Gollapalle Warriors 86/3 (9.2 ov) vs Gollapalle Strikers · Live now · Follow ball by ball: <link>".
3. **Matches waiting for the other team to accept** can't be shared yet.

## 7. How to try it
Your running dev servers already have Phase 5. Open the Kothapalli Sunday Derby in two windows: in one, log in as Ravi Kumar (+91 90000 00100) and tap **Score this match**; the other can be a private/incognito window, not logged in. Score a ball and the second window updates at once. Use **Share on WhatsApp** or **Copy link** on the match page.
