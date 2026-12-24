# MANA VILLAGE CRICKET
## Product Requirements Document (PRD)

**Document:** PROJECT_REQUIREMENTS.md  
**Product:** Mana Village Cricket  
**Version:** 1.0  
**Status:** Initial Product Requirements  
**Platforms:** Android Application + Web Application  
**Primary Market:** India  
**Purpose:** Complete business and technical requirements for AI-assisted software development.

---

# 1. Product Overview

## 1.1 Product Vision

Mana Village Cricket is a digital cricket platform designed for villages and local cricket communities.

The platform allows villages to register, manage players, create teams, organize cricket matches and tournaments, record live scores, maintain match history and view player statistics.

The platform must support cricket activities within a single village and between different villages.

## 1.2 Product Objective

Build one centralized platform where:

- Villages can register and manage their cricket communities.
- Players can maintain their profiles.
- Village members can create multiple teams.
- Teams can participate in local and inter-village matches.
- Authorized scorers can record live match scores.
- Spectators can follow live scores.
- Match history and player statistics are permanently maintained.
- Tournaments and leaderboards can be managed.

## 1.3 Supported Platforms

1. Android mobile application.
2. Responsive web application.
3. Web-based platform administration dashboard.

All platforms must use the same backend services and database.

## 1.4 Core Product Principles

- One village must have one unique identity.
- One player should have one reusable player record.
- A village can have multiple teams.
- A player can participate in multiple teams.
- A match can involve teams from the same or different villages.
- Only the authorized scorer of the currently batting team can enter official scores.
- Match records must be retained for long-term access.
- All important activities must be auditable.

---

# 2. User Roles and Permissions

The system must support role-based access control.

Roles must be assigned at the appropriate platform, village, team, match or tournament level. A user may have multiple roles in different contexts.

## 2.1 Platform Super Admin

The Platform Super Admin manages the complete application.

Permissions:

- View all registered villages.
- Manage village records.
- Resolve duplicate village registrations and ownership disputes.
- Suspend or reactivate villages.
- Manage user accounts.
- View all teams, players, matches and tournaments.
- Manage platform-level settings.
- View audit logs.
- Manage cricket rule configurations.
- Monitor platform activity.

## 2.2 Village Admin

The Village Admin manages one or more villages where they have administrative access.

Permissions:

- Manage village profile and information.
- Approve or reject village membership requests.
- Add and manage village players.
- Manage player information.
- Assign or remove village-level administrators, subject to platform rules.
- View village teams and matches.
- Manage village-level settings.
- Resolve routine village membership issues.

A village creator becomes the initial Village Admin.

## 2.3 Village Member

A registered member of a village.

Permissions:

- View village information.
- Request to join a village.
- Maintain their own player profile.
- Create a team.
- Join teams when permitted.
- View village players and teams.
- Create match proposals.
- Participate in matches.
- View match history and statistics.

## 2.4 Player

A player is a registered cricket participant linked to a user account or managed player profile.

Player information includes:

- Player name.
- Profile photograph.
- Village.
- Age or date of birth, if provided.
- Batting style.
- Bowling style.
- Primary playing role.
- Jersey number.
- Playing statistics.
- Match history.

The system must not create duplicate player profiles every time a player joins another team.

## 2.5 Team Owner

A registered village member who creates and manages a team.

Permissions:

- Create a team.
- Update team information.
- Add players from the relevant village.
- Remove team members.
- Assign team captain.
- Manage team information.
- View team statistics.
- Submit the team for match participation.

A village can have multiple teams.

## 2.6 Team Captain

Permissions:

- Manage team playing XI.
- Select team members for a match.
- Coordinate with match organizers.
- View team match information.
- Participate in toss and match activities when authorized.

## 2.7 Match Organizer

Permissions:

- Create a match.
- Select participating teams.
- Configure match rules.
- Set overs and match format.
- Schedule match date and venue.
- Assign match officials.
- Assign one scorer for each participating team.
- Manage match status.
- Start and close matches.

## 2.8 Authorized Match Scorer

Each participating team must select one scorer for a match.

Permissions:

- View match information.
- Enter official ball-by-ball scores only when their team is currently batting.
- Record runs, extras and wickets.
- Correct scoring mistakes through the authorized correction workflow.
- View the complete scorecard.

A scorer from the non-batting team must remain in read-only mode.

## 2.9 Umpire

An umpire is an optional match official.

Permissions:

- View match information.
- Verify match events when assigned.
- Confirm decisions if the match configuration requires umpire confirmation.
- View scorecards and match progress.

An umpire must not automatically receive score-entry permission. Score-entry access belongs to the currently authorized batting-team scorer.

## 2.10 Tournament Organizer

