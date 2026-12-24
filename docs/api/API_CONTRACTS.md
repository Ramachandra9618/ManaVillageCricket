# API Contracts — Phases 1 to 4

Base URL: `/api/v1` · Machine-readable spec: [openapi.json](openapi.json) (regenerate with `npm run openapi:export -w services/backend`) · Interactive docs in development: `http://localhost:4000/api/docs` · TypeScript types: `packages/shared-types`.

## Conventions

* Authentication: `Authorization: Bearer <accessToken>`. Routes are authenticated unless marked **public**. Routes marked **optional** are public but personalised when a token is sent.
* Errors: `{ statusCode, code, message, details?, path, timestamp }`. Clients branch on `code`, never on `message`.
* Validation: unknown fields are rejected (`400 VALIDATION_FAILED`, with `details: [{ field, errors[] }]`).
* Pagination: `?page=1&limit=20` (max 50) returns `{ items, total, page, limit }`.
* Phone numbers are never returned for other users. Admin views return `phoneMasked`.

## Error codes

| Code | HTTP | Meaning |
|---|---|---|
| VALIDATION_FAILED | 400 | Invalid input |
| INVALID_PHONE | 400 | Not a valid mobile number |
| PROFILE_INCOMPLETE | 400 | Full name required before village actions |
| INVALID_LOCATION | 400 | The district is not in the chosen state, the mandal is not in the chosen district, or a code does not exist |
| UNAUTHENTICATED | 401 | Missing, invalid, or expired access token, or a revoked session |
| OTP_INVALID / OTP_EXPIRED / OTP_ATTEMPTS_EXCEEDED | 401 | OTP verification failures (`details.remainingAttempts`) |
| INVALID_REFRESH_TOKEN | 401 | Refresh token invalid, expired, or reused (the session is revoked) |
| FORBIDDEN / ACCOUNT_SUSPENDED | 403 | Not allowed / the user is suspended |
| NOT_FOUND | 404 | Resource does not exist (or is hidden) |
| VILLAGE_EXACT_DUPLICATE | 409 | Same village already registered (`details.existingVillage`, `details.actions`) |
| VILLAGE_POSSIBLE_DUPLICATE | 409 | Similar villages found (`details.candidates`). Resubmit with `confirmNotDuplicate: true` |
| VILLAGE_NOT_ACCEPTING_MEMBERS | 409 | The village is pending review or suspended |
| MEMBERSHIP_EXISTS / ACCESS_REQUEST_EXISTS | 409 | Duplicate open request |
| INVALID_STATE_TRANSITION / OWNER_CANNOT_LEAVE / LAST_ADMIN | 409 | Business rule violations |
| VILLAGE_NOT_ACTIVE | 409 | Players and teams need an ACTIVE village |
| PLAYER_EXISTS | 409 | The account already has a player profile in this village (`details.existingPlayerId`) |
| PLAYER_POSSIBLE_DUPLICATE | 409 | Similar player names in the village (`details.candidates`). Resubmit with `confirmNotDuplicate: true` |
| PLAYER_NOT_ELIGIBLE | 400 | Player is from another village, or inactive |
| TEAM_NAME_TAKEN | 409 | The village already has a team with that name (case and spacing ignored) |
| ALREADY_IN_TEAM / NOT_IN_TEAM | 409 (400 for captain) | Squad changes that do not apply |
| MATCH_NOT_READY | 400 | Toss or start refused: `details.problems[]` lists what is missing (same shape as `readiness.problems`) |
| MATCH_LOCKED | 409 | Squads and details are locked after the toss (or the match is closed) |
| INVITATION_CLOSED | 409 | The invitation was already answered, declined or has expired (`details.invitationStatus`) |
| TEAM_NOT_AVAILABLE | 409 | The team is inactive, or its village is not active |
| REFRESH_RACE | 409 | A concurrent refresh already rotated the token. Retry with the latest token |
| OTP_COOLDOWN / OTP_QUOTA_EXCEEDED / RATE_LIMITED | 429 | Abuse protection (`details.retryAfterSeconds` for cooldown) |

## Endpoints

