# Phase 1 Implementation Report: Foundation, Authentication and Village Management

**Status:** Complete and tested. Awaiting approval before starting Phase 2.
**Date:** 23 Dec 2026

## 1. Summary

All ten Phase 1 acceptance criteria (PRD §22) are implemented in the backend and covered by automated tests against a real PostgreSQL database. The web app and Android app implement the Phase 1 user flows against the same API. No mock data is used in the product. Tests replace only the external SMS gateway, so they can read the OTP.

| Acceptance criterion | Where it is proven |
|---|---|
| 1. New user can register and log in | `auth.int-spec.ts` · Playwright sign-up flow · Flutter live-API test |
| 2. Any authenticated user can register a genuine new village | `villages.int-spec.ts` · Playwright |
| 3. Creator becomes the initial Village Admin (OWNER) | `villages.int-spec.ts` · Playwright |
| 4. Duplicate village cannot be created for the same location | `villages.int-spec.ts` (including a 5-way concurrent race) · Playwright · Flutter live-API test |
| 5. Same name in a different state or district is allowed | `villages.int-spec.ts` |
| 6. Similar spellings warn and do not reject | `villages.int-spec.ts` · Playwright · Flutter widget test |
| 7. Existing village details shown on duplicate | `villages.int-spec.ts` · Playwright · Flutter widget test |
| 8. Users can request membership | `villages.int-spec.ts` · Playwright · Flutter live-API test |
| 9. Unauthorised users cannot edit village information | `villages.int-spec.ts` · Playwright (direct API call returns 403) |
| 10. Platform Admin can review duplicates and ownership disputes | `admin.int-spec.ts` · Playwright |

## 2. Completed features

**Authentication and accounts**
* Phone + OTP login. Numbers are normalised to E.164; Indian numbers are the default and international numbers are supported. The first verified login creates the account.
* OTPs are 6 digits from a CSPRNG and stored only as an HMAC-SHA256 with a server pepper. They expire after 5 minutes, allow 5 attempts before the code is burned, and can be used once.
* Abuse limits: 30 s resend cooldown, 5 sends per phone per hour (database-backed, so it holds across server instances), and per-IP request throttling.
* JWT access tokens (15 min). Refresh tokens rotate on every use; reuse of an old token revokes the session (theft detection). A 10 s grace window covers two browser tabs refreshing at once.
* Session list per device and remote logout. Suspending a user revokes all of their sessions immediately.
* Phone-number change verified by an OTP sent to the new number (the account recovery path).
* Profile: full name (required before village actions) and optional email.

**Roles and permissions**
* Platform roles and permissions in `roles`, `permissions`, `role_permissions` and `user_roles`, with scope columns ready for team, match and tournament scopes. `SUPER_ADMIN` is seeded.
* Village roles (OWNER / ADMIN) and membership are kept in their own tables.
* A default-deny global auth guard, a permissions guard, and a `VillagePolicy` checked inside every write path.

**Village identity and duplicate detection** (details in `docs/architecture/DUPLICATE_DETECTION.md`)
* Level 1: normalised name + state + district + mandal is unique among live villages, enforced by a partial unique index, so it holds under concurrency.
* Level 2: a phonetic key that understands transliteration (Kothapalli = Kotapalli = Kotha Palle; Lakshmipur = Laxmipur; Rampur ≈ Ramapuram), plus trigram and Levenshtein similarity.
* Level 3: GPS proximity within a configurable radius (default 5 km). It only adds weight to a name match, never flags on its own, and catches villages filed under different districts after redistricting.
* Level 4: a confirmed possible duplicate is created as `PENDING_REVIEW` and goes to the Platform Admin review queue. Every attempt is recorded in `village_registration_requests`.

**Village management**
* Search is public and tolerant of spelling variations; filters cover state, district and mandal.
* Village details are public; signed-in users also see their own membership and admin status.
* Membership: request, cancel, leave, re-request (history is kept), and admin approve / reject / suspend / reinstate.
* Admins: any admin can promote an approved member (maximum 10 admins). Only the owner can remove admins. The owner cannot leave or be removed.
* Admin-access requests are decided by village admins. Ownership disputes are visible only to Platform Admins.

