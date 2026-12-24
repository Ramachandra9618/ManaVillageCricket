# Phase 2 Implementation Report: Players, Teams and the Website Redesign

**Status:** Complete and tested. Awaiting approval before starting Phase 3 (matches).
**Date:** 24 Dec 2026

## 1. Summary

Every village now has a shared player list, and any number of teams with an owner, a captain and a squad picked from that list. All five Phase 2 acceptance criteria are implemented in the backend and covered by automated tests against a real PostgreSQL database. The web app and the Android app both have the player and team screens.

The website was also redesigned to look like a cricket website rather than a set of forms. It now has a home page, village pages with tabs, team pages and player pages.

| Acceptance criterion (PRD Phase 2) | Where it is proven |
|---|---|
| 1. Village members can create teams | `players-teams.int-spec.ts` · Playwright · Flutter live-API test |
| 2. Teams can select players from their village database | `players-teams.int-spec.ts` (other-village and inactive players refused) · Playwright · Flutter widget test |
| 3. A player can belong to multiple teams | `players-teams.int-spec.ts` |
| 4. Player history is preserved after leaving a team | `players-teams.int-spec.ts` · Playwright (former players list) |
| 5. Duplicate player profiles are controlled | `players-teams.int-spec.ts` · unit tests for name matching · Playwright · Flutter widget test |

## 2. What was built

**Players (the village player list)**
* A member registers themselves ("Register myself as a player"), linked to their account. Village admins can add anyone, for example people without a phone.
* A village rule decides whether ordinary members may add other players. It is on by default, and admins can switch it off under Manage → Edit details.
* Profile fields:
  * name
  * role: batter, bowler, all-rounder or wicket-keeper
  * batting hand and bowling style
  * jersey number
  * date of birth, which is optional and private: only village admins and the player can see it
* **Duplicate control:**
  * One profile per account per village. The database enforces this.
  * When a similar name is entered, the app shows the existing players and asks for confirmation. A name counts as similar when it is:
    * the same name typed differently
    * a transliteration, such as Srinivas and Sreenivas
    * the same words in a different order, such as Kumar Ravi and Ravi Kumar
  * Two players with the same name but different known dates of birth are treated as different people.
  * Profiles are never merged automatically.
* Village admins can link a profile created by someone else to a member's account once that person signs up. The player can then edit it themselves.
* Players are never deleted. A village admin can make a player inactive, and inactive players can't be picked for teams.

**Teams**
* Any approved member can create a team and becomes its owner. Team names are unique within a village, ignoring capitals and spacing.
* The team owner, the village's admins or a Platform Admin can:
  * add players from the village list
  * set or clear the captain (the captain must be in the squad)
  * remove players
  * rename the team or change its description
  * hand the team to another member
  * make the team inactive, which freezes the squad
* A player can leave a team themselves.
* Leaving a team closes that spell instead of deleting it. If the player rejoins, a new spell starts, so the full history stays on the team page ("Former players") and on the player page (team timeline).

**Website redesign (web app)**
* New look: a deep-green header with a cricket-ball logo, cards, coloured initials as player avatars, shield crests for teams, a gold captain marker, a footer, a phone-friendly menu, and dark mode.
* **Home page:**
  * a hero banner with live totals of villages, teams and players
  * a "How it works" section, with matches and live scores marked "Coming soon"
  * featured villages and teams
  * a "Register your village" call to action
* **Village page:** a banner with members, teams and players counts, and tabs: **Overview · Teams · Players · Manage**. Manage, for admins only, holds the existing Phase 1 tools plus the new village rule.
* **Team page:** squad cards with jersey numbers and the captain marker. Managers get "Add players" (search the village list), ★ to set the captain, remove, and edit team. Former players are listed below.
* **Player page:** a profile banner, team timeline, profile details, and village-admin actions (link or unlink an account, deactivate).
* **Other pages:** a new **Teams** search page; **My cricket** (formerly My villages) showing my villages, teams and player profiles; restyled village search.

**Android app:** the same player and team features as the web, except the Platform Admin pages. These are:
* the village players list
* player profile
* add, register yourself and edit a player, with the duplicate warning
* create team
* team details with the squad picker, captain and leave team
* "My teams" and "My player profiles" on the home screen

**Also added**
* `GET /stats` returns public totals for the home page.
* The dev seed (`npm run seed:dev`) now also adds 54 players and 7 teams. Running it again only adds the parts that are missing.

## 3. Database

* Migration `1766600000000-Phase2PlayersTeams` adds:
  * tables `players`, `teams` and `team_players`
  * column `villages.members_can_add_players`
* The migration is reversible. The test setup applies it, rolls it back and applies it again on every run.
* Key constraints:
  * one profile per account per village
  * team name unique per village
  * one current squad entry per player and team
  * fixed value lists for role, batting and bowling style
  * jersey numbers from 0 to 999
* Two deviations from the data model in the requirements (PRD §16.3–16.4) keep the model simpler:
  * `player_user_links` became the `players.user_id` column.
  * `team_memberships` and `team_captains` are covered by `team_players` and `teams.captain_player_id`.

  `player_memberships`, the history of which village a player belongs to, is not needed until players can transfer between villages. Details are in `docs/architecture/DATABASE.md`.

## 4. API

There are 20 new endpoints, for 61 in total. They follow the PRD paths (`/players`, `/teams`, `/teams/:id/players`) and add village-scoped versions (`/villages/:id/players`, `/villages/:id/teams`), `/users/me/players`, `/users/me/teams`, account linking and `/stats`. New error codes: `PLAYER_EXISTS`, `PLAYER_POSSIBLE_DUPLICATE`, `PLAYER_NOT_ELIGIBLE`, `TEAM_NAME_TAKEN`, `ALREADY_IN_TEAM`, `NOT_IN_TEAM` and `VILLAGE_NOT_ACTIVE`. All of this is documented in `docs/api/API_CONTRACTS.md`; `docs/api/openapi.json` has been regenerated.

## 5. Test results (all run on this machine, 24 Dec 2026)

| Suite | Result |
|---|---|
| Backend unit | **37 / 37 passed** (4 new: person-name matching) |
| Backend integration (real PostgreSQL 16) | **75 / 75 passed** (19 new for players, teams, stats and permissions, including concurrent squad additions) |
| Backend coverage (integration) | 91.5% lines · 89.4% statements · 90.9% functions · 69.4% branches |
| Web E2E (Playwright, real API + production build) | **14 / 14 passed** (3 new: player registration and duplicate warning; team creation, squad, captain, public view and history; dashboard) |
| Web typecheck + production build | Passed (22 routes) |
| Android `flutter analyze` | **No issues** |
| Android unit/widget `flutter test` | **37 / 37 passed** (17 new) |
| Android ↔ live API tests | **2 / 2 passed** against the running backend (1 new: register as player, create team, captain) |

I also checked the redesigned pages in a browser, with the sample data, on desktop and phone sizes.

## 6. Known issues and limitations

1. **No photo uploads.** Players and teams show generated initials and crests. Uploads will be added once you choose where photos are stored.
2. **The Android app has still not been run on a device or emulator.** This machine has no Android SDK. It passes static analysis, widget tests and the live API tests.
3. **Team-specific jersey numbers** can be set through the API but have no screen yet on web or Android. The player's own number is shown.
4. **No admin tool to merge two profiles of the same person.** The workaround is to deactivate one of them. The requirements forbid automatic merging, and a manual merge should come with match history in Phase 5.
5. **Players cannot move to another village**, and a team cannot include players from another village (PRD §6.3). Guest players for matches belong in Phase 3, if you want them (see the questions below).
6. **Running the test suites stops `npm run dev`.** The end-to-end tests rebuild the backend into the same `dist` folder your dev watcher uses. Run `npm run dev` again after running them.
7. The "hand team to another member" list shows the first 50 members.

## 7. Decisions I made that need your confirmation

1. **Ordinary members may add other players by default.** Each village can switch this off.
2. **Whoever added a player without an account can keep editing that profile** while they remain a member.
3. **Date of birth is private** (village admins and the player only). It is used to tell apart players with the same name.
4. **Only village admins link a profile to an account.** There is no "this is me" claim request yet.
5. **Players cannot join a team by themselves.** The team owner or a village admin adds them; players can leave by themselves.
6. **Village admins and Platform Admins can manage any team in their scope**, not just the team owner.
7. **An inactive team keeps its squad frozen** until it is reactivated.
8. **The home page is public for everyone.** Logged-in users are no longer redirected to the dashboard, which is now "My cricket" in the menu.

## 8. Questions before Phase 3 (matches)

1. **Who can create a match?** Any approved member (PRD §7.2, "Match Organizer"), or only team owners and captains?
2. **Guest players:** may a squad for a match include a player from another village, for example a friend filling in? Or only players from the team's own village (the current rule for teams)?
3. **For a match between villages, who accepts the invitation:** the other team's owner, its captain, or either? You already decided the other team must accept.
4. Still open from Phase 1: the SMS provider, photo storage, and whether notifications such as "match invitation received" should come earlier than Phase 8. Inter-village invitations will need at least in-app notifications.

## 9. Setup

Nothing new to install. On an existing database run `npm run backend:migrate`, and optionally `npm run seed:dev -w services/backend` for the sample players and teams. Then run `npm run dev`.
