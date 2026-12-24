# Database Design (PostgreSQL 16)

Conventions: status columns are `varchar` + `CHECK` constraints (easier to evolve than Postgres enums); UUID primary keys (`gen_random_uuid()`), `timestamptz` everywhere, snake_case, foreign keys with `ON DELETE RESTRICT` unless stated, and soft lifecycle via status columns (rows that matter historically are never hard-deleted). Extensions: `pg_trgm`, `fuzzystrmatch`, `citext` (`gen_random_uuid()` is built into PostgreSQL 13+).

Legend: ✅ created (Phase 1, LGD lists, Phase 2, Phase 3) · 🔜 planned (shape agreed, migration in a later phase)

## Entity relationship overview

```
users ─┬─< user_sessions
       ├─< otp_verifications (by phone; user_id optional)
       ├─< user_roles >── roles ──< role_permissions >── permissions
       ├─< village_admins >──┐
       ├─< village_members >─┤
       ├─< village_access_requests >─┤
       └─< village_registration_requests ─┐
                                     villages ─< village_duplicate_candidates (village_id, candidate_village_id → villages)
                                        │
          ✅ players (village_id, user_id NULL) ── users
          ✅ teams (village_id, owner_user_id, captain_player_id) ─< team_players >── players
          ✅ matches ─< match_teams (side A/B) >── teams
                     ─< match_squads (match_team_id, player_id, role, is_guest, batting_order)
                     ─< match_scorers (match_team_id UNIQUE, user_id)
                     ─< match_officials, match_tosses (match_id PK)
          ✅ notifications (user_id)
          🔜 matches ─< match_results, innings ─< ball_events ─< ball_event_corrections
                     ─< scorecard_snapshots
          🔜 tournaments ─< tournament_teams, tournament_groups, tournament_fixtures (→ matches), tournament_points
audit_logs (append-only), application_settings
```

## Phase 1 tables ✅

### users
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| phone_e164 | varchar(16) UNIQUE NOT NULL | login identity |
| full_name | varchar(100) | NULL until profile completed |
| email | citext UNIQUE NULL | optional |
| profile_image_url | text NULL | uploads arrive in Phase 2 |
| status | varchar + CHECK: ACTIVE / SUSPENDED / DEACTIVATED | |
| created_at, updated_at, last_login_at | timestamptz | |

`user_profiles` from PRD §16.1 is folded into `users` (strict 1:1 relationship). Player-specific data lives in `players` (Phase 2).

### otp_verifications
`id, phone_e164, purpose (LOGIN | CHANGE_PHONE), user_id NULL, code_hash char(64), expires_at, attempts, max_attempts, consumed_at, invalidated_at, request_ip, created_at`. Index `(phone_e164, created_at desc)` for cooldown and hourly-quota queries.

### user_sessions
`id, user_id → users, refresh_token_hash char(64), previous_refresh_token_hash, device_name, user_agent, ip, created_at, last_used_at, expires_at, revoked_at, revoke_reason`.

### roles / permissions / role_permissions / user_roles
* `roles(id, code UNIQUE, name, scope_type)`. Seeded with: `SUPER_ADMIN` (PLATFORM).
* `permissions(id, code UNIQUE, description)`. Seeded with: `platform.users.manage`, `platform.villages.manage`, `platform.villages.review`, `platform.audit.read`, `platform.settings.manage`.
* `role_permissions(role_id, permission_id)` composite PK.
* `user_roles(id, user_id, role_id, scope_type, scope_id NULL, granted_by, granted_at, revoked_at)`, with a partial unique index on active `(user_id, role_id, scope_type, coalesce(scope_id))`.

### villages
| column | notes |
|---|---|
| name, name_normalized, name_key, name_phonetic | display name; normalised display; key with no spaces (identity); phonetic key (fuzzy) |
| state_code | 2–3 char code from the fixed list of Indian states and UTs |
| district, district_key, mandal, mandal_key | official LGD names (display) + normalised identity keys |
| district_code, mandal_code | → lgd_districts / lgd_subdistricts. Required by the API for new villages; NULL only for villages registered before the LGD lists whose names did not match. `ck_villages_lgd_pair`: a mandal code needs a district code |
| gram_panchayat, pin_code, latitude numeric(9,6), longitude numeric(9,6) | optional. Lat and lng must both be present or both be NULL. PIN matches `^[1-9][0-9]{5}$` |
| description, image_url | optional |
| status | varchar + CHECK: PENDING_REVIEW, ACTIVE, SUSPENDED, REJECTED_DUPLICATE |
| duplicate_of_village_id | set when rejected as a duplicate |
| created_by_user_id | → users |

