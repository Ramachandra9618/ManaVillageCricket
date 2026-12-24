# Mana Village Cricket — System Architecture

Status: Phase 1 baseline · Source of truth for business rules: `PROJECT_REUIREMENTS.md` (the PRD).

## 1. Repository inspection (start of Phase 1)

The repository contained only the PRD. No existing code, git history, or infrastructure. Everything below is greenfield.

## 2. High-level architecture

```
 ┌──────────────────┐   ┌───────────────────────────────┐
 │ Android (Flutter)│   │ Web (Next.js, App Router)     │
 │ Bearer tokens    │   │ Browser ⇄ Next.js BFF (/bff/*) │
 │ secure storage   │   │ httpOnly cookies hold tokens   │
 └────────┬─────────┘   └──────────────┬────────────────┘
          │ HTTPS /api/v1 (REST)        │ HTTPS /api/v1 (REST, server-side)
          │ Socket.IO (Phase 4+)        │ Socket.IO (Phase 5, direct from browser)
          ▼                             ▼
 ┌──────────────────────────────────────────────────────┐
 │ NestJS backend (services/backend)                    │
 │  auth · users · rbac · villages · admin · audit      │
 │  players/teams (P2) · matches (P3) · scoring (P4)    │
 │  realtime gateway (P5) · stats (P6) · tournaments(P7)│
 └───────────┬───────────────────────────┬──────────────┘
             ▼                           ▼
     PostgreSQL 16                 Redis 7 (Phase 4+)
     (pg_trgm, fuzzystrmatch)      Socket.IO adapter, live-state cache,
                                   distributed rate limits
```

Key decisions:

| Decision | Choice | Reason |
|---|---|---|
| Monorepo tooling | npm workspaces (`apps/web`, `services/backend`, `packages/*`); Flutter app is a sibling, not an npm workspace | npm is installed; no extra tooling needed |
| ORM / migrations | TypeORM 0.3 with **hand-written SQL migrations** (`synchronize: false`) | Partial unique indexes, trigram indexes, check constraints, and append-only triggers need raw SQL; migrations are reviewable |
| Business logic | Only in the backend. Clients render state and call APIs | PRD §25.7–8 |
| Authorisation | Server-side guards + a `VillageAccessPolicy` service checked inside each use case | PRD §20; never trust UI hiding |
| Web token handling | Next.js acts as a Backend-for-Frontend: tokens live in `httpOnly`, `SameSite=Strict` cookies, never in JS | Protects tokens from XSS |
| Android token handling | Access token in memory, refresh token in `flutter_secure_storage` (Android Keystore) | Standard mobile practice |
| Admin dashboard | Part of `apps/web` under `/admin`, gated by the backend `SUPER_ADMIN` role | One web codebase for Phase 1; can be split into `apps/admin-dashboard` later without API changes |
| API docs | OpenAPI generated from NestJS decorators, served at `/api/docs`, exported to `docs/api/openapi.json` | PRD §17 |
| Redis | Not used in Phase 1. OTP rate limits are enforced in PostgreSQL (durable, multi-instance safe). Redis arrives with real-time scoring (Phase 4/5) | Avoids an unused dependency |

## 3. Monorepo structure

```
mana-village-cricket/
├── apps/
│   ├── android/            Flutter app (Android target)
│   └── web/                Next.js app (public site + /admin dashboard) + Playwright tests
├── services/
│   └── backend/            NestJS API, TypeORM migrations, Jest unit + integration tests
│       └── src/database/migrations/
├── packages/
│   └── shared-types/       TypeScript API contract types shared by web (and future TS clients)
├── docs/
│   ├── architecture/       this file, database design
│   ├── api/                API contracts + exported OpenAPI
│   └── phase-reports/      per-phase implementation reports
├── infrastructure/         (Phase 8) deployment manifests
├── docker-compose.yml      PostgreSQL (+ Redis from Phase 4)
└── PROJECT_REUIREMENTS.md
```

Deviation from PRD §24: migrations live in `services/backend/src/database/migrations` (next to the code that runs them) instead of a top-level `database/` folder; seeds of reference data (roles, permissions, settings) are migrations; the platform admin bootstrap is a CLI script.

## 4. Roles and permission model

Two kinds of roles exist:

1. **Platform roles**, held in `user_roles` (scope `PLATFORM`) and mapped to permission codes through `role_permissions`. Phase 1 seeds `SUPER_ADMIN`.
2. **Contextual roles**, derived from domain relationships, which keeps authorisation checks next to the data they protect:

| Role (PRD §2) | Source of truth | Phase |
|---|---|---|
| Platform Super Admin | `user_roles` (role `SUPER_ADMIN`, scope PLATFORM) | 1 |
| Village Admin (owner / admin) | `village_admins` (active row; `role` OWNER or ADMIN) | 1 |
| Village Member | `village_members` with status `APPROVED` | 1 |
| Player | `players` + `player_user_links` | 2 |
| Team Owner / Captain | `teams.owner_user_id`, `team_captains` | 2 |
| Match Organizer | `matches.organizer_user_id` | 3 |
| Authorized Scorer | `match_scorers` (one per match team) | 3–4 |
| Umpire | `match_officials` | 3 |
| Tournament Organizer | `tournaments.organizer_user_id` (+ `user_roles` scope TOURNAMENT for co-organizers) | 7 |
| Spectator | Anyone, including anonymous users (read-only public endpoints) | 1+ |

`user_roles` also carries `scope_type`/`scope_id` so future scoped grants (for example, tournament co-organiser) need no schema change.

Village rules implemented in Phase 1:

* The creator of a village becomes its **OWNER** (a Village Admin) and an approved member, in the same transaction.
* Exactly one active OWNER per village (partial unique index). Only a Platform Admin can transfer ownership (resolving disputes).
* Admins can approve, reject, suspend, or reinstate members, promote approved members to ADMIN, and remove ADMINs. They cannot remove the OWNER.
* **Identity fields** (name, state, district, mandal) can only be changed by a Platform Admin, and the change is re-checked for duplicates. Village admins edit descriptive fields (gram panchayat, PIN, GPS, description, image). This stops one admin from turning a village into a different village.
* The OWNER cannot leave while they are the owner. The last admin cannot leave.

## 5. Database design (all eight phases)

See [DATABASE.md](DATABASE.md) for the full entity list and relationships. Phase 1 creates only the Phase 1 tables; later phases add tables through new migrations, never by rewriting existing ones.

## 6. Village identity and duplicate detection

Implemented in `services/backend/src/villages/identity/` and described in [DUPLICATE_DETECTION.md](DUPLICATE_DETECTION.md).

Summary:

* **Level 1 (blocking):** `name_key + state_code + district_key + mandal_key` must be unique among live villages (`PENDING_REVIEW`, `ACTIVE`, `SUSPENDED`). This is enforced by a partial unique index, so concurrent registrations cannot race past it. The result is `409 VILLAGE_EXACT_DUPLICATE`, with the existing village's public details and its next actions (request membership, request admin access, report an ownership issue).
* **Level 2 (warning):** an Indic-transliteration-aware phonetic key (for example, `th→t`, `aa→a`, `puram/pura/pur→pur`, `palli/palle/pally→pali`), plus trigram similarity and Levenshtein distance in PostgreSQL. This compares only villages in the same mandal or within the GPS radius.
* **Level 3 (supporting evidence):** a haversine distance with a configurable radius (`duplicate.gpsRadiusKm`, default 5 km). It only raises a warning when the names are also similar, never on its own.
* **Level 4 (review):** if the user confirms despite warnings, the village is created as `PENDING_REVIEW`. The creator is its owner, but it cannot accept members until a Platform Admin approves it or rejects it as a duplicate. Every attempt is stored in `village_registration_requests`, and every candidate is stored in `village_duplicate_candidates`.

## 7. Authentication and security

| Concern | Implementation |
|---|---|
| Login | Phone + OTP. Numbers are normalised to E.164 with `libphonenumber-js` (default region IN; international numbers accepted) |
| OTP generation | `crypto.randomInt`, 6 digits |
| OTP storage | Stored only as `HMAC-SHA256(OTP_PEPPER, otpId:phone:code)`, never plain text. Compared in constant time |
| OTP expiry / attempts | TTL 5 min; at most 5 attempts per code, then the code is burned |
| Resend restrictions | 30 s cooldown per phone, at most 5 sends per phone per hour, and a per-IP throttle. Enforced in the database |
| SMS | `SmsProvider` interface. `console` provider in development (prints the OTP to the server log); the app refuses to boot with `console` when `NODE_ENV=production` |
| Access token | JWT HS256, 15 min, claims `sub` and `sid` (session id) |
| Refresh token | Opaque `sessionId.secret` (256-bit), stored as a SHA-256 hash, 30-day expiry, **rotated on every refresh**. If a previous token is reused, the whole session is revoked |
| Session management | `user_sessions` per device. Logout revokes the session. Users can list and revoke their sessions. Suspending a user revokes all of their sessions |
| Per-request checks | The JWT guard reloads the user and session, so suspended users and revoked sessions are rejected immediately |
| Account recovery | Login by OTP is the recovery path for the same number. Changing the phone number requires an OTP sent to the new number while logged in. Lost-number cases go to Platform Admin support |
| Input validation | Global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`) |
| Rate limiting | `@nestjs/throttler` globally, plus stricter limits on auth routes |
| Transport hardening | `helmet`, a CORS allow-list from the environment, a body size limit |
| Privacy | Phone numbers are never returned to other users. Admin views mask them. Village admin display names are shown only as names |
| Audit | Append-only `audit_logs` (a database trigger rejects UPDATE and DELETE). Records auth events, village registration, admin changes, membership decisions, and dispute resolutions |
| Secrets | Environment variables only. `.env.example` documents them. The production boot fails if a secret is a default or too short |

## 8. Phased implementation plan

| Phase | Scope | Key new tables |
|---|---|---|
| **1** (this phase) | Monorepo, backend foundation, auth, profiles, RBAC foundation, village registration, identity and duplicate detection, membership, village admin, platform admin foundation; Android and web screens; tests; API docs | users, otp_verifications, user_sessions, roles, permissions, role_permissions, user_roles, villages, village_admins, village_members, village_registration_requests, village_duplicate_candidates, village_access_requests, audit_logs, application_settings |
| 2 | Players (shared village database, duplicate-player detection), teams, captains, team players; object storage for images | players, player_user_links, player_memberships, teams, team_players, team_memberships, team_captains |
| 3 | Match creation (same and inter-village), squads and playing XI, toss, rules config, scorer and umpire assignment, status state machine | matches, match_teams, match_squads, match_scorers, match_officials, match_tosses, match_results |
| 4 | Scoring engine: ball events with idempotency keys, row-level locking per innings, scorer permission switching, corrections with history | innings, ball_events, ball_event_corrections, scorecard_snapshots |
| 5 | Socket.IO gateway with Redis adapter, live viewer, reconnection with event sequence numbers, share links | (none; Redis) |
| 6 | History, search, scorecards, statistics derived from ball events, leaderboards | player_statistics (materialised), team/village stats views |
| 7 | Tournaments, fixtures, points table, NRR | tournaments, tournament_teams, tournament_groups, tournament_fixtures, tournament_points |
| 8 | Notifications (FCM), hardening, performance, backups, CI/CD, AAB release | notifications, notification_preferences, device_tokens |