### Auth
| Method | Path | Auth | Body → Response |
|---|---|---|---|
| GET | /auth/options | public | → `{ phoneVerification: "none" | "sms" }`: how this server signs people up |
| POST | /auth/signup | public | Only when `none`. `{ phone, fullName, pin, deviceName? }` → 201, same as verify-otp (`isNewUser: true`). 409 `PHONE_REGISTERED` if the number exists (even without a PIN); 400 `WEAK_PIN` |
| POST | /auth/reset-pin | public | `{ phone, code, pin, deviceName? }`: the 6-digit code from an admin → logged in; all other sessions signed out. 401 `INVALID_CREDENTIALS` for a wrong, used, replaced or expired code (5 wrong tries cancel it) |
| POST | /auth/send-otp | public | `{ phone }` → `{ phone (E.164), expiresInSeconds, resendAfterSeconds, devOtp? }` |
| POST | /auth/verify-otp | public | `{ phone, code, deviceName? }` → `{ accessToken, accessTokenExpiresIn, refreshToken, refreshTokenExpiresAt, isNewUser, user }` |
| POST | /auth/login-pin | public | `{ phone, pin, deviceName? }` → same as verify-otp (`isNewUser: false`). 401 `INVALID_CREDENTIALS` (the same answer for an unknown number, no PIN, or a wrong PIN); 429 `PIN_LOCKED` for 15 minutes after 5 wrong PINs (`details.lockedUntil`); OTP login still works |
| POST | /auth/pin | ✓ | `{ pin, currentPin? }` → `{ pinSet: true }`. 4 digits; not one digit repeated, not a run like 1234 (400 `WEAK_PIN`). Changing a PIN needs `currentPin` (400 `CURRENT_PIN_REQUIRED`, 401 if wrong), except within 15 minutes of an OTP login (forgotten PIN). A change signs out the user's other sessions |
| POST | /auth/refresh | public | `{ refreshToken }` → new token pair (rotated) |
| POST | /auth/logout | ✓ | → 204 (revokes the current session) |
| GET | /auth/me | ✓ | → `{ user, platformRoles, permissions, isPlatformAdmin }` |

**Login model:** every login is mobile number + PIN. Signing up and a forgotten PIN depend on `PHONE_VERIFICATION`:
* `none` (production default):
  * sign up with `/auth/signup`;
  * a forgotten PIN is reset with a one-time code that an admin issues: `POST /villages/:id/members/:userId/pin-reset` (village admins for members; the owner also for admins) or `POST /admin/users/:id/pin-reset` (platform admins, for anyone). Either returns `{ code, expiresAt, userId, displayName }`; the code works once, for 24 hours. Nobody resets their own PIN this way;
  * OTP routes and changing the number answer 403 `PHONE_VERIFICATION_OFF`.
* `sms`: sign up and reset with an OTP. `user.pinSet` tells clients to ask for a PIN after an OTP login. PINs are stored as scrypt hashes of an HMAC with the server pepper.

### Current user
| Method | Path | Body → Response |
|---|---|---|
| PATCH | /users/me | `{ fullName?, email? \| null }` → user |
| GET | /users/me/villages | → `[{ village, membershipId, membershipStatus, requestedAt, adminRole }]` |
| GET | /users/me/sessions | → `[{ id, deviceName, userAgent, createdAt, lastUsedAt, current }]` |
| DELETE | /users/me/sessions/:sessionId | → 204 |
| POST | /users/me/phone/send-otp | `{ phone }` (the new number) → as send-otp |
| POST | /users/me/phone/verify | `{ phone, code }` → user (other sessions revoked) |

### Reference (public; `Cache-Control: max-age=86400`)
| Method | Path | Response |
|---|---|---|
| GET | /reference/states | `[{ code, name, type }]` (36 states/UTs) |
| GET | /reference/states/:stateCode/districts | `[{ code, name }]` sorted by name. `code` is the LGD district code. 404 for an unknown state |
| GET | /reference/districts/:districtCode/mandals | `[{ code, name }]` sorted by name: the mandals / taluks / tehsils of the district (LGD sub-district codes). 404 for an unknown district |

District and mandal lists come from India's Local Government Directory (LGD). Clients show them as dependent dropdowns: state → district → mandal.

