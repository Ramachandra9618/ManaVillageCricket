# Live Match Viewer (Phase 5)

How spectators see a match change the moment it changes, and how they catch up after losing signal.

## Design in one paragraph
After every successful write to a match (`POST/PATCH /matches/:id/...`), the API sends a tiny Socket.IO message, `match:update { matchId, reason, at }`, to everyone watching that match. The message has no score in it. Each viewer then refetches the score over the normal REST API with its own permissions. That keeps one source of truth: the score is always recalculated from the ball events. It also means a private match can't leak through the socket, and a viewer who missed messages is fixed by a single refetch.

```
 scorer ──POST ball──▶ API ──commit──▶ LiveUpdateInterceptor ──▶ LiveService ──▶ LiveGateway ──match:update──▶ spectators
                                                                                                                  │
 spectators ◀──────────────────────────── GET /matches/:id/score (own permissions) ◀──────────────────────────────┘
```

## Pieces (`services/backend/src/live/`)
| File | Role |
|---|---|
| `live.service.ts` | Signs and checks join tickets; publishes `matchChanged(matchId, reason)` |
| `live-update.interceptor.ts` | On `MatchesController` and `ScoringController`: after a successful non-GET handler with `:id`, publishes an update. Failed requests publish nothing. The handler has returned, so its transaction is committed |
| `live.gateway.ts` | Socket.IO namespace `/live`: `match:join` (with a ticket), `match:leave`; rooms `match:<id>`; at most 5 matches per connection. `LiveIoAdapter` limits CORS to `CORS_ORIGINS` and messages to 10 KB |
| `live.controller.ts` | `POST /matches/:id/live-ticket`, `GET /matches/share/:slug` |

## Who may watch
Joining needs a **ticket**: `matchId.expiry.HMAC`, valid 5 minutes. It is issued only after the same visibility check as the match page (`MatchAccess.assertCanView`): public matches for anyone, private ones for people involved and members of either village. The HMAC key is derived from `JWT_ACCESS_SECRET` for this purpose only, so a ticket can never pass as an access token. The socket accepts no writes; scoring stays REST-only with all Phase 4 checks.

## Reconnection
Socket.IO reconnects by itself with backoff: web 1–10 s, Android 1–30 s. A new connection is in no room, so on every connect the client gets a new ticket, joins again, and refetches. Because the score is recalculated from the stored ball events, the refetch is complete and can't show a ball twice. Clients also poll as a fallback: every 10 s while disconnected, 30 s while connected. Android also refetches when the app comes back to the foreground.

## Clients
* **Web** (`apps/web/src/lib/live.ts`, `useLiveMatch`):
  * one socket per browser tab;
  * `useScore` merges bursts of updates, so at most one fetch is in flight and one is queued;
  * the scoring screen drops a refetch that overlaps its own request, so a stale read can't overwrite the ball just sent.
  * URL from `NEXT_PUBLIC_LIVE_URL` (it is built into the client bundle, so set it before `next build`).
* **Android** (`lib/api/live_service.dart`, `lib/state/live_refresher.dart`): the same flow. The socket opens lazily and closes 20 s after the last match screen closes.

## Share links
`<web>/m/<shareSlug>`. The slug is 10 random URL-safe characters, created with the match in Phase 3. The web page resolves it on the server, using the visitor's session if there is one, and redirects to `/matches/<id>`. Private matches resolve only for people who can see them. Everyone else gets "Match not found", with a log-in link. Sharing on the web opens WhatsApp (`wa.me`) with a message holding the teams, the scores, where the match stands and the link. Android uses the system share sheet.

## Scaling (Phase 8)
There is one API process today. With several instances, add `@socket.io/redis-adapter` so that `match:update` reaches viewers connected to any instance. Nothing else changes, because tickets are stateless. Since updates carry no data, a broadcast to thousands of viewers costs one small message each, plus their refetches. Those refetches are the thing to cache if a match ever goes viral.
