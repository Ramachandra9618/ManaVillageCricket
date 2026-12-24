# Mana Village Cricket: User Flows

How people use the app, step by step, as built through Phase 6. The website and the Android app follow the same flows. The diagrams are Mermaid: they render on GitHub and in VS Code with a Mermaid preview extension.

**Contents**
1. [The big picture](#1-the-big-picture)
2. [Who can do what](#2-who-can-do-what)
3. [Log in](#3-log-in)
4. [Register a village](#4-register-a-village)
5. [Join a village, and get admin access](#5-join-a-village-and-get-admin-access)
6. [Add players](#6-add-players)
7. [Create a team](#7-create-a-team)
8. [Create a match](#8-create-a-match)
9. [Set up a match and start it](#9-set-up-a-match-and-start-it)
10. [Score a match ball by ball](#10-score-a-match-ball-by-ball)
11. [Watch live and share](#11-watch-live-and-share)
12. [History, statistics and leaderboards](#12-history-statistics-and-leaderboards)
13. [Platform Admin](#13-platform-admin)
14. [Match status at a glance](#14-match-status-at-a-glance)

---

## 1. The big picture

```mermaid
flowchart LR
    A[Log in with mobile OTP] --> B{Is your village<br/>already registered?}
    B -- No --> C[Register village<br/>you become Owner]
    B -- Yes --> D[Request to join<br/>admin approves]
    C --> E[Add players]
    D --> E
    E --> F[Create teams<br/>squad + captain]
    F --> G[Create match<br/>same village or vs another village]
    G --> H[Set up: playing XI,<br/>scorers, toss]
    H --> I[Start and score ball by ball]
    I --> J[Spectators watch live<br/>share link / WhatsApp]
    I --> K[Result saved]
    K --> L[History, player stats,<br/>team records, leaderboards]
```

Anyone can **browse** matches, villages, teams, players, scorecards and leaderboards without logging in. Logging in is needed to **create or change** anything.

---

## 2. Who can do what

| Role | How you get it | What you can do |
|---|---|---|
| **Visitor** (not logged in) | — | View public villages, teams, players, matches, live scores, scorecards, statistics, leaderboards; open share links |
| **User** | Log in with OTP | Register a village, request to join villages, create a match for a team you manage |
| **Village member** | Your join request is approved | Add players (if the village allows it), register yourself as a player, create teams, be a match scorer |
| **Village admin** | Owner grants it, or your admin-access request is approved | Approve or reject members, manage players and all teams of the village, control matches where the village is side A |
| **Village owner** | You registered the village, or the Platform Admin moved ownership to you | Everything an admin can do, plus grant and remove admins and change village rules |
| **Team manager** | Team owner, the account linked to the captain, or a village admin | Manage the squad and captain; create matches; accept invitations; pick the playing XI; assign scorers |
| **Match organiser** | You created the match | Edit the match, record the toss, start, interrupt, resume, cancel or abandon it; undo or correct balls; close an innings |
| **Scorer** | Assigned to one side of a match. Can be anyone with an account: a team player, the captain, a village admin, a guest player, or anyone found by mobile number | Enter balls **only while your side is batting**; undo or correct balls |
| **Platform Admin** | Granted from the server with `npm run admin:grant` | Review possible duplicate villages, resolve ownership disputes, suspend villages and users, change settings, read the audit log |

Umpires and referees are recorded by name only. They get no permissions.

---

## 3. Log in

```mermaid
sequenceDiagram
    actor U as User
    participant App as Website / Android
    participant API
    Note over U,API: Sign up (once): no SMS
    U->>App: Mobile number + name + 4-digit PIN (twice)
    App->>API: POST /auth/signup
    API-->>App: Session (access + refresh token)
    App->>U: Dashboard "My cricket"
    Note over U,API: Every login
    U->>App: Mobile number + PIN
    App->>API: POST /auth/login-pin
    API-->>App: Session
```

* **Sign up** with mobile number, name and a **4-digit PIN**. There's no SMS. A number that's already registered can't be signed up again.
* **Every login** is mobile number + PIN.
* **Wrong PINs:** 5 in a row lock PIN login for 15 minutes.
* **Forgot PIN?**
  1. Ask your **village admin**. They open the village → Manage → Members and tap **Reset PIN** next to your name, then tell you the **6-digit code** shown.
  2. On the login page, tap **Forgot PIN?** and enter your number, the code and a new PIN. Your other devices are logged out.
  3. The code works once, for 24 hours.
  4. Village admins reset ordinary members; the owner also resets admins. Only a platform admin resets an owner's PIN.
* **SMS codes** can be switched on later with `PHONE_VERIFICATION=sms`. Sign-up and "Forgot PIN?" then use a code by SMS.
* **Change PIN:** on the Profile page, with the current PIN.
* **Easy PINs are refused,** such as 1111 or 1234. PINs are stored hashed, never in plain text.
* With SMS codes on: the OTP expires after 5 minutes, allows 5 attempts, and can be resent after 30 seconds.
* The website keeps tokens in secure cookies, never visible to JavaScript. Android stores them in secure storage.
* **A full name is required** before you can create villages, players or teams.

---

## 4. Register a village

```mermaid
flowchart TD
    S[Fill village form:<br/>State → District → Mandal dropdowns,<br/>Gram Panchayat, Village name,<br/>PIN, GPS optional] --> C{Server checks<br/>for duplicates}
    C -- Exact same village exists --> X[Blocked.<br/>Shows the existing village with buttons:<br/>Request to join · Request admin access ·<br/>Report ownership issue]
    C -- Similar names nearby --> W[Warning: list of similar villages<br/>with reasons]
    W -- "That's my village" --> X
    W -- "Mine is different" (confirm) --> R[Village created as PENDING REVIEW]
    R --> PA{Platform Admin reviews}
    PA -- Approve --> A[ACTIVE]
    PA -- Reject as duplicate --> D[REJECTED DUPLICATE<br/>user is pointed to the original village]
    C -- No similar village --> A
    A --> O[You are the Owner and first member]
```

* District and mandal names come from the official LGD list, so the same village can't be registered under different spellings of its district or mandal.
* "Similar" means a similar spelling or sound in the same mandal, or a similar name within 5 km when GPS is given.
* Details: [DUPLICATE_DETECTION.md](architecture/DUPLICATE_DETECTION.md).

---

## 5. Join a village, and get admin access

```mermaid
flowchart TD
    J[User opens village → Request to join] --> P[Membership PENDING]
    P --> AD{Village admin / owner}
    AD -- Approve --> M[Member]
    AD -- Reject with note --> RJ[Rejected<br/>can ask again later]
    M --> L[Member can leave any time]

    M --> AR[Request admin access<br/>with a reason] --> AD2{Village admins}
    AD2 -- Approve --> ADM[Village admin]
    AD2 -- Reject --> M

    U[Anyone] --> OD[Report ownership issue<br/>e.g. owner left the village] --> PA{Platform Admin}
    PA -- Transfer --> NO[New owner<br/>old owner may stay as admin]
    PA -- Reject --> U
```

---

## 6. Add players

A village has **one shared list of players**. Teams pick from it.

```mermaid
flowchart TD
    A{Who is adding?} -- A member registering themselves --> SELF[Register as player<br/>linked to your account]
    A -- Adding someone else<br/>e.g. a player without a phone --> RULE{Village rule:<br/>members can add players?}
    RULE -- Yes, or you are an admin --> FORM[Name, role, batting/bowling style,<br/>jersey, date of birth: private]
    RULE -- No --> NO[Only admins can add]
    SELF --> DUP
    FORM --> DUP{Similar name already<br/>in this village?}
    DUP -- Yes --> W[Warning: "Ravi Kumar" ≈ "Kumar Ravi"?<br/>Open existing, or confirm it's a different person]
    W -- Confirm --> OK[Player created]
    DUP -- No --> OK
    OK --> LINK[Later: an admin can link the profile<br/>to a member's account]
```

* The name check ignores spelling variations and word order (Ravi Kumar = Kumar Ravi = Ravi Kumaar).
* A player who leaves a team or is deactivated keeps all their history and statistics.

---

## 7. Create a team

```mermaid
flowchart LR
    M[Approved member] --> T[Create team<br/>name unique in village]
    T --> O[You are the team owner]
    O --> SQ[Add players from the<br/>village player list]
    SQ --> C[Choose a captain]
    C --> READY[Team ready for matches]
```

* Only players of the team's own village can join its squad.
* The team owner, the account linked to the captain, and village admins manage the team.
* Removing a player keeps the history: the player's row in the team gets a leaving date.

---

## 8. Create a match

```mermaid
flowchart TD
    N[Matches → Create match] --> T[Pick your team · search the opponent<br/>date, time, venue, overs, players per side,<br/>guest limit, local rules, public/private]
    T --> Q{Opponent from the same village?}
    Q -- Yes --> SV[SCHEDULED at once<br/>organiser can manage both sides]
    Q -- No --> IV[DRAFT + invitation sent to the<br/>other team's owner, captain and village admins<br/>needs at least 2 hours' notice]
    IV --> R{Other team responds}
    R -- Accept --> SCH[SCHEDULED]
    R -- Decline with reason --> DEC[Organiser invites another team<br/>or cancels]
    R -- No answer by the deadline --> EXP[Invitation expired<br/>same options]
    SCH -- Organiser changes time, venue, overs or rules --> IV
```

**Invitation deadline:** 48 hours before the start. It always stays open for at least 24 hours after sending, and always closes at least 1 hour before the start.

**Local rules per match:** runs for a wide or no-ball, whether they're re-bowled, free hit after a no-ball, the maximum overs per bowler, and "last man stands".

---

## 9. Set up a match and start it

```mermaid
flowchart TD
    S[SCHEDULED] --> XI[Each side picks its playing XI in batting order<br/>+ captain + wicket-keeper + up to 5 substitutes<br/>guests from other villages within the limit]
    XI --> SC[Each side assigns a scorer:<br/>a team player, captain, admin, guest player,<br/>or anyone found by mobile number]
    SC --> OFF[Optional: umpires and referee by name]
    OFF --> CHK{Readiness checklist}
    CHK -- Something missing --> FIX[Checklist shows what's missing]
    FIX --> XI
    CHK -- Ready --> TOSS[Organiser records the toss<br/>winner + bat/bowl → squads lock]
    TOSS --> START[Organiser taps Start → LIVE<br/>first innings created]
```

The checklist covers: the opponent accepted, full XIs, a captain and a wicket-keeper for each side, guests within the limit, both scorers assigned, and the toss recorded.

---

## 10. Score a match ball by ball

```mermaid
flowchart TD
    L[Match LIVE] --> WHO{Who may score now?}
    WHO -- Scorer of the batting side --> SCR[Scoring screen]
    WHO -- Everyone else --> RO[Read-only scoreboard]
    SCR --> OP[Pick openers and opening bowler]
    OP --> BALL[Tap a ball:<br/>0 1 2 3 4 6 · Wide · No-ball · Bye · Leg-bye · Wicket]
    BALL --> CHECK{Server checks the ball:<br/>scorer allowed? right batters/bowler?<br/>bowler limit? wicket possible on this ball?}
    CHECK -- Invalid --> ERR[Error shown, nothing saved]
    CHECK -- OK --> SAVE[Ball saved permanently<br/>score recalculated]
    SAVE --> NEXT{What next?}
    NEXT -- Over complete --> NB[Pick the next bowler] --> BALL
    NEXT -- Wicket --> NBAT[Pick the new batter] --> BALL
    NEXT -- Normal ball --> BALL
    NEXT -- All out / overs done --> IB[INNINGS BREAK<br/>target = runs + 1<br/>scoring passes to the other side's scorer]
    IB --> SCR2[Second innings] --> BALL
    NEXT -- Target reached / innings over --> RES[COMPLETED<br/>result saved: "X won by 3 wickets"<br/>everyone notified]
```

**Fixing mistakes:** nothing is ever deleted.

| Action | Who | What happens |
|---|---|---|
| **Undo last ball** | Batting scorer or organiser | The ball is marked UNDONE, and the score is recalculated. Undo can reopen a finished innings or match |
| **Correct a ball** (any ball of the current innings) | Batting scorer or organiser | Requires a reason. The original is kept as SUPERSEDED. Runs, extras, wicket type and fielder can change |
| **Retire a batter** | Batting scorer | Retired hurt (can come back) or retired out (counts as a wicket) |
| **Close innings early** | Organiser | First innings: sets the target. Second innings: the result is "no result" |
| **Interrupt / resume** | Organiser | Rain, bad light and so on. Spectators see "Play stopped" |

**Safe scoring:**
* A double tap or a phone retry never records a ball twice.
* If two devices are out of step, the second one is refused and told to refresh, instead of overwriting the first.

---

## 11. Watch live and share

```mermaid
sequenceDiagram
    actor S as Scorer
    participant API
    actor V as Spectator (no login needed)
    V->>API: Open match page → get live ticket
    V->>API: Connect to live channel, join match
    S->>API: Record ball (4 runs)
    API-->>V: "match changed" (instantly)
    V->>API: Fetch latest score
    API-->>V: 4/0 — screen updates, no refresh
    Note over V,API: Phone loses signal → "Reconnecting…"
    S->>API: 2 more balls
    V->>API: Back online → join again + fetch
    API-->>V: Latest score, each ball shown once
```

**Sharing:**
* Every match page has a **Share** card with a short link (`…/m/AbC123xyz0`), **Share on WhatsApp** and **Copy link**.
* The WhatsApp message carries the live score, for example "🏏 Warriors 86/3 (9.2 ov) vs Strikers · Live now · Follow ball by ball: <link>".
* **Public matches:** the link opens for anyone.
* **Private matches:** the link opens only for members of the two villages; everyone else sees "Match not found".

---

## 12. History, statistics and leaderboards

```mermaid
flowchart LR
    B[Every ball / undo / correction] --> R[Player figures for that match<br/>recalculated instantly]
    R --> C{Match COMPLETED<br/>and PUBLIC?}
    C -- No --> W[Not counted yet]
    C -- Yes --> P[Player page:<br/>career batting, bowling, fielding,<br/>best figures, match-by-match]
    C -- Yes --> T[Team page: played/won/lost,<br/>form, highest/lowest totals, top players]
    C -- Yes --> V[Village → Stats tab:<br/>record vs other villages, top players]
    C -- Yes --> LB[Leaderboards:<br/>runs, wickets, average, strike rate,<br/>economy, 6s, 4s, all-rounders]
```

* **Match history:** Matches → Results lists every finished match. Search by team, village, venue or title, and filter by type and date. Every completed match keeps its full scorecard and correction history.
* **Leaderboard filters:** village, season (year) and date range; team filter in the API.
* **Minimum qualification for rate-based rankings:**
  * average: 3 innings and 1 dismissal;
  * strike rate: 30 balls faced;
  * economy: 5 overs bowled;
  * all-rounders: 30 runs and 2 wickets.
* **What doesn't count:** private, abandoned and cancelled matches.

---

## 13. Platform Admin

```mermaid
flowchart TD
    PA[Platform Admin dashboard] --> DR[Duplicate reviews:<br/>approve village or reject as duplicate]
    PA --> OD[Ownership disputes:<br/>transfer ownership or reject]
    PA --> VS[Villages: suspend / reactivate, edit]
    PA --> US[Users: suspend / reactivate]
    PA --> ST[Settings: duplicate-check sensitivity,<br/>GPS radius]
    PA --> AL[Audit log: who did what, when]
```

Platform Admins are created only from the server with `npm run admin:grant -w services/backend -- +91XXXXXXXXXX "Name"`. No screen or API can grant this role.

---

## 14. Match status at a glance

```mermaid
stateDiagram-v2
    [*] --> DRAFT: inter-village created
    [*] --> SCHEDULED: same-village created
    DRAFT --> SCHEDULED: opponent accepts
    SCHEDULED --> DRAFT: terms changed (re-invite)
    SCHEDULED --> TOSS_COMPLETED: toss
    TOSS_COMPLETED --> LIVE: start
    LIVE --> INNINGS_BREAK: first innings ends
    INNINGS_BREAK --> LIVE: second innings starts
    LIVE --> INTERRUPTED: rain / bad light
    INTERRUPTED --> LIVE: resume
    LIVE --> COMPLETED: result
    COMPLETED --> LIVE: undo of the final ball
    DRAFT --> CANCELLED
    SCHEDULED --> CANCELLED
    TOSS_COMPLETED --> CANCELLED
    TOSS_COMPLETED --> ABANDONED
    LIVE --> ABANDONED
    INTERRUPTED --> ABANDONED
```

---

**Coming next:**
* **Phase 7:** tournaments, covering registration, fixtures, points table and tournament leaderboards.
* **Phase 8:** production launch, covering deployment, backups, monitoring, the Play Store release and the privacy policy.

**More detail:**
* [MATCHES.md](architecture/MATCHES.md)
* [SCORING.md](architecture/SCORING.md)
* [LIVE.md](architecture/LIVE.md)
* [STATISTICS.md](architecture/STATISTICS.md)
* [API_CONTRACTS.md](api/API_CONTRACTS.md)