Permissions:

- Create tournaments.
- Configure tournament format.
- Invite teams.
- Approve team registrations.
- Create fixtures.
- Manage tournament schedules.
- Track results.
- Manage points tables.
- View tournament statistics.

## 2.11 Spectator

Permissions:

- View public village information.
- View public teams and player profiles.
- View live matches.
- View scorecards.
- View completed match history.
- View leaderboards.
- Share match links.

Spectators cannot modify official match information or scores.

---

# 3. Authentication and User Accounts

## 3.1 Login Requirements

The application must support secure authentication.

**Recommended MVP approach:**

- Primary login: Indian mobile number with OTP.
- Support international phone numbers where required.
- Email address can be collected as optional profile information.
- Email/password authentication can be introduced as an additional login method later.

Phone OTP is the recommended initial method because the primary audience is village cricket users in India.

The authentication implementation must support:

- OTP generation.
- OTP verification.
- OTP expiry.
- Resend OTP restrictions.
- Login session management.
- JWT access tokens.
- Refresh tokens.
- Logout.
- Account recovery.
- Rate limiting and abuse prevention.

During development, OTP can be printed to server logs. Production must use a properly configured SMS provider.

## 3.2 User Profile

A user profile should contain:

- Unique user ID.
- Full name.
- Mobile number.
- Email (optional).
- Profile image (optional).
- Account status.
- Created date.
- Last login date.

## 3.3 Account Security

- Never store OTPs in plain text.
- Hash sensitive credentials.
- Protect refresh tokens.
- Implement API authorization.
- Prevent unauthorized access to other users' information.
- Maintain authentication audit logs.

---

# 4. Village Registration and Unique Identity

This is one of the most important modules.

## 4.1 Who Can Register a Village?

Any authenticated user can register a village.

The user who successfully creates a new village becomes its initial Village Admin.

The system must not require a platform administrator to manually approve every genuine new village registration.

However, suspected duplicates, ownership disputes and suspicious registrations must support review by the Platform Super Admin.

## 4.2 Village Information

Capture the following information:

Required:

- Village name.
- State.
- District.
- Mandal/Taluk.

Recommended additional fields:

- Gram Panchayat.
- PIN code.
- GPS latitude.
- GPS longitude.
- Village description.
- Village profile image.
- Created by.
- Registration date.

GPS coordinates and additional location information should be optional where they cannot be reliably provided.

## 4.3 Unique Village Identity

Village identity must use a combination of:

1. Normalized village name.
2. State.
3. District.
4. Mandal/Taluk.
5. Geographic location, when available.

The system must prevent duplicate registrations of the same real-world village without blocking genuinely different villages with identical names.

### Example 1: Same village

Existing:

- Village: Rampur
- State: Telangana
- District: Nalgonda
- Mandal: Miryalaguda

New registration:

- Village: Rampur
- State: Telangana
- District: Nalgonda
- Mandal: Miryalaguda

Expected result:

- Do not create another village.
- Display the existing village details.
- Provide options to request membership or administrative access.

### Example 2: Different villages with the same name

Existing:

- Village: Rampur
- State: Telangana
- District: Nalgonda
- Mandal: Miryalaguda

New registration:

- Village: Rampur
- State: Andhra Pradesh
- District: Guntur
- Mandal: Another Mandal

Expected result:

- Allow registration as a separate village.

### Example 3: Similar spellings

Existing:

- Kothapalli

New registration:

- Kotapalli

If both are in the same mandal or nearby geographical area, display a possible duplicate warning.

Do not automatically block registration only because the names are similar.

Allow the user to confirm the location and submit the registration for review if necessary.

## 4.4 Duplicate Detection Strategy

Implement multiple levels of duplicate detection.

**Level 1: Exact normalized match**

Normalize names by:

- Trimming whitespace.
- Converting to a consistent case.
- Removing unnecessary punctuation.
- Standardizing common spacing differences.

Check village name together with state, district and mandal.

An exact match for the same administrative location should block duplicate creation.

**Level 2: Similar-name detection**

Detect possible spelling variations using a suitable fuzzy matching algorithm.

Examples:

- Kothapalli / Kotapalli.
- Rampur / Ramapuram.
- Different transliterations of the same local name.

A similar spelling must produce a warning, not an automatic duplicate decision.

**Level 3: Geographic matching**

If GPS coordinates are available, compare geographic proximity.

Nearby coordinates should be used as supporting evidence, not as the only basis for declaring two villages duplicates.

A geographical threshold must be configurable and validated against real village data before production.

**Level 4: Admin review**

If duplicate identity is uncertain:

- Show possible existing village details.
- Allow the user to review the result.
- Allow submission for manual review.
- Maintain the registration request history.
- Allow Platform Super Admin to resolve disputes.

## 4.5 Duplicate Registration User Experience

When a duplicate is detected, show:

- Existing village name.
- State.
- District.
- Mandal.
- Available public village details.
- Existing Village Admin display name, if permitted.
- Option to request membership.
- Option to request admin access or report an ownership issue.

Never expose private phone numbers or sensitive account information.

## 4.6 Village Membership

A user can:

- Join an existing village through a membership request.
- Be approved by a Village Admin.
- View their membership status.
- Leave a village, subject to ownership and administrative safeguards.

Village membership states:

- Pending.
- Approved.
- Rejected.
- Suspended.
- Left.

The system must prevent unauthorized users from changing village ownership.

---

# 5. Player Management

## 5.1 Shared Village Player Database

Every village must maintain a shared player database.

A player should be registered once and reused by multiple teams.

Example:

Village: Rampur

Players:

- Ravi.
- Suresh.
- Kiran.
- Ramesh.
- Mahesh.

The same player records can be selected by different Rampur teams.

## 5.2 Player Registration

A player can be added by:

- The player themselves.
- An authorized Village Admin.
- An authorized village member, subject to village rules.

The system must support duplicate-player detection.

Use verified account identity and available player details to identify possible duplicates.

Do not merge profiles automatically when identity is uncertain.

## 5.3 Player-Team Relationship

One player can belong to multiple teams.

The relationship between players and teams must be maintained separately.

Removing a player from a team must not delete the player's main profile or historical statistics.

## 5.4 Player Statistics

Maintain:

- Matches played.
- Innings.
- Runs.
- Batting average.
- Strike rate.
- Highest score.
- Fifties.
- Hundreds.
- Balls faced.
- Wickets.
- Overs bowled.
- Runs conceded.
- Bowling average.
- Economy rate.
- Best bowling figures.
- Catches.
- Run-outs.
- Stumpings.

Statistics must be derived from official match records.

---

# 6. Team Management

## 6.1 Team Creation

Any approved village member can create a team.

Team information:

- Team name.
- Team logo.
- Village.
- Team owner.
- Team captain.
- Description.
- Creation date.
- Active/inactive status.

## 6.2 Multiple Teams

One village can have multiple teams.

Example:

Rampur Warriors  
Rampur Kings  
Rampur Strikers

All three teams belong to the same village.

## 6.3 Team Players

Players must be selected from the village's shared player database, subject to configured membership rules.

A player may belong to more than one team.

The system must maintain:

- Team-player relationships.
- Joining date.
- Player status.
- Team-specific jersey number, if needed.
- Captain designation.

---

# 7. Match Management

## 7.1 Supported Match Types

The system must support two major scenarios.

### Scenario A: Same-Village Match

Example:

Rampur Warriors vs Rampur Kings.

Both teams belong to Rampur village.

### Scenario B: Inter-Village Match

Example:

Rampur Warriors vs Lakshmipur Challengers.

The teams belong to different villages.

Both scenarios must use the same match creation and scoring architecture.

## 7.2 Match Creation

A Match Organizer can create a match.

Required information:

- Match title.
- Team A.
- Team B.
- Match date.
- Venue.
- Number of overs.
- Match format.
- Match organizer.
- Scorer for Team A.
- Scorer for Team B.

Optional information:

- Tournament.
- Umpires.
- Match description.
- Match visibility.
- Custom cricket rules.

## 7.3 Match Formats

Support:

- 5 overs.
- 6 overs.
- 10 overs.
- 15 overs.
- 20 overs.
- Custom overs.

The platform must allow future expansion to additional cricket formats.

## 7.4 Team Selection

Each team can configure:

- Playing XI.
- Substitute players.
- Captain.
- Wicketkeeper.
- Match squad.

A player must be eligible for the team according to configured match rules.

## 7.5 Toss

Record:

- Toss winner.
- Decision: Bat or Bowl.
- First batting team.
- Second batting team.

The toss result determines the first innings.

## 7.6 Match Status

Support:

- Draft.
- Scheduled.
- Toss completed.
- Live.
- Innings break.
- Completed.
- Abandoned.
- Cancelled.
- Interrupted.

All match status transitions must be validated by the backend.

---

# 8. Scorer Assignment and Permission Management

This is a critical business rule and must be implemented correctly.

## 8.1 Scorer Assignment

Each team must select one scorer for the match.

Example:

Match: Rampur Warriors vs Rampur Kings.

- Rampur Warriors scorer: Ravi.
- Rampur Kings scorer: Suresh.

Both scorers are assigned before the match starts.

## 8.2 First Innings Permission