Indexes:
* **`uq_villages_identity`**: UNIQUE `(name_key, state_code, district_key, mandal_key) WHERE status IN ('PENDING_REVIEW','ACTIVE','SUSPENDED')`. This is the Level 1 duplicate guard.
* `(state_code, district_key, mandal_key)` for the same-mandal candidate scan.
* GIN `gin_trgm_ops` on `name_phonetic` and `name_normalized` for search and similarity.
* `(latitude, longitude)` for the bounding-box prefilter.

### village_admins
`id, village_id, user_id, role (OWNER | ADMIN), granted_by, granted_at, revoked_at, revoked_by, revoke_reason`. Unique active `(village_id, user_id)`, and unique active `(village_id) WHERE role='OWNER'`.

### village_members
`id, village_id, user_id, status (PENDING | APPROVED | REJECTED | SUSPENDED | LEFT), request_message, requested_at, decided_by, decided_at, decision_note, left_at`. Unique `(village_id, user_id) WHERE status IN ('PENDING','APPROVED','SUSPENDED')`. Re-requesting after REJECTED/LEFT creates a new row, so history is kept.

### village_registration_requests
Every registration attempt: `id, requested_by, submitted_payload jsonb, name_key, state_code, district_key, mandal_key, outcome (CREATED | BLOCKED_EXACT_DUPLICATE | WARNED_POSSIBLE_DUPLICATE | SUBMITTED_FOR_REVIEW), village_id NULL, matched_village_id NULL, candidate_snapshot jsonb, user_confirmed, created_at`.

### village_duplicate_candidates
`id, village_id (new), candidate_village_id (existing), registration_request_id, score numeric(4,3), reasons text[], distance_km, status (OPEN | CONFIRMED_DUPLICATE | NOT_DUPLICATE), resolved_by, resolved_at, resolution_note`. Unique `(village_id, candidate_village_id)`.

### village_access_requests
Admin-access requests and ownership disputes: `id, village_id, requester_user_id, type (ADMIN_ACCESS | OWNERSHIP_DISPUTE), reason, status (PENDING | APPROVED | REJECTED | CANCELLED), resolution (GRANTED_ADMIN | TRANSFERRED_OWNERSHIP | NULL), decided_by, decided_at, decision_note, created_at`. Unique pending `(village_id, requester_user_id, type)`.

### audit_logs
`id bigserial, actor_user_id NULL, action, entity_type, entity_id, metadata jsonb, ip, user_agent, created_at`. A trigger blocks UPDATE and DELETE. Indexes on `(entity_type, entity_id)`, `(actor_user_id)`, and `(created_at desc)`.

### lgd_districts / lgd_subdistricts (reference data, migration `1766500000000-LgdAdminAreas`)
Official districts and sub-districts (mandals / taluks / tehsils) from the Local Government Directory (lgdirectory.gov.in). Loaded from `src/database/seeds/lgd-snapshot.json` (snapshot of 08 Dec 2026: 790 districts, 7,112 sub-districts).
* `lgd_districts(code int PK, state_code, name, name_key, is_active)`, index `(state_code, name)`.
* `lgd_subdistricts(code int PK, district_code → lgd_districts, name, name_key, is_active)`, index `(district_code, name)`.
* `name_key` uses the same normalisation as `villages.district_key` / `mandal_key`. The snapshot builder fails if two official names in the same parent share a key.
* Refreshing: build a new snapshot with `npm run lgd:snapshot -w services/backend` and load it in a **new** migration that upserts names and sets `is_active = false` for retired codes. Codes are never deleted, because villages reference them.