### Villages
| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | /villages/duplicate-check | ✓ | Query: `name, stateCode, districtCode, mandalCode, latitude?, longitude?` → `{ result: EXACT_DUPLICATE \| POSSIBLE_DUPLICATE \| NO_MATCH, existingVillage, candidates }`. Read-only |
| POST | /villages | ✓ | Body: `name, stateCode, districtCode, mandalCode, gramPanchayat?, pinCode?, latitude?, longitude?, description?, imageUrl?, confirmNotDuplicate?` → 201 `{ village, outcome: CREATED \| SUBMITTED_FOR_REVIEW, candidates }`, or 409 (see the error codes) |
| GET | /villages | optional | Query: `q` (spelling-tolerant), `stateCode`, `districtCode`, `mandalCode`, `district`, `mandal` (names), paging. Returns ACTIVE and PENDING_REVIEW villages |
| GET | /villages/:id | optional | Detail + `admins[]` + `viewer` (membership, admin role, `canManage`, pending requests) |
| PATCH | /villages/:id | village admin | Descriptive fields + GPS. Identity fields need the platform permission (403 otherwise) |
| GET | /villages/:id/duplicate-check | `platform.villages.review` | Candidates for an existing village |
| POST | /villages/:id/join | ✓ | `{ message? }` → membership (PENDING) |
| POST | /villages/:id/leave | ✓ | → 204. Cancels a pending request or leaves. The owner cannot leave |
| GET | /villages/:id/members | member/admin | `?status=` (non-admins: APPROVED only) |
| PATCH | /villages/:id/members/:membershipId | village admin | `{ action: APPROVE \| REJECT \| SUSPEND \| REINSTATE, note? }` |
| GET | /villages/:id/admins | optional | Display names and roles only |
| POST | /villages/:id/admins | village admin | `{ userId }` (must be an approved member; max 10 admins) |
| DELETE | /villages/:id/admins/:userId | owner/platform (or self) | Cannot remove the OWNER |
| POST | /villages/:id/admin-access-request | ✓ | `{ type: ADMIN_ACCESS \| OWNERSHIP_DISPUTE, reason }` |
| GET | /villages/:id/access-requests | village admin | ADMIN_ACCESS requests only (disputes are platform-only) |
| PATCH | /villages/:id/access-requests/:requestId | village admin | `{ action: APPROVE \| REJECT, note? }`. Approving grants ADMIN |

Village responses include `districtCode` and `mandalCode` (LGD codes) alongside the official `district` and `mandal` names. The codes are `null` only for villages registered before the lists existed whose names did not match an official one.

The PRD's `GET /villages/:id/duplicate-check` is implemented for existing villages (admin tooling). The pre-registration check, for a village with no id yet, is `GET /villages/duplicate-check`.

### Platform Admin (`/admin/*`; every route permission-checked)
| Method | Path | Permission |
|---|---|---|
| GET | /admin/overview | platform.villages.manage |
| GET | /admin/users `?q=&status=` | platform.users.manage |
| PATCH | /admin/users/:id/status `{ status: ACTIVE \| SUSPENDED, reason }` | platform.users.manage |
| GET | /admin/villages `?q=&status=` | platform.villages.manage |
| PATCH | /admin/villages/:id (any field, identity included; a location change sends `districtCode` and `mandalCode`, optionally `stateCode`) | platform.villages.manage |
| PATCH | /admin/villages/:id/status `{ action: SUSPEND \| REACTIVATE, reason }` | platform.villages.manage |
| GET | /admin/village-reviews | platform.villages.review |
| POST | /admin/village-reviews/:villageId/resolve `{ decision: APPROVE \| REJECT_AS_DUPLICATE, duplicateOfVillageId?, note }` | platform.villages.review |
| GET | /admin/access-requests `?type=&status=` | platform.villages.review |
| POST | /admin/access-requests/:id/resolve `{ decision: GRANT_ADMIN \| TRANSFER_OWNERSHIP \| REJECT, note, keepPreviousOwnerAsAdmin? }` | platform.villages.review |
| GET | /admin/audit-logs `?action=&entityType=&entityId=&actorUserId=` | platform.audit.read |
| GET / PATCH | /admin/settings, /admin/settings/:key `{ value }` | platform.settings.manage |