If Rampur Warriors win the toss and choose to bat:

- Ravi can enter official scores.
- Suresh can only view scores.
- All other users can only view scores.

## 8.3 Second Innings Permission

When the innings changes:

- Suresh becomes the authorized scorer.
- Ravi becomes read-only.
- All other users remain read-only.

## 8.4 Permission Rules

The backend must validate score-entry permission for every scoring request.

Never rely only on hiding or disabling frontend buttons.

The permission check must verify:

1. User identity.
2. Match identity.
3. Assigned scorer identity.
4. Current innings.
5. Current batting team.
6. Match status.
7. Scoring authorization.

Conceptual rule:

`Can score = User is assigned scorer for current batting team AND match is live AND innings is active.`

## 8.5 Single Official Scoring Source

Only one authorized scorer can submit official ball events at a time.

This prevents:

- Duplicate ball entries.
- Conflicting score updates.
- Multiple users recording different versions of the same delivery.

Use server-side transaction handling, event identifiers and idempotency protection.

## 8.6 Score Corrections

Scoring corrections must be supported.

However:

- Corrections must be restricted to authorized users.
- Every correction must be recorded.
- Previous values must remain available in the audit history.
- The system must record who made the correction and why.
- Recalculate the scorecard after a correction.

Never silently overwrite official scoring history.

---

# 9. Live Cricket Scoring Engine

## 9.1 Ball-by-Ball Scoring

The scoring engine must record individual delivery events.

Supported scoring events:

- Dot ball.
- 1 run.
- 2 runs.
- 3 runs.
- 4 runs.
- 5 runs, where applicable.
- 6 runs.
- Wide.
- No-ball.
- Bye.
- Leg-bye.
- Wicket.
- Run-out.
- Stumping.
- Caught.
- Bowled.
- LBW.
- Hit wicket.
- Retired hurt.
- Other configurable dismissal types.

## 9.2 Delivery Event Data

Each ball event should contain:

- Match ID.
- Innings ID.
- Event ID.
- Over number.
- Delivery sequence.
- Striker.
- Non-striker.
- Bowler.
- Runs off bat.
- Extras.
- Total runs.
- Wicket information.
- Dismissed player.
- Event type.
- Scorer ID.
- Timestamp.
- Correction reference, if applicable.

## 9.3 Cricket Rules

The scoring engine must support configurable rules for:

- Legal deliveries.
- Wides.
- No-balls.
- Byes.
- Leg-byes.
- Strike rotation.
- Over completion.
- Bowler changes.
- Wickets.
- Free hits, where configured.
- Target calculation.
- Innings completion.

Do not assume that every local tennis-ball cricket tournament follows identical rules.

Rules must be configurable at match level.

## 9.4 Score Calculation

Maintain:

- Total runs.
- Wickets.
- Overs.
- Legal balls.
- Extras.
- Run rate.
- Required run rate.
- Target.
- Remaining runs.
- Remaining balls.

Scorecards must be calculated from the ball-event records.

## 9.5 Innings Management

The system must support:

- First innings.
- Innings break.
- Second innings.
- Target calculation.
- Match result.
- Super Over as a future configurable extension.

Scorer permission must switch automatically when the active batting team changes.

---

# 10. Live Match Viewer

## 10.1 Spectator Screen

Display:

- Match title.
- Team names and logos.
- Current score.
- Wickets.
- Overs.
- Run rate.
- Target.
- Required run rate.
- Current striker.
- Non-striker.
- Current bowler.
- Recent ball events.
- Current innings.
- Match status.

## 10.2 Real-Time Updates

Use WebSockets or an equivalent real-time communication system.

When a scoring event is accepted:

1. Validate the scorer permission.
2. Save the ball event.
3. Recalculate the innings score.
4. Publish the updated match state.
5. Update connected viewers.

## 10.3 Reconnection

If a spectator loses internet connectivity:

- Allow reconnection.
- Retrieve the latest official match state.
- Continue receiving updates.
- Prevent duplicate display of events.

## 10.4 Match Sharing

Every public match must have a shareable link.

Users can share the match through:

- WhatsApp.
- Other messaging applications.
- Social media.
- Copy link.

Private matches must respect access restrictions.

---

# 11. Match History and Scorecards

Match history is a permanent and important product feature.

## 11.1 Match History

Maintain:

- Match ID.
- Teams.
- Villages.
- Date.
- Venue.
- Overs.
- Toss result.
- Innings scores.
- Winner.
- Result type.
- Player participation.
- Complete scorecard.

## 11.2 Search and Filters

Users must be able to search matches using:

- Village.
- Team.
- Player.
- Match date.
- Tournament.
- Match status.

## 11.3 Scorecard

