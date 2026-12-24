# Mana Village Cricket

A cricket platform for villages: one verified identity per village, a shared player list per village, teams with squads and captains, match setup within and between villages, live ball-by-ball scoring, and a live viewer that updates instantly with shareable links. Statistics and tournaments come in later phases.

| Part | Stack | Location |
|---|---|---|
| API | NestJS 11, TypeORM, PostgreSQL 16 | `services/backend` |
| Web + Platform Admin dashboard | Next.js 15 (App Router), React 19 | `apps/web` |
| Android app | Flutter (Material 3) | `apps/android` |
| Shared API types | TypeScript | `packages/shared-types` |

Product requirements: `PROJECT_REUIREMENTS.md`. Architecture: [docs/architecture](docs/architecture/ARCHITECTURE.md). API: [docs/api/API_CONTRACTS.md](docs/api/API_CONTRACTS.md). Phase reports: [docs/phase-reports](docs/phase-reports).

## Prerequisites

* Node.js 20+ (tested on 24), npm 10+
* Docker (for PostgreSQL)
* Flutter 3.41+ and the Android SDK (for building and running the Android app)

## Quick start (development)

**Database: a local PostgreSQL 16 install (recommended on Windows).** Install it with `winget install PostgreSQL.PostgreSQL.16`. It runs as the `postgresql-x64-16` service on port 5432. Then create the app user and databases once:

```bash
psql -h localhost -U postgres -c "CREATE ROLE mvc LOGIN CREATEDB PASSWORD 'mvc_dev_password'" \
  -c "CREATE DATABASE mana_village_cricket OWNER mvc" -c "CREATE DATABASE mana_village_cricket_test OWNER mvc"
```

Alternative: `docker compose up -d postgres` (port 5433). If you use it, change the URLs in `services/backend/.env` to port 5433.

```bash
npm install                        # installs backend, web and shared packages

cp services/backend/.env.example services/backend/.env
npm run backend:migrate            # applies database migrations
npm run backend:dev                # API on http://localhost:4000/api/v1 (Swagger: /api/docs)

cp apps/web/.env.example apps/web/.env.local
npm run web:dev                    # Web on http://localhost:3000
```

Or start the API and the web app together in one terminal (Ctrl+C stops both): `npm run dev`.

Live score updates use Socket.IO on the API (namespace `/live`). The browser connects to `NEXT_PUBLIC_LIVE_URL` (default `http://localhost:4000`), and the web origin must be listed in the API's `CORS_ORIGINS`. See [docs/architecture/LIVE.md](docs/architecture/LIVE.md).

In development, OTPs are printed to the API log and, with `OTP_DEV_ECHO=true`, shown on the login screen. Production refuses to start with either setting.

### Sample data (development only)

```bash
npm run seed:dev -w services/backend
```

Adds 24 sample users (+91 90000 00100 to +91 90000 00123) and 9 villages in Telangana and Andhra Pradesh, with members, admins, pending membership requests, an admin-access request, an ownership dispute and one possible duplicate awaiting platform review. It also sends 3 membership requests to each village you registered yourself. Phase 2 adds 54 village players (members registered as players, plus profiles without accounts) and 7 teams with squads and captains. Phase 3 adds three matches: a live village match, a scheduled inter-village match, and an invitation waiting for Ravi Kumar (+91 90000 00100) to accept. Log in as a sample user with the dev OTP shown on the login screen.

To fill match history and statistics with complete sample matches, played ball by ball through the scoring service: `npm run seed:history -w services/backend -- <village> [<other village>]`. Run seed:squad first, so each village has two teams.

To give an existing village 20 players and two teams (for example one you registered yourself): `npm run seed:squad -w services/backend -- <village name> [<village name> ...]`. Each part runs once, so running it again only adds what is missing; it refuses to run in production.

### Create a Platform Super Admin

There is intentionally no API for granting platform roles:

```bash
npm run admin:grant -w services/backend -- +919876543210 "Your Name"
```

### Android app

```bash
cd apps/android
flutter pub get
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:4000/api/v1 --dart-define=WEB_BASE_URL=http://10.0.2.2:3000   # emulator → host machine
```

For a physical device, use your machine's LAN IP or an HTTPS URL. Cleartext HTTP is allowed only for `10.0.2.2` and `localhost`.

## Tests

| Suite | Command | Needs |
|---|---|---|
| Backend unit | `npm run test -w services/backend` | — |
| Backend integration (real PostgreSQL) | `npm run test:int -w services/backend` | `docker compose up -d postgres` |
| Web end-to-end (Playwright, real API + production web build) | `npm run test:e2e -w apps/web` | Postgres; first run `npx playwright install chromium` |
| Android unit/widget | `cd apps/android && flutter test` | — |
| Android ↔ live API contract | `flutter test --dart-define=LIVE_API=http://localhost:4200/api/v1 test/live_backend_test.dart` | A test API on the **test** database, so the dev data stays clean: `npm run test:db:reset -w services/backend`, then in `services/backend` run `npx tsc -p tsconfig.build.json --outDir dist-e2e` and start it with `NODE_ENV=test PORT=4200 OTP_DEV_ECHO=true RATE_LIMIT_ENABLED=false OTP_RESEND_COOLDOWN_SECONDS=0 node dist-e2e/main.js`. Reset again before each run |

Integration tests reset only the `mana_village_cricket_test` database. The runner refuses any database whose name does not end in `_test`.

## Repository layout

```
apps/android            Flutter app
apps/web                Next.js app (+ e2e/ Playwright tests)
services/backend        NestJS API (src/, test/integration, src/database/migrations)
packages/shared-types   API contract types
docs/                   architecture, API contracts, phase reports
infrastructure/         Postgres init scripts (deployment manifests in Phase 8)
.github/workflows/ci.yml
```