### application_settings
`key PK, value jsonb, description, updated_by, updated_at`. Seeded with `duplicate.nameSimilarityThreshold=0.45`, `duplicate.gpsRadiusKm=5`.

## Phase 2 tables ✅ (migration `1766600000000-Phase2PlayersTeams`)

### players
The village's shared player list. A player is registered once per village and reused by every team of that village.
| column | notes |
|---|---|
| village_id | → villages |
| user_id NULL | → users. The player's own account, when linked. Partial unique `uq_players_village_user (village_id, user_id)`: one profile per account per village |
| display_name, name_normalized, name_phonetic | display + duplicate-detection keys (word order ignored; Srinivas = Sreenivas). GIN trigram indexes on both keys |
| date_of_birth NULL | private (village admins and the player only); a known, different DOB rules out a duplicate warning |
| primary_role | CHECK: BATTER, BOWLER, ALL_ROUNDER, WICKET_KEEPER |
| batting_style, bowling_style NULL | CHECK lists (RIGHT_HAND/LEFT_HAND; 8 bowling styles; NULL = does not bowl) |
| jersey_number NULL | 0-999 (default; a squad entry can override it) |
| photo_url NULL | uploads wait for the object-storage decision |
| status | ACTIVE / INACTIVE. Profiles are never deleted, so history stays linked |
| created_by | → users |

Deviation from PRD §16.3: `player_user_links` is the `players.user_id` column (a strict 1:1 per village), and `player_memberships` is not needed while a player belongs to exactly one village; a transfer feature would add it.

### teams
`id, village_id, name, name_key, description, logo_url, owner_user_id → users, captain_player_id → players NULL, status (ACTIVE / INACTIVE), created_by`. Unique `uq_teams_village_name (village_id, name_key)`: "Rampur  Warriors" = "rampur warriors" within a village.

### team_players
Squad history: `id, team_id, player_id, jersey_number NULL, joined_at, added_by, left_at NULL, removed_by`. Partial unique `uq_team_players_current (team_id, player_id) WHERE left_at IS NULL`. Leaving closes the row; rejoining adds a new row, so every spell with a team is kept (PRD §5.3). The captain must be a current squad player (checked in the service; removing the captain clears it). Deviation from PRD §16.4: `team_memberships` and `team_captains` are covered by `team_players` and `teams.captain_player_id`.

### villages (Phase 2 column)
`members_can_add_players boolean DEFAULT true`: village rule from PRD §5.2. When false, only village admins add other players; members can always register themselves.

## Phase 3 tables ✅ (migration `1766700000000-Phase3Matches`)

Rules: `docs/architecture/MATCHES.md`.

### matches
`id, title, match_type (SAME_VILLAGE | INTER_VILLAGE), organizer_user_id, scheduled_at, venue, description, overs (1-50), balls_per_over (4-8, default 6), players_per_side (2-15, default 11), max_guests_per_team (0-4, default 2), rules jsonb, visibility (PUBLIC | PRIVATE), status, status_reason, share_slug UNIQUE, started_at`. Status CHECK: DRAFT, SCHEDULED, TOSS_COMPLETED, LIVE, INNINGS_BREAK, COMPLETED, ABANDONED, CANCELLED, INTERRUPTED. `rules`: wideRuns, noBallRuns, wideIsReball, noBallIsReball, freeHitOnNoBall, maxOversPerBowler, lastManStands.

### match_teams
Two rows per match: `side ('A' = organiser's team, 'B'), team_id, village_id, team_name, village_name` (names snapshotted), `invitation_status (ACCEPTED | PENDING | DECLINED | EXPIRED), invitation_expires_at, responded_by, responded_at, response_note, captain_player_id, wicket_keeper_player_id`. Unique `(match_id, side)` and `(match_id, team_id)`.

### match_squads
`match_id, match_team_id, player_id, role (PLAYING | SUBSTITUTE), is_guest, batting_order, added_by`. Unique `(match_id, player_id)`: a player is on one side only.

### match_scorers
`match_team_id UNIQUE, user_id, assigned_by, assigned_at`: exactly one scorer per side (PRD §8.1). The same user may score both sides of a village match.

### match_officials
`match_id, role (UMPIRE | THIRD_UMPIRE | REFEREE), user_id NULL, display_name`. No permissions.