### Players (Phase 2)
A player is registered once per village in its shared player list and can play for several of that village's teams.

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | /players | ✓ | Body: `villageId, self?, displayName? (required unless self), primaryRole? (BATTER | BOWLER | ALL_ROUNDER | WICKET_KEEPER), battingStyle? (RIGHT_HAND | LEFT_HAND), bowlingStyle? (RIGHT_ARM_FAST … LEFT_ARM_WRIST_SPIN, null = does not bowl), jerseyNumber? (0-999), dateOfBirth? (YYYY-MM-DD), confirmNotDuplicate?` → 201 PlayerDetail. `self: true`: approved members register themselves (linked to their account). Others: village admins, or approved members when the village's `membersCanAddPlayers` is true |
| POST | /villages/:id/players | ✓ | Same, with the village in the path |
| GET | /players | optional | `?q=&villageId=&status=ACTIVE|INACTIVE|ALL&role=&notInTeamId=` + paging. Needs `villageId` or `q` (2+ chars) |
| GET | /villages/:id/players | optional | The village's player list, same filters. Items include current `teams[]` |
| GET | /players/:id | optional | Profile, linked user, team history (`teams[]` with `joinedAt/leftAt/isCaptain`), `viewer`. `dateOfBirth` only for village admins and the player |
| PATCH | /players/:id | ✓ | Same fields as create. Allowed: village admins, the linked player, or the member who added an unlinked player. `status` (ACTIVE | INACTIVE): admins only |
| POST | /players/:id/link | village admin | `{ userId }`: link an unlinked profile to an approved member without a profile in the village |
| DELETE | /players/:id/link | village admin | Unlink |
| GET | /users/me/players | ✓ | Your player profiles |

Duplicate-player rules: one profile per account per village (hard rule, `PLAYER_EXISTS`). Names that match after normalisation, sound alike (Srinivas = Sreenivas, word order ignored) or are similar (trigram ≥ 0.5) produce `PLAYER_POSSIBLE_DUPLICATE` with reasons `SAME_NAME | PHONETIC_MATCH | SIMILAR_NAME | SAME_DATE_OF_BIRTH`, unless both dates of birth are known and differ. Profiles are never merged automatically.

### Teams (Phase 2)
| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | /teams | ✓ approved member | `{ villageId, name, description? }` → 201 TeamDetail. The creator becomes the owner. Name unique per village |
| POST | /villages/:id/teams | ✓ | Same, with the village in the path |
| GET | /teams | optional | `?q=&villageId=&status=` + paging |
| GET | /villages/:id/teams | optional | The village's teams |
| GET | /teams/:id | optional | Team, owner, captain, `players[]` (current squad), `formerPlayers[]`, `viewer { canManage, isOwner }` |
| PATCH | /teams/:id | team manager | `{ name?, description?, status?, captainPlayerId? (must be in the squad; null clears), ownerUserId? (an approved village member) }` |
| POST | /teams/:id/players | team manager | `{ playerId, jerseyNumber?, makeCaptain? }`: player must be ACTIVE and from the team's village; team must be ACTIVE |
| PATCH | /teams/:id/players/:playerId | team manager | `{ jerseyNumber }` (team-specific number) |
| DELETE | /teams/:id/players/:playerId | team manager, or the player themselves | Closes the squad entry (history kept). Removing the captain clears the captain |
| GET | /users/me/teams | ✓ | Teams you own or play for (`isOwner`) |

Team manager = the team owner, the village's admins, or a Platform Admin with `platform.villages.manage`.

Village responses now also include `teamCount`, `playerCount` and `membersCanAddPlayers` (village admins can change it with PATCH /villages/:id).