**Platform Admin foundation**
* An overview with work queues.
* Duplicate review: approve, or reject as a duplicate of a chosen original.
* Disputes: grant admin, transfer ownership (optionally keeping the previous owner as admin), or reject.
* Village management: suspend or reactivate, and edit identity fields with a duplicate re-check.
* Users: search with masked phone numbers; suspend or reactivate.
* Audit log viewer.
* Settings for the duplicate-detection thresholds.

**Audit:** Every important action is written to an append-only `audit_logs` table. A database trigger rejects UPDATE and DELETE on it.

## 3. Database schema and migrations

* One migration: `services/backend/src/database/migrations/1766400000000-Phase1Foundation.ts`. It is reversible; the integration test setup runs up → down → up on every run.
* Tables: users, otp_verifications, user_sessions, roles, permissions, role_permissions, user_roles, villages, village_admins, village_members, village_registration_requests, village_duplicate_candidates, village_access_requests, audit_logs, application_settings.
* Key constraints:
  * `uq_villages_identity` (partial unique index);
  * one active OWNER per village;
  * one open membership per user and village;
  * one pending access request per type;
  * GPS must be given as a pair;
  * PIN format;
  * E.164 phone format.
* Design for all eight phases: `docs/architecture/DATABASE.md`. Later phases add tables through new migrations and do not rewrite existing ones.

## 4. APIs implemented

41 endpoints under `/api/v1`, documented in `docs/api/API_CONTRACTS.md` and `docs/api/openapi.json`, with Swagger UI at `/api/docs` in development. They cover all PRD §17.1–17.2 endpoints, plus users/me, sessions, phone change, reference lists (states, districts, mandals), access-request decisions, admin management, and health.

PRD deviation: `GET /villages/:id/duplicate-check` needs an id, so it serves admins checking an existing village. The pre-registration check, for a village with no id yet, is `GET /villages/duplicate-check`.

## 5. Screens completed

**Web** (responsive; tested at desktop size and on a Pixel 7 viewport):
* Landing, login (phone → OTP), profile completion and edit (sessions, phone change), and dashboard.
* Village search, village registration with the full duplicate experience (existing village with membership, admin-access and ownership-report actions; similar-village warning with explicit confirmation).
* Village details with admin tools: membership requests, members, admins, admin-access requests, and editing.
* Platform Admin: overview, duplicate review, disputes and access, villages, users, audit log, and settings.

**Android:** Splash, login, OTP verification, profile completion and settings, home dashboard, village search, village registration (same duplicate experience), village details (join / leave / access requests), and membership requests (approve / reject / suspend). The Platform Admin dashboard is web-only, per PRD §15.3.

**Web token security:** Next.js acts as a backend-for-frontend. Tokens are kept in `httpOnly` `SameSite=Strict` cookies and never reach page JavaScript. State-changing requests are checked for the same origin.

## 6. Test results (all run on this machine, 23 Dec 2026)

| Suite | Result |
|---|---|
| Backend unit (Jest) | **33 / 33 passed**: normalisation and phonetic keys, phone parsing, production config guards |
| Backend integration (Jest + real PostgreSQL 16) | **52 / 52 passed**: auth, OTP limits, refresh rotation and reuse, sessions, profile, rate limiting, audit immutability, registration Levels 1–4, concurrent race, membership, authorisation, admin review, disputes, suspensions, settings |
| Backend coverage (integration) | 92.3% lines · 90.6% statements · 94.6% functions · 68.4% branches |
| Web E2E (Playwright, real API + production build) | **10 / 10 passed** (Chromium desktop + Pixel 7 viewport) |
| Android (flutter analyze) | **No issues** |
| Android unit / widget (flutter test) | **19 / 19 passed** |
| Android ↔ live API contract test | **1 / 1 passed** against the running backend |
| Web typecheck + production build | Passed (19 routes) |

## 7. Known issues and limitations

