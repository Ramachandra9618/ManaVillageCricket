# Matches: rules and design (Phase 3)

The product owner approved these rules on 24 Dec 2026. Ball-by-ball scoring (Phase 4) builds on them.

## Roles

* **Team manager:** the team's owner, the account linked to its captain, a village admin of the team's village, or a Platform Admin with `platform.villages.manage`.
* **Organiser:** the user who created the match.
* **Controller:** the organiser, a village admin of side A's village, or a Platform Admin. Controllers can:
  * edit the match details;
  * record the toss;
  * start, cancel, abandon, interrupt and resume the match.
* **Side manager:** the person who may set a side's squad and scorer.
  * Same-village match: the controller manages **both** sides, and each team's own managers manage their own side.
  * Inter-village match:
    * Side A: the controller and team A's managers.
    * Side B: team B's managers only, and only once they have accepted.
* **Scorer:** one per side. Since 25 Dec 2026, **anyone with an active account** can be a scorer: a player of the team, its captain or owner, a village admin, a guest player, or any other registered user. The scorer list suggests those people in that order, and finds anyone else only by their exact mobile number, never by name across all users. One person may score both sides. From Phase 4, only the scorer of the side currently batting can enter scores, and this is checked on every ball.
* **Umpires and referee:** recorded by name, and optionally linked to a user. They never get any permission (PRD §2.9).

## Creating a match

| | Same village | Different villages |
|---|---|---|
| Who can create it | A manager of either team | A manager of team A (your own side) |
| Status after creation | SCHEDULED at once | DRAFT, with side B's invitation PENDING |
| Notice needed | None | At least 2 hours before the start |
| Who is notified | Both teams' owners and captains | Team B's owner, captain and village admins |

## Invitations (inter-village matches)

* **Responding:**
  * Side B's managers accept the invitation, or decline it with a reason.
  * Accepting schedules the match.
* **When an invitation closes:**
  * It closes 48 hours before the start.
  * It always stays open for at least 24 hours after it is sent.
  * It always closes at least 1 hour before the start.

  Expiry is applied when matches are read, and the organiser is notified.
* **After a decline or expiry:** the organiser can invite another team (`POST /matches/:id/opponent`) or cancel the match.
* **Changes after acceptance:**
  * Changing the terms reopens the invitation: the match goes back to DRAFT and side B to PENDING. The terms are the start time, venue, overs, balls per over, players per side, guest limit and rules.
  * Changing the title, description or visibility does not reopen it.
* **Withdrawing:** side B can withdraw before the toss by declining after having accepted. Their squad and scorer are then cleared.

## Squads

* **Lineup:** each side has a playing XI in batting order. The XI can be filled gradually, but must have exactly `playersPerSide` players before the toss. Each side can also have up to 5 substitutes, plus a captain and a wicket-keeper chosen from the XI.
* **Regulars and guests:** a player in the team's current squad is a regular, and anyone else is a **guest**. Guests:
  * must be active players of an active village;
  * are limited to `maxGuestsPerTeam` per side (default 2, allowed range 0–4);
  * are shown as "Guest", with the name of their village.
* **One side only:** a player can be in only one side of a match. A unique index enforces this.
* **Locking:** squads lock at the toss.

## Readiness checks (PRD Phase 3, criterion 5)

**Before the toss:**
* The opponent has accepted.
* Each side has a full XI.
* Each XI has a captain and a wicket-keeper.
* Guests are within the limit.

**Before the start, additionally:**
* Each side has a scorer.
* The toss has been recorded.

`GET /matches/:id` returns this checklist. If the toss or start is refused, the response is `MATCH_NOT_READY` with the same list of problems.

## Status

```
DRAFT ──accept──► SCHEDULED ──toss──► TOSS_COMPLETED ──start──► LIVE ◄──resume── INTERRUPTED
  ▲                  │                      │                    │  └──interrupt──►┘
  └─ terms change ───┘                      │                    └──abandon──► ABANDONED
cancel: DRAFT / SCHEDULED / TOSS_COMPLETED ──► CANCELLED       (abandon also from TOSS_COMPLETED, INTERRUPTED)
```

INNINGS_BREAK and COMPLETED are set by the scoring engine in Phase 4. Every transition is recorded in the audit log and notifies the people involved.

## Match rules (stored per match, PRD §9.3)

| Rule | Default |
|---|---|
| `wideRuns` | 1 |
| `noBallRuns` | 1 |
| `wideIsReball` | true |
| `noBallIsReball` | true |
| `freeHitOnNoBall` | true |
| `maxOversPerBowler` | null (no limit) |
| `lastManStands` | false |
| `overs` | set when the match is created |
| `ballsPerOver` | 6 |
| `playersPerSide` | 11 |

## Data

The match tables are:
* `matches`
* `match_teams`: two rows per match, with team and village names saved so they don't change if a team is renamed later
* `match_squads`, `match_scorers`, `match_officials`, `match_tosses`
* `notifications`

See DATABASE.md for the columns.