### Matches (Phase 3)
The rules are in `docs/architecture/MATCHES.md`. Two terms used below:
* **Team manager:** the team owner, the captain's account, a village admin of the team's village, or a Platform Admin.
* **Controller:** the organiser, a village admin of side A's village, or a Platform Admin.

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | /matches | team manager | `{ teamAId, teamBId, scheduledAt, venue, overs (1-50), title?, description?, ballsPerOver? (6), playersPerSide? (11, 2-15), maxGuestsPerTeam? (2, 0-4), rules?, visibility? (PUBLIC \| PRIVATE) }`. Same village: the creator manages either team, and the match is SCHEDULED at once. Different villages: the creator manages team A, the match is a DRAFT and side B is invited; at least 2 h notice is needed |
| GET | /matches | optional | `?when=UPCOMING\|LIVE\|RESULTS\|ALL&villageId=&teamId=&mine=true` + paging. Public lists leave out drafts and private matches. `mine` (needs login) includes them and sets `awaitingMyResponse` |
| GET | /matches/:id | optional | MatchDetail (see below). Drafts are visible only to the people involved; private matches also to members of either village. Anyone else gets 404 |
| PATCH | /matches/:id | controller | Details and terms, before the toss. For an accepted inter-village match, changing `scheduledAt`, `venue`, `overs`, `ballsPerOver`, `playersPerSide`, `maxGuestsPerTeam` or `rules` sets side B back to PENDING and the match to DRAFT |
| POST | /matches/:id/respond | side B manager | `{ action: ACCEPT \| DECLINE, note? }`. DECLINE after accepting, before the toss, withdraws side B and clears its squad |
| POST | /matches/:id/opponent | controller | `{ teamId }`: invite another team while the match is not accepted. A team from the same village is scheduled at once |
| POST | /matches/:id/playing-xi | side manager | `{ side, playing[] (batting order, up to playersPerSide), substitutes[]? (up to 5), captainPlayerId?, wicketKeeperPlayerId? }` replaces that side's squad. Players not in the team's squad are guests, up to `maxGuestsPerTeam`. Locked after the toss |
| GET | /matches/:id/eligible-players | side manager | `?side=&q=` → `{ squad[], guests[] (only with q), maxGuests }`; each entry has `inOtherSquad` |
| POST | /matches/:id/scorers | side manager | `{ side, userId }`: one scorer per side. Any user with an active account (400 otherwise). The same person may score both sides |
| GET | /matches/:id/scorer-candidates | side manager | `?side=&q=` → `[{ userId, displayName, reason, label }]`, most relevant first: CAPTAIN, TEAM_OWNER, MATCH_PLAYER, GUEST_PLAYER, TEAM_PLAYER, VILLAGE_ADMIN, MEMBER. A mobile number in `q` returns just that user (BY_PHONE if not otherwise related); names are never searched across all users |
| POST | /matches/:id/officials | controller | `{ officials: [{ role: UMPIRE \| THIRD_UMPIRE \| REFEREE, userId?, displayName? }] }`. At most 2 umpires, 1 third umpire and 1 referee. Officials get no permissions |
| POST | /matches/:id/toss | controller | `{ wonBy: A \| B, decision: BAT \| BOWL }` → TOSS_COMPLETED, and the squads lock. Can be corrected until the start |
| POST | /matches/:id/start | controller | Needs the toss and both scorers → LIVE. Ball-by-ball scoring arrives in Phase 4 |
| POST | /matches/:id/status | controller | `{ action: CANCEL \| ABANDON \| INTERRUPT \| RESUME, reason }`; a reason is required except for RESUME. CANCEL works before the start, ABANDON after the toss, INTERRUPT and RESUME while live |

What `GET /matches/:id` returns:
* teams, each with its invitation, squad (playing XI in batting order, substitutes, guests) and scorer;
* the toss, and the officials;
* `readiness { canToss, canStart, problems[] }`;
* `viewer { isOrganizer, canControl, canManageSides[], canRespond, scorerForSides[] }`.

Who counts as side manager:
* Same-village match: the controller manages both sides, and each team's own managers manage their own side.
* Inter-village match: side A is managed by the controller and team A's managers. Side B is managed by team B's managers, once they have accepted.

Status flow in Phase 3: DRAFT → SCHEDULED → TOSS_COMPLETED → LIVE, with LIVE ↔ INTERRUPTED, plus CANCELLED and ABANDONED. INNINGS_BREAK and COMPLETED arrive with scoring in Phase 4.

Invitation deadline: 48 h before the start, but never less than 24 h after the invitation is sent, and always at least 1 h before the start. Expired invitations are marked the next time the match is read, and the organiser is notified.

### Live scoring (Phase 4)
Each ball is an append-only event, and the score is always recalculated from the active events (`services/backend/src/scoring/engine.ts`). The scoring rules are in `docs/architecture/SCORING.md`.

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | /matches/:id/score | optional (same visibility as the match) | ScoreState: `innings[]` totals, `live` (current innings: score, overs, run rate, target, required run rate, runs needed, balls left, free hit, `needs { openers, newBatter, newBowler }`, striker, non-striker, bowler, `bowlerContinuing`, last 18 balls, `lastSeq`), `result`, `viewer { canScore, canCorrect, canControl }`. The scorer who can score now also gets `scoring { rules, batting[status], bowlers[canBowl, reason], fielders[] }` |
| GET | /matches/:id/scorecard | optional | Per innings: batting (dismissal text, R, B, 4s, 6s, SR), did not bat, extras, bowling (O, M, R, W, Econ, Wd, Nb), fall of wickets, every ball (`corrected` flag), and the correction history (who, why, when) |
| POST | /matches/:id/innings/:inningsId/balls | scorer of the batting side | DeliveryInput (fields below) → ScoreState |
| POST | /matches/:id/innings/:inningsId/retirements | scorer of the batting side | `{ clientEventId, expectedSeq?, playerId, kind: RETIRED_HURT \| RETIRED_OUT }`. A retired-hurt batter may bat again; retired out counts as a wicket |
| POST | /matches/:id/undo | batting scorer or controller | `{ expectedSeq, reason? }`: undoes the latest event. The event is kept with status UNDONE. Undoing can reopen a finished innings or result |
| POST | /matches/:id/balls/:eventId/corrections | batting scorer or controller | `{ reason, runsBat?, extraType?, extraRuns?, wicketKind?, fielderId? }`, for a ball of the innings in progress. The batters, bowler, legality (legal ↔ wide/no-ball) and the dismissed batter cannot change; use undo for those. The original is kept as SUPERSEDED |
| POST | /matches/:id/innings-transition | controller | `{ reason }`: closes the innings in progress early. First innings: sets the target. Second innings: no result |

DeliveryInput fields:
* `clientEventId` (uuid): a new one for each ball. Resending the same id never records the ball twice.
* `expectedSeq?`: send the `lastSeq` you last saw; if the score has moved on since, the server returns 409 STALE_SCORE.
* `strikerId`, `nonStrikerId` (null only for a lone last batter, when last man stands is on), `bowlerId`.
* `runsBat` (0-7), `extraType` (NONE \| WIDE \| NO_BALL \| BYE \| LEG_BYE), `extraRuns` (0-7).
* `wicket?`: `{ kind, dismissedPlayerId, fielderId? }`.

Penalty runs for wides and no-balls come from the match rules; the client never sends them.

**Who can score (PRD §8.4):** only the user assigned as scorer for the side batting in that innings, and only while the match is LIVE (or at the innings break, for the first ball of the second innings) and the innings is not over. Anyone else gets 403 SCORING_NOT_ALLOWED. While play is interrupted, scoring is refused (409).

**What the server checks on each ball:**
* The batters at the crease stay until they are out or retire; a new batter can only fill an empty place.
* The bowler is from the fielding XI and stays the same within an over.
* Nobody bowls two overs in a row, and the bowler-overs limit applies.
* No runs off the bat on a wide.
* Byes and leg-byes need extra runs.
* Wicket types must suit the ball: off a wide only stumped, run out, hit wicket or obstructing; off a no-ball or free hit only run out (and obstructing / hit the ball twice).
* Only the striker can be bowled, caught, lbw, stumped or hit wicket; a run-out can be at either end.
* A catch needs a catcher.

**What happens automatically:**
* The innings ends when the side is all out, the overs are done, or the target is reached.
* After the first innings: INNINGS_BREAK, and the second innings is created with target = runs + 1. The first ball of the second innings returns the match to LIVE.
* After the second innings: COMPLETED, with the result (won by N runs, won by N wickets, or tied) saved in `match_results`.
* Everyone involved is notified (MATCH_INNINGS_BREAK, MATCH_RESULT).

New error codes: SCORING_NOT_ALLOWED (403), STALE_SCORE (409, `details.lastSeq`), INNINGS_COMPLETE (409), INVALID_DELIVERY (400).

### Live viewer (Phase 5)
| Method | Path | Notes |
|---|---|---|
| POST | /matches/:id/live-ticket | Optional auth. Anyone who can view the match → `{ matchId, ticket, expiresAt }` (5 minutes; only needed to join). Otherwise 404 |
| GET | /matches/share/:slug | Optional auth. Resolves a share link → `{ matchId }`. Private matches resolve only for people who can view them; unknown or invisible → 404 |

**Socket.IO** (v4) on the API origin, namespace `/live`, path `/socket.io`, WebSocket transport preferred:
| Direction | Event | Payload | Ack |
|---|---|---|---|
| client → server | `match:join` | `{ ticket }` | `{ ok: true, matchId }` or `{ ok: false, error: "INVALID_TICKET" | "TOO_MANY_MATCHES" }` (max 5 matches per connection) |
| client → server | `match:leave` | `{ matchId }` | `{ ok: true }` |
| server → client | `match:update` | `{ matchId, reason, at }` | — |