The scorecard must contain:

**Batting:**

- Player.
- Runs.
- Balls.
- Fours.
- Sixes.
- Strike rate.
- Dismissal details.

**Bowling:**

- Bowler.
- Overs.
- Maidens, where applicable.
- Runs conceded.
- Wickets.
- Economy.

**Extras:**

- Wides.
- No-balls.
- Byes.
- Leg-byes.
- Penalty runs, where configured.

## 11.4 Long-Term Data Retention

Match history must remain accessible for months and years.

Completed matches must not be deleted during routine application updates.

Implement backups and data-retention policies.

---

# 12. Player Statistics and Leaderboards

## 12.1 Player Statistics

Maintain career and tournament statistics.

Batting:

- Total runs.
- Highest score.
- Average.
- Strike rate.
- Boundaries.
- Fifties.
- Hundreds.

Bowling:

- Total wickets.
- Economy.
- Average.
- Best figures.
- Overs bowled.

Fielding:

- Catches.
- Run-outs.
- Stumpings.

## 12.2 Leaderboards

Support:

- Top run scorers.
- Top wicket takers.
- Best batting average.
- Best strike rate.
- Best economy.
- Most sixes.
- Most fours.
- Best all-rounders.

## 12.3 Leaderboard Filters

Allow filtering by:

- Village.
- Team.
- Tournament.
- Season.
- Date range.

Define minimum qualification criteria before publishing rate-based rankings.

---

# 13. Tournament Management

Tournament functionality must be designed into the database and architecture from the beginning.

## 13.1 Tournament Creation

A Tournament Organizer can create:

- Tournament name.
- Logo.
- Description.
- Organizer.
- Venue.
- Start date.
- End date.
- Overs per match.
- Tournament format.
- Registration rules.
- Participating teams.

## 13.2 Tournament Formats

Support:

- Knockout.
- League.
- Round robin.
- Group stage.
- Semi-final.
- Final.

Additional formats can be introduced later.

## 13.3 Tournament Features

- Team registration.
- Team approval.
- Fixtures.
- Match results.
- Points table.
- Net run rate.
- Qualification rules.
- Tournament leaderboard.
- Tournament match history.

---

# 14. Notifications

The system should support:

- Village registration confirmation.
- Village membership approval.
- Team creation.
- Team invitation.
- Match scheduled.
- Match starting.
- Match result.
- Tournament invitation.
- Tournament schedule updates.

Android notifications should use Firebase Cloud Messaging or an equivalent supported notification service.

Users must be able to manage notification preferences.

---

# 15. Application Screens

## 15.1 Android Application

Required screens:

1. Splash screen.
2. Login.
3. OTP verification.
4. User profile.
5. Home dashboard.
6. Village registration.
7. Village search.
8. Village details.
9. Membership requests.
10. Village player list.
11. Player profile.
12. Create team.
13. Team details.
14. Team player selection.
15. Match creation.
16. Toss.
17. Match scorer assignment.
18. Live scoring.
19. Live score viewer.
20. Match scorecard.
21. Match history.
22. Player statistics.
23. Leaderboards.
24. Tournament dashboard.
25. Notifications.
26. Settings.

## 15.2 Web Application

The web application must support the same core business functionality.

It must provide responsive layouts for:

- Desktop.
- Laptop.
- Tablet.
- Mobile browser.

## 15.3 Platform Admin Dashboard

Provide:

- Platform overview.
- User management.
- Village management.
- Duplicate registration review.
- Village ownership dispute management.
- Match monitoring.
- Tournament monitoring.
- Audit logs.
- System settings.

---

# 16. Database Requirements

Use PostgreSQL as the primary relational database.

The schema must support all product phases without requiring major redesign.

Recommended entities:

## 16.1 Authentication and Users

- users
- user_sessions
- otp_verifications
- user_profiles

## 16.2 Villages

- villages
- village_admins
- village_members
- village_registration_requests
- village_duplicate_candidates

## 16.3 Players

- players
- player_user_links
- player_statistics
- player_memberships

## 16.4 Teams

- teams
- team_players
- team_memberships
- team_captains

## 16.5 Matches

- matches
- match_teams
- match_squads
- match_scorers
- match_officials
- match_tosses
- innings
- ball_events
- scorecard_snapshots
- match_results

## 16.6 Tournaments

- tournaments
- tournament_teams
- tournament_groups
- tournament_fixtures
- tournament_points

## 16.7 Platform

- roles
- permissions
- user_roles
- notifications
- audit_logs
- application_settings

Use UUID or another stable unique identifier for primary keys.

Add foreign keys, indexes, unique constraints and database transactions where appropriate.

Historical match records must remain linked to the original player, team and village identities even when profiles are updated later.