### match_tosses
`match_id PK, won_by_match_team_id, decision (BAT | BOWL), batting_first_match_team_id, recorded_by, recorded_at`.

### notifications
`user_id, type, title, body, link, entity_type, entity_id, read_at, created_at`. Indexes on `(user_id, created_at DESC)` and unread rows.

Deviation from PRD §16.5: `match_results`, `innings`, `ball_events` and `scorecard_snapshots` are created with the scoring engine (Phase 4).

## Phase 4 tables ✅ (migration `1766800000000-Phase4Scoring`)

Design: `docs/architecture/SCORING.md`.
* **innings:** `match_id, number (1|2), batting_match_team_id, bowling_match_team_id, status (NOT_STARTED | IN_PROGRESS | COMPLETED), target, end_reason (ALL_OUT | OVERS_COMPLETE | TARGET_REACHED | CLOSED | ABANDONED)`. Cached totals: `runs, wickets, legal_balls, last_seq`. Also `started_at, ended_at`. Unique `(match_id, number)`.
* **ball_events:** the append-only log.
  * Columns: `innings_id, seq, client_event_id, event_type (DELIVERY | RETIREMENT), status (ACTIVE | SUPERSEDED | UNDONE), striker_id, non_striker_id, bowler_id, runs_bat, extra_type, extra_runs, penalty_runs, wicket_kind, dismissed_player_id, fielder_id, replaces_event_id, scorer_user_id, created_at`.
  * Unique `(innings_id, client_event_id)`, for idempotency, and unique `(innings_id, seq) WHERE status = 'ACTIVE'`.
  * The trigger `ball_events_append_only` blocks deletes and every change except ACTIVE → SUPERSEDED / UNDONE.
* **ball_event_corrections:** `innings_id, original_event_id, replacement_event_id, action (UNDO | CORRECT), reason, corrected_by, created_at`.
* **match_results:** `match_id PK, result_type (WIN | TIE | NO_RESULT), winner_match_team_id, margin, margin_type (RUNS | WICKETS), summary, decided_at`.

## Phase 6 tables ✅ (migration `1766900000000-Phase6Statistics`)

Design: `docs/architecture/STATISTICS.md`.
* **player_match_stats:** one row per player per match, rewritten from the ACTIVE ball events after every scoring change.
  * Primary key `(match_id, player_id)`. Also `match_team_id`, and `team_id` (the team the player played for then).
  * Batting: `batted, bat_runs, bat_balls, fours, sixes, out, dismissal`.
  * Bowling: `bowl_balls, bowl_runs, bowl_wickets, maidens, wides, no_balls`.
  * Fielding: `catches, run_outs, stumpings`.
  * Indexes on `player_id` and `team_id`.
* New indexes for match search: `matches (scheduled_at DESC)`, `match_squads (player_id)`.
* Deviation from PRD §16.3: there is no separate `player_statistics` totals table. Career figures are sums over `player_match_stats`, so they can never drift from the ball records.

Scorecards are not stored. They are calculated from the active ball events (PRD §9.4), so `scorecard_snapshots` is not needed.

## Planned tables 🔜 (summary of agreed shape)
* **innings** (P4): `match_id, number, batting_match_team_id, bowling_match_team_id, status, target, last_event_seq`.
* **ball_events** (P4): `id, innings_id, seq, over_number, ball_in_over, striker_id, non_striker_id, bowler_id, runs_bat, extras_type, extras_runs, is_legal, wicket jsonb, scorer_user_id, client_event_id, superseded_by NULL, created_at`. UNIQUE `(innings_id, client_event_id)` for idempotency, and UNIQUE `(innings_id, seq)`. Writes take `SELECT … FOR UPDATE` on the innings row.
* **ball_event_corrections** (P4): `original_event_id, replacement_event_id, reason, corrected_by`. Originals are never overwritten.
* **scorecard_snapshots / match_results** (P4–6).
* **tournaments, tournament_teams, tournament_groups, tournament_fixtures, tournament_points** (P7).
* **notifications, notification_preferences, device_tokens** (P8 unless re-prioritised).