* `match:update` is sent after **every successful write** to `/matches/:id/…` (balls, undo, corrections, retirements, closing an innings, toss, start, status changes, squads, scorers, edits, invitation answers). `reason` is the action name, e.g. `ball`, `undo`, `status`. Refused requests send nothing.
* The update has **no score in it**. Clients refetch `GET /matches/:id/score` (and whatever else they show) with their own permissions, so a private match never leaks through the socket.
* **Reconnecting:** Socket.IO forgets rooms when a connection drops. On every (re)connect, the client fetches a new ticket, joins again, then refetches. The score is recalculated from the ball events, so the refetch is always complete and never shows a ball twice.
* Clients keep polling as a fallback: every 10 s while disconnected, every 30 s while connected.
* The socket accepts no writes: spectators cannot change anything through it.

Share links: `<web>/m/<shareSlug>`. `shareSlug` is in the match detail.

### History and statistics (Phase 6)
All public. **Only COMPLETED, PUBLIC matches count.** Averages and rates are `null` when undefined (no dismissals, no balls). Types: `PlayerStats`, `TeamStats`, `VillageStats`, `Leaderboard` in `packages/shared-types`.

| Method | Path | Notes |
|---|---|---|
| GET | /players/:id/stats | Filters: `season` (year), `teamId`, `from`, `to` (YYYY-MM-DD). → `{ player, matches, batting{innings, notOuts, runs, balls, average, strikeRate, fours, sixes, fifties, hundreds}, bowling{innings, balls, overs, runs, wickets, maidens, average, economy, strikeRate}, fielding{catches, runOuts, stumpings}, best{batting, bowling}, history[] }`. `history`: latest 20 matches, with the team as it was named then. 404 unknown player |
| GET | /teams/:id/stats | → `{ team, played, won, lost, tied, noResult, winPercent, form[≤5, latest first], highestTotal, lowestTotal, topBatters[3], topBowlers[3] }` |
| GET | /villages/:id/stats | → `{ village, teams, players, matches, villageMatches, interVillage{played, won, lost, tiedOrNoResult}, topBatters[5], topBowlers[5] }`. Wins and losses count only matches against other villages |
| GET | /leaderboards | `category` = runs, wickets, average, strikeRate, economy, sixes, fours, allRounder (400 otherwise). Filters: `villageId` (the player's village), `teamId` (matches played for that team), `season`, `from`, `to`, `limit` ≤ 50. → `{ category, qualification, items[{ rank, playerId, displayName, villageId, villageName, value, matches, batting{…}, bowling{…} }] }`. Ties share a rank |

**Qualification for rate-based rankings** (`qualification` in the response):
* batting average: at least 3 innings and 1 dismissal;
* strike rate: at least 30 balls faced;
* economy: at least 30 balls (5 overs) bowled; ranked lowest first;
* all-rounders: at least 30 runs and 2 wickets, ranked by points = runs + 20 per wicket.

**Match search:** `GET /matches` also takes `q` (text in the title, team or village names, or venue; `%` and `_` are literal), `playerId` (in a playing XI), `from`, `to` and `matchType` (SAME_VILLAGE, INTER_VILLAGE). These combine with `when`, `villageId` and `teamId`. A tournament filter comes in Phase 7.

### Notifications (Phase 3)
| Method | Path | Notes |
|---|---|---|
| GET | /notifications | `?unread=true` + paging → `{ items[{ id, type, title, body, link, entityType, entityId, read, createdAt }], total, page, limit, unread }` |
| GET | /notifications/unread-count | → `{ unread }` |
| POST | /notifications/read | `{ ids? }` (omit to mark all as read) → `{ unread }`. Another user's ids → 404 |

Notification types: MATCH_SCHEDULED, MATCH_INVITATION, MATCH_ACCEPTED, MATCH_DECLINED, MATCH_INVITATION_EXPIRED, MATCH_UPDATED, MATCH_SQUAD_SET, MATCH_SCORER_ASSIGNED, MATCH_OFFICIAL_ASSIGNED, MATCH_TOSS, MATCH_STARTED, MATCH_CANCELLED, MATCH_ABANDONED, MATCH_INTERRUPTED and MATCH_LIVE (resumed).

Who receives them: team owners and captains (plus village admins, for invitations), the organiser, and the scorers. The person who caused the event is never notified.

### Stats
`GET /stats` (public, cached 60 s) → `{ villages, teams, players }`: active totals for the home page.

### Health
`GET /health` (public) → `{ status: 'ok', time }` (checks the database).