---

# 17. Backend API Requirements

Build REST APIs with clear versioning, such as `/api/v1`.

## 17.1 Authentication APIs

- POST `/auth/send-otp`
- POST `/auth/verify-otp`
- POST `/auth/refresh`
- POST `/auth/logout`
- GET `/auth/me`

## 17.2 Village APIs

- POST `/villages`
- GET `/villages`
- GET `/villages/:id`
- PATCH `/villages/:id`
- POST `/villages/:id/join`
- GET `/villages/:id/members`
- GET `/villages/:id/duplicate-check`
- POST `/villages/:id/admin-access-request`

## 17.3 Player APIs

- POST `/players`
- GET `/players`
- GET `/players/:id`
- PATCH `/players/:id`
- GET `/villages/:id/players`
- GET `/players/:id/statistics`

## 17.4 Team APIs

- POST `/teams`
- GET `/teams`
- GET `/teams/:id`
- PATCH `/teams/:id`
- POST `/teams/:id/players`
- DELETE `/teams/:id/players/:playerId`

## 17.5 Match APIs

- POST `/matches`
- GET `/matches`
- GET `/matches/:id`
- PATCH `/matches/:id`
- POST `/matches/:id/toss`
- POST `/matches/:id/scorers`
- POST `/matches/:id/playing-xi`
- POST `/matches/:id/start`
- POST `/matches/:id/innings-transition`
- POST `/matches/:id/complete`

## 17.6 Scoring APIs

- POST `/matches/:id/innings/:inningsId/balls`
- GET `/matches/:id/score`
- GET `/matches/:id/scorecard`
- POST `/matches/:id/balls/:eventId/corrections`

Every scoring endpoint must enforce server-side scorer authorization.

## 17.7 Tournament APIs

- POST `/tournaments`
- GET `/tournaments`
- GET `/tournaments/:id`
- POST `/tournaments/:id/teams`
- POST `/tournaments/:id/fixtures`
- GET `/tournaments/:id/points-table`

## 17.8 Statistics APIs

- GET `/leaderboards`
- GET `/players/:id/statistics`
- GET `/teams/:id/statistics`
- GET `/villages/:id/statistics`

The API list is an initial contract outline. Final request and response schemas must be documented using OpenAPI/Swagger.

---

# 18. Real-Time Architecture

Use WebSockets or Socket.IO for live scoring updates.

Expected event examples:

- match.started
- match.score.updated
- match.wicket.updated
- match.over.completed
- match.innings.changed
- match.completed

Only the backend can publish official match state.

The frontend must never directly update the official score without server validation.

Use Redis where needed for scaling real-time connections and caching.

---

# 19. Technology Stack

Recommended architecture:

## Android

- Flutter.
- Dart.
- Material Design.

## Web

- Next.js.
- React.
- TypeScript.

## Backend

- Node.js.
- NestJS.
- TypeScript.
- REST APIs.
- WebSockets/Socket.IO.

## Database

- PostgreSQL.

## Caching and Real-Time Infrastructure

- Redis when required.

## Notifications

- Firebase Cloud Messaging.

## Storage

- Cloud object storage for profile images, team logos and village images.

## Testing

- Backend: Jest.
- Web: Playwright.
- Android: Flutter testing framework.
- API: integration and contract testing.

## Deployment

- Docker.
- CI/CD using GitHub Actions or equivalent.
- Managed database.
- Secure production hosting.
- Automated backups.

These technologies are recommendations. The architecture may be refined by the coding agent, but changes must preserve all business requirements.

---

# 20. Security and Data Integrity

The application must implement:

- Role-based access control.
- Server-side authorization.
- Secure OTP handling.
- JWT access and refresh tokens.
- Input validation.
- API rate limiting.
- Secure file uploads.
- Audit logging.
- Database transaction handling.
- Duplicate request protection.
- Match scoring idempotency.
- Data backup and recovery.
- Privacy controls.

Important operations must be auditable.

Examples:

- Village registration.
- Village admin changes.
- Player updates.
- Team changes.
- Scorer assignment.
- Ball scoring.
- Score correction.
- Match completion.
- Tournament result updates.

---

# 21. Non-Functional Requirements

## Performance

- Common application screens should load quickly.
- Match score updates should reach connected viewers with low latency.
- Search should support increasing village, player and match records.
- Database indexes must be used for frequently searched fields.

## Reliability

- Official scores must not be lost.
- Duplicate scoring submissions must be prevented.
- Completed matches must retain their history.
- Reconnection must retrieve the latest official match state.

## Scalability

The architecture must support:

- Multiple villages.
- Multiple teams per village.
- Multiple simultaneous matches.
- Large spectator audiences.
- Growing player databases.
- Long-term match history.

## Accessibility and Usability

- Simple interfaces for non-technical users.
- Mobile-first layouts.
- Clear buttons and scoring controls.
- Readable scoreboards.
- Appropriate validation and error messages.

---

# 22. Eight-Phase Development Roadmap

The development must follow the sequence below.

## Phase 1: Foundation and Village Management

Implement:

- Project structure.
- Backend setup.
- Database setup.
- Authentication.
- User profiles.
- Role and permission foundation.
- Village registration.
- Unique village identity.
- Duplicate detection.
- Village details.
- Village membership requests.
- Village Admin functionality.
- Platform Admin foundation.

Deliverables:

- Working backend APIs.
- Database migrations.
- Android authentication and village screens.
- Web authentication and village screens.
- Unit and integration tests.
- API documentation.

Acceptance criteria:

1. A new user can register and log in.
2. Any authenticated user can register a genuine new village.
3. The village creator becomes the initial Village Admin.
4. A duplicate village cannot be created for the same location.
5. A genuinely different village with the same name can be registered.
6. Similar spellings generate warnings rather than automatic rejection.
7. Existing village information is displayed when a duplicate is detected.
8. Users can request membership in an existing village.
9. Unauthorized users cannot edit village information.
10. Platform Admin can review duplicate and ownership disputes.

## Phase 2: Player and Team Management

Implement:

- Player registration.
- Shared village player database.
- Player profiles.
- Duplicate-player detection.
- Team creation.
- Team ownership.
- Team captain.
- Team-player management.
- Multiple teams per village.
- Multiple-team membership for players.

Acceptance criteria:

1. Village members can create teams.
2. Teams can select players from their village database.
3. A player can belong to multiple teams.
4. Player history is preserved after leaving a team.
5. Duplicate player profiles are controlled.

## Phase 3: Match Creation and Setup

Implement:

- Match creation.
- Same-village matches.
- Inter-village matches.
- Match scheduling.
- Team selection.
- Playing XI.
- Toss.
- Overs configuration.
- Match rules.
- Scorer assignment.
- Umpire assignment.
- Match status management.

Acceptance criteria:

1. Two teams from the same village can play a match.
2. Two teams from different villages can play a match.
3. Each team can assign one scorer.
4. Toss information is recorded.
5. Match setup is validated before starting.

## Phase 4: Live Scoring Engine

Implement:

- Ball-by-ball scoring.
- Runs and extras.
- Wickets.
- Strike rotation.
- Over completion.
- Innings transition.
- Scorer permission switching.
- Score corrections.
- Audit logs.
- Scorecard calculations.

Acceptance criteria:

1. Only the current batting team's assigned scorer can enter official scores.
2. The non-batting team's scorer has read-only access.
3. Scoring permission changes automatically when innings changes.
4. Duplicate ball submissions are prevented.
5. Score corrections are recorded in audit history.
6. Score calculations follow configured match rules.

## Phase 5: Live Match Viewer

Implement:

- Live scoreboard.
- Real-time updates.
- Match sharing.
- Spectator view.
- Reconnection.
- Match status display.
- Live scorecard.

Acceptance criteria:

1. Spectators can view live scores.
2. Score updates appear without manual page refresh.
3. Reconnected users receive the latest score.
4. Spectators cannot modify official scores.

## Phase 6: Match History and Statistics

Implement:

- Completed match history.
- Full scorecards.
- Player statistics.
- Team statistics.
- Village statistics.
- Match search.
- Filters.
- Leaderboards.

Acceptance criteria:

1. Completed matches remain accessible.
2. Match history can be searched.
3. Player statistics are calculated from official match records.
4. Corrections are reflected in recalculated statistics.
5. Historical data remains linked correctly.

## Phase 7: Tournament Management

Implement:

- Tournament creation.
- Team registration.
- Fixtures.
- Tournament formats.
- Points table.
- Results.
- Tournament leaderboards.
- Tournament history.

Acceptance criteria:

1. Organizers can create tournaments.
2. Teams can register.
3. Fixtures can be generated or managed.
4. Results update tournament standings.
5. Tournament statistics are available.

## Phase 8: Production Readiness and Launch

Implement:

- Security review.
- Performance testing.
- Database optimization.
- Backup and recovery.
- Production deployment.
- Android release build.
- Play Store assets.
- Privacy policy.
- Monitoring.
- Error reporting.
- User acceptance testing.

Acceptance criteria:

1. Production backend is deployed securely.
2. Website is available publicly.
3. Android application builds successfully as an AAB.
4. Critical workflows pass end-to-end tests.
5. Data backup and recovery are verified.
6. Google Play requirements are completed.
7. Application is ready for production release.