1. **The Android app has not been run on a device or emulator.** This machine has no Android SDK, so no APK was built. The app passes static analysis, the widget tests, and a live contract test of its API layer against the real backend. Installing Android Studio is the next step to run it.
2. **No production SMS provider yet.** Only the development console provider exists, and the server refuses to start in production with it. Sending SMS in India also needs DLT registration for the template.
3. ~~District and mandal are free text.~~ **Resolved (23 Dec 2026):** district and mandal are now chosen from India's Local Government Directory (LGD) lists on web and Android (state → district → mandal). The API accepts only LGD codes and rejects a district outside the state or a mandal outside the district (`INVALID_LOCATION`). The village name itself is still typed; it is covered by the duplicate checks.
4. **Names in Indian scripts** (for example Telugu) are matched exactly only. "రాంపూర్" and "Rampur" are not linked; that needs transliteration.
5. **Duplicate thresholds** (0.45 similarity, 5 km) are reasoned defaults and have not been validated on real village data (PRD §4.4 asks for that). They can be changed at runtime from Admin → Settings.
6. **Image uploads are not built.** The village image is a URL field until object storage arrives in Phase 2.
7. **Per-IP throttling is held in memory per server instance.** OTP limits are database-backed. A Redis-backed throttler is planned with Phase 4/5.
8. **Lost-phone recovery needs Platform Admin support.** No admin screen to change a user's number exists yet.
9. **Notifications (PRD §14) are not in any phase of the roadmap.** I placed them provisionally in Phase 8 (see the questions below).
10. The repository is `git init`-ed but nothing is committed. The CI workflow (`.github/workflows/ci.yml`) has not run yet.
11. The requirements file is named `PROJECT_REUIREMENTS.md` (missing "Q"). The PRD refers to `PROJECT_REQUIREMENTS.md`.

## 8. Decisions I made that need your confirmation

1. **Confirmed possible duplicates** start as `PENDING_REVIEW`. The creator is the owner, but nobody can join until a Platform Admin approves the village. This avoids splitting one community across two records.
2. **Village name, state, district and mandal** can only be changed by a Platform Admin. Village admins edit the description, gram panchayat, PIN and GPS.
3. **Ownership changes only through a Platform Admin dispute resolution.** Owners cannot hand ownership to someone else themselves.
4. **Village admin rules:** any admin can promote a member, only the owner can remove admins, and there is a cap of 10 admins.
5. **Ownership disputes are hidden from the village's own admins.**
6. **`user_profiles` is merged into `users`** (a strict 1:1 table). Player data will live in `players` from Phase 2.
7. **Full names accept letters, spaces, `.`, `'` and `-` only, not digits.** A full name is required before registering or joining a village.
8. **Admin dashboard location:** it lives inside the web app at `/admin` and is not a separate app. It can be split later without API changes.

## 9. Questions before Phase 2

1. ~~**LGD dataset**~~ **Done for districts and mandals, all of India.** Still open: should the village name also be picked from the LGD village list (~640k villages)? That would need a searchable list rather than a dropdown.
2. **SMS provider:** which one (MSG91, Gupshup, Twilio, …), and is a DLT-registered sender ID available?
3. **Notifications:** keep them in Phase 8, or bring forward basic in-app notifications (membership approved, and so on) into Phase 2?
4. **Object storage** for player photos, team logos and village images (Phase 2): AWS S3, GCP, or another provider?

## 10. Setup and run

See `README.md`. In short:

```bash
npm install && docker compose up -d postgres
cp services/backend/.env.example services/backend/.env && npm run backend:migrate && npm run backend:dev
cp apps/web/.env.example apps/web/.env.local && npm run web:dev
npm run admin:grant -w services/backend -- <your phone> "Your Name"
```

## 11. Remaining work (Phase 2 onwards)

* Phase 2: players (shared village database, duplicate-player detection, user links), teams, captains, team players, object storage.
* Phases 3–8 as planned in `docs/architecture/ARCHITECTURE.md` §8.
* Carry-overs from this phase: a production SMS provider, the Redis throttler store, an admin phone-change tool, Android device testing, and LGD integration if approved.