---

# 23. Testing Requirements

The following scenarios must be tested.

## Village Testing

- New village registration.
- Duplicate village registration.
- Same village name in different districts.
- Same village name in different states.
- Similar spelling detection.
- GPS-based duplicate warning.
- Membership request.
- Admin ownership dispute.

## Player and Team Testing

- Player registration.
- Duplicate player detection.
- Multiple teams in one village.
- One player in multiple teams.
- Player removal without deleting historical data.

## Match Testing

- Same-village match.
- Inter-village match.
- Toss.
- Team selection.
- Scorer assignment.
- Match start.
- Innings change.
- Match completion.

## Scoring Testing

- Authorized scorer can score.
- Unauthorized scorer cannot score.
- Non-batting scorer is read-only.
- Scorer permission switches after innings change.
- Duplicate event submission.
- Score correction.
- Concurrent requests.
- Reconnection.
- Correct scorecard calculations.

## History Testing

- Completed match persistence.
- Match search.
- Player statistics.
- Team statistics.
- Tournament statistics.

---

# 24. Project Structure

Recommended monorepo:

```text
mana-village-cricket/
│
├── apps/
│   ├── android/
│   ├── web/
│   └── admin-dashboard/
│
├── services/
│   └── backend/
│
├── packages/
│   ├── api-contracts/
│   ├── shared-types/
│   └── common-utils/
│
├── database/
│   ├── migrations/
│   └── seeds/
│
├── docs/
│   ├── architecture/
│   ├── api/
│   └── deployment/
│
├── infrastructure/
│
├── tests/
│
├── PROJECT_REQUIREMENTS.md
├── README.md
└── docker-compose.yml
```

The exact folder structure may be adjusted if the coding agent has a better maintainable architecture.

---

# 25. Development Rules for AI Coding Agents

The AI coding agent must follow these rules.

1. Read this entire `PROJECT_REQUIREMENTS.md` before writing code.
2. Inspect the existing repository before creating or changing files.
3. Do not assume that a file or feature exists without checking.
4. Prepare the system architecture before implementation.
5. Prepare the database schema for all eight phases.
6. Design role permissions from the beginning.
7. Implement business logic in the backend.
8. Never rely only on frontend permission checks.
9. Use migrations for database changes.
10. Write unit and integration tests.
11. Maintain API documentation.
12. Use environment variables for secrets and configuration.
13. Do not hardcode production credentials.
14. Preserve existing data during migrations.
15. Keep code modular and maintainable.
16. Do not implement all phases at once.
17. Complete one phase, run tests and report results.
18. Do not move to the next phase without approval.
19. If a business requirement is unclear, ask before implementing it.
20. Do not silently change an agreed business rule.

---

# 26. Initial Coding Agent Instruction

After saving this document as `PROJECT_REQUIREMENTS.md`, provide the following instruction to the AI coding agent:

**START WITH PHASE 1 ONLY.**

First, read the complete `PROJECT_REQUIREMENTS.md`.

Then:

1. Inspect the current repository.
2. Explain the proposed architecture.
3. Design the database schema considering all eight phases.
4. Define user roles and permission relationships.
5. Define Phase 1 API contracts.
6. Explain the village identity and duplicate detection algorithm.
7. Explain authentication and security implementation.
8. Prepare a Phase 1 development plan.

After architecture review, implement Phase 1:

- Authentication.
- User profiles.
- Role foundation.
- Village registration.
- Unique village identity.
- Duplicate detection.
- Village membership.
- Village Admin.
- Platform Admin foundation.
- Android screens.
- Web screens.
- Backend APIs.
- Database migrations.
- Tests.

Do not implement Phase 2 until Phase 1 is complete, tested and approved.

At the end of Phase 1, provide:

- Completed features.
- Files created or modified.
- Database schema and migrations.
- APIs implemented.
- Screens completed.
- Test results.
- Known issues.
- Setup and run instructions.
- Remaining work.

Wait for explicit approval before starting Phase 2.

---

# 27. Final Product Acceptance Criteria

The product is considered ready for its initial production launch when:

- Users can register and log in.
- Villages have unique identities.
- Duplicate village registrations are controlled.
- Village members can manage players.
- Multiple teams can exist in a village.
- Same-village matches are supported.
- Inter-village matches are supported.
- Scorer permissions work correctly.
- Live scoring works reliably.
- Spectators can view live matches.
- Completed match history is preserved.
- Player and team statistics are available.
- Tournaments can be managed.
- Android and Web applications work with the same backend.
- Security, testing, backup and deployment requirements are satisfied.

---

# END OF PROJECT REQUIREMENTS