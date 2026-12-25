/**
 * API contract types for Mana Village Cricket REST API v1 (Phase 1).
 * Source of truth is the NestJS backend; see docs/api/openapi.json.
 */

export type ISODate = string;

export interface ApiErrorBody {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
  path?: string;
  timestamp?: ISODate;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

// ---------- Auth & users ----------
export type UserStatus = 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';

export interface UserDto {
  id: string;
  phone: string;
  fullName: string | null;
  email: string | null;
  profileImageUrl: string | null;
  status: UserStatus;
  profileComplete: boolean;
  /** Has set a login PIN (logs in with mobile number + PIN; OTP only for sign-up and a forgotten PIN) */
  pinSet: boolean;
  createdAt: ISODate;
  lastLoginAt: ISODate | null;
}

export interface MeResponse {
  user: UserDto;
  platformRoles: string[];
  permissions: string[];
  isPlatformAdmin: boolean;
}

export interface SendOtpResponse {
  phone: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  devOtp?: string;
}

export interface VerifyOtpResponse {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: ISODate;
  isNewUser: boolean;
  user: UserDto;
}

export interface SessionDto {
  id: string;
  deviceName: string | null;
  userAgent: string | null;
  createdAt: ISODate;
  lastUsedAt: ISODate;
  current: boolean;
}

// ---------- Villages ----------
export type VillageStatus = 'PENDING_REVIEW' | 'ACTIVE' | 'SUSPENDED' | 'REJECTED_DUPLICATE';
export type MembershipStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'LEFT';
export type VillageAdminRole = 'OWNER' | 'ADMIN';
export type AccessRequestType = 'ADMIN_ACCESS' | 'OWNERSHIP_DISPUTE';
export type AccessRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface StateRef {
  code: string;
  name: string;
  type: 'STATE' | 'UT';
}

/** A district or a mandal / taluk / tehsil from the Local Government Directory (LGD). */
export interface AdminAreaRef {
  code: number;
  name: string;
}

export interface VillageSummary {
  id: string;
  name: string;
  stateCode: string;
  stateName: string;
  /** LGD codes; null only for villages registered before the official lists were introduced. */
  districtCode: number | null;
  district: string;
  mandalCode: number | null;
  mandal: string;
  gramPanchayat: string | null;
  pinCode: string | null;
  status: VillageStatus;
  createdAt: ISODate;
  memberCount?: number;
}

export interface VillageDetail extends VillageSummary {
  latitude: number | null;
  longitude: number | null;
  description: string | null;
  imageUrl: string | null;
  statusReason: string | null;
  duplicateOfVillageId: string | null;
  updatedAt: ISODate;
  memberCount: number;
  teamCount: number;
  playerCount: number;
  /** Village rule: approved members may add other players, not only themselves. */
  membersCanAddPlayers: boolean;
  admins: Array<{ userId: string; displayName: string; role: VillageAdminRole }>;
  viewer: {
    membershipId: string | null;
    membershipStatus: MembershipStatus | null;
    adminRole: VillageAdminRole | null;
    canManage: boolean;
    isPlatformAdmin: boolean;
    accessRequests: Array<{ id: string; type: AccessRequestType; status: AccessRequestStatus; createdAt: ISODate }>;
  } | null;
}

export interface VillageInput {
  name: string;
  stateCode: string;
  /** From GET /reference/states/{stateCode}/districts */
  districtCode: number;
  /** From GET /reference/districts/{districtCode}/mandals */
  mandalCode: number;
  gramPanchayat?: string | null;
  pinCode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  description?: string | null;
  imageUrl?: string | null;
  confirmNotDuplicate?: boolean;
}

export type CandidateReason = 'SAME_MANDAL' | 'NEARBY_GPS' | 'SIMILAR_NAME' | 'PHONETIC_MATCH';

export interface DuplicateCandidate {
  village: Omit<VillageSummary, 'createdAt' | 'memberCount'>;
  score: number;
  reasons: CandidateReason[];
  distanceKm: number | null;
}

export interface ExistingVillage extends VillageSummary {
  description: string | null;
  ownerDisplayName: string | null;
  memberCount: number;
}

export interface DuplicateCheckResponse {
  result: 'EXACT_DUPLICATE' | 'POSSIBLE_DUPLICATE' | 'NO_MATCH';
  existingVillage: ExistingVillage | null;
  candidates: DuplicateCandidate[];
}

export interface RegisterVillageResponse {
  village: VillageDetail;
  outcome: 'CREATED' | 'SUBMITTED_FOR_REVIEW';
  candidates: DuplicateCandidate[];
}

/** details of a 409 VILLAGE_EXACT_DUPLICATE */
export interface ExactDuplicateDetails {
  registrationRequestId: string;
  existingVillage: ExistingVillage;
  actions: Array<'REQUEST_MEMBERSHIP' | 'REQUEST_ADMIN_ACCESS' | 'REPORT_OWNERSHIP_ISSUE'>;
}

/** details of a 409 VILLAGE_POSSIBLE_DUPLICATE */
export interface PossibleDuplicateDetails {
  registrationRequestId: string;
  candidates: DuplicateCandidate[];
}

export interface MyVillage {
  village: Pick<VillageSummary, 'id' | 'name' | 'stateCode' | 'stateName' | 'district' | 'mandal' | 'status'>;
  membershipId: string | null;
  membershipStatus: MembershipStatus | null;
  requestedAt: ISODate | null;
  adminRole: VillageAdminRole | null;
}

export interface MemberDto {
  membershipId: string;
  user: { id: string; displayName: string };
  status: MembershipStatus;
  adminRole: VillageAdminRole | null;
  requestedAt: ISODate;
  decidedAt: ISODate | null;
  requestMessage?: string | null;
  decisionNote?: string | null;
  /** Their player profile in this village, if they have one (member lists). */
  playerId?: string | null;
}

export interface VillageAdminDto {
  userId: string;
  displayName: string;
  role: VillageAdminRole;
  grantedAt: ISODate;
}

export interface AccessRequestDto {
  id: string;
  villageId: string;
  type: AccessRequestType;
  status: AccessRequestStatus;
  resolution: 'GRANTED_ADMIN' | 'TRANSFERRED_OWNERSHIP' | null;
  reason: string;
  requester: { id: string; displayName: string };
  decidedAt: ISODate | null;
  decisionNote: string | null;
  createdAt: ISODate;
  village?: VillageSummary;
  currentOwnerDisplayName?: string | null;
}

// ---------- Platform admin ----------
export interface AdminOverview {
  users: { total: number; active: number; suspended: number; newLast7Days: number };
  villages: Partial<Record<VillageStatus, number>>;
  queues: {
    pendingVillageReviews: number;
    openOwnershipDisputes: number;
    pendingAdminAccessRequests: number;
    blockedDuplicatesLast7Days: number;
    villagesRegisteredLast7Days: number;
  };
}

export interface AdminUserDto {
  id: string;
  phoneMasked: string;
  fullName: string | null;
  email: string | null;
  status: UserStatus;
  roles: string[];
  createdAt: ISODate;
  lastLoginAt: ISODate | null;
  /** Names of the villages they own, administer or belong to (in the admin user list). */
  villages?: string[];
}

export interface VillageReviewItem {
  village: VillageDetail;
  registeredBy: { id: string; displayName: string };
  candidates: Array<{
    id: string;
    village: VillageSummary;
    score: number;
    reasons: string[];
    distanceKm: number | null;
    status: 'OPEN' | 'CONFIRMED_DUPLICATE' | 'NOT_DUPLICATE';
  }>;
}

export interface AuditLogDto {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actor: { id: string; displayName: string } | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  createdAt: ISODate;
}

export interface SettingDto {
  key: string;
  value: unknown;
  description: string;
  updatedBy: string | null;
  updatedAt: ISODate;
}

/** GET /stats (public) */
export interface PlatformStats {
  villages: number;
  teams: number;
  players: number;
}

// ---------- Phase 2: players and teams ----------

export type PlayerRole = 'BATTER' | 'BOWLER' | 'ALL_ROUNDER' | 'WICKET_KEEPER';
export type BattingStyle = 'RIGHT_HAND' | 'LEFT_HAND';
export type BowlingStyle =
  | 'RIGHT_ARM_FAST'
  | 'RIGHT_ARM_MEDIUM'
  | 'RIGHT_ARM_OFF_SPIN'
  | 'RIGHT_ARM_LEG_SPIN'
  | 'LEFT_ARM_FAST'
  | 'LEFT_ARM_MEDIUM'
  | 'LEFT_ARM_ORTHODOX'
  | 'LEFT_ARM_WRIST_SPIN';
export type ActiveStatus = 'ACTIVE' | 'INACTIVE';

export interface PlayerSummary {
  id: string;
  villageId: string;
  displayName: string;
  primaryRole: PlayerRole;
  battingStyle: BattingStyle | null;
  /** null = does not bowl */
  bowlingStyle: BowlingStyle | null;
  jerseyNumber: number | null;
  photoUrl: string | null;
  status: ActiveStatus;
  /** Linked to a user account (the player's own) */
  isLinked: boolean;
  createdAt: ISODate;
}

/** Item of GET /villages/:id/players, GET /players, GET /users/me/players */
export interface PlayerListItem extends PlayerSummary {
  teams: Array<{ id: string; name: string }>;
  village?: { id: string; name: string; mandal: string; district: string };
}

export interface PlayerDetail extends PlayerSummary {
  village: VillageSummary;
  linkedUser: { id: string; displayName: string } | null;
  /** Only for village admins and the player themselves */
  dateOfBirth?: string | null;
  teams: Array<{
    teamId: string;
    teamName: string;
    teamStatus: ActiveStatus;
    jerseyNumber: number | null;
    joinedAt: ISODate;
    leftAt: ISODate | null;
    isCaptain: boolean;
  }>;
  viewer: { canEdit: boolean; canManage: boolean; isSelf: boolean } | null;
}

export interface PlayerInput {
  displayName?: string;
  self?: boolean;
  primaryRole?: PlayerRole;
  battingStyle?: BattingStyle | null;
  bowlingStyle?: BowlingStyle | null;
  jerseyNumber?: number | null;
  dateOfBirth?: string | null;
  confirmNotDuplicate?: boolean;
}

export interface PlayerDuplicateCandidate {
  player: { id: string; displayName: string; primaryRole: PlayerRole; status: ActiveStatus; isLinked: boolean };
  score: number;
  reasons: Array<'SAME_NAME' | 'PHONETIC_MATCH' | 'SIMILAR_NAME' | 'SAME_DATE_OF_BIRTH'>;
}

export interface TeamSummary {
  id: string;
  villageId: string;
  villageName: string;
  villagePlace: { mandal: string; district: string; stateCode: string };
  name: string;
  description: string | null;
  logoUrl: string | null;
  status: ActiveStatus;
  owner: { userId: string; displayName: string };
  captain: { playerId: string; displayName: string } | null;
  playerCount: number;
  createdAt: ISODate;
  /** Only in GET /users/me/teams */
  isOwner?: boolean;
}

export interface SquadPlayer extends PlayerSummary {
  joinedAt: ISODate;
  leftAt: ISODate | null;
  isCaptain: boolean;
}

export interface TeamDetail extends TeamSummary {
  village: VillageSummary;
  players: SquadPlayer[];
  formerPlayers: SquadPlayer[];
  viewer: { canManage: boolean; isOwner: boolean } | null;
}

// ---------- Phase 3: matches and notifications ----------

export type MatchStatus = 'DRAFT' | 'SCHEDULED' | 'TOSS_COMPLETED' | 'LIVE' | 'INNINGS_BREAK' | 'COMPLETED' | 'ABANDONED' | 'CANCELLED' | 'INTERRUPTED';
export type MatchType = 'SAME_VILLAGE' | 'INTER_VILLAGE';
export type MatchSide = 'A' | 'B';
export type InvitationStatus = 'ACCEPTED' | 'PENDING' | 'DECLINED' | 'EXPIRED';
export type OfficialRole = 'UMPIRE' | 'THIRD_UMPIRE' | 'REFEREE';

/** Match-level cricket rules (PRD §9.3). */
export interface MatchRules {
  wideRuns: number;
  noBallRuns: number;
  wideIsReball: boolean;
  noBallIsReball: boolean;
  freeHitOnNoBall: boolean;
  /** null = no limit */
  maxOversPerBowler: number | null;
  lastManStands: boolean;
}

export interface MatchInput {
  teamAId: string;
  teamBId: string;
  scheduledAt: ISODate;
  venue: string;
  overs: number;
  title?: string;
  description?: string | null;
  ballsPerOver?: number;
  playersPerSide?: number;
  maxGuestsPerTeam?: number;
  rules?: Partial<MatchRules>;
  visibility?: 'PUBLIC' | 'PRIVATE';
}

export interface MatchSummary {
  id: string;
  title: string;
  matchType: MatchType;
  status: MatchStatus;
  statusReason: string | null;
  scheduledAt: ISODate;
  venue: string;
  overs: number;
  teams: Array<{ side: MatchSide; teamId: string; teamName: string; villageId: string; villageName: string; invitationStatus: InvitationStatus }>;
  toss: { wonBy: MatchSide; decision: 'BAT' | 'BOWL' } | null;
  /** You manage the invited team and it has not answered yet */
  awaitingMyResponse: boolean;
  /** Innings totals so far (Phase 4) */
  scores: Array<{ side: MatchSide; runs: number; wickets: number; overs: string }>;
  resultSummary: string | null;
}

export interface MatchSquadEntry {
  playerId: string;
  displayName: string;
  primaryRole: PlayerRole;
  jerseyNumber: number | null;
  isGuest: boolean;
  /** Set for guests from another village */
  guestVillageName: string | null;
  battingOrder: number | null;
}

export interface MatchTeamDetail {
  side: MatchSide;
  teamId: string;
  teamName: string;
  villageId: string;
  villageName: string;
  invitation: { status: InvitationStatus; expiresAt: ISODate | null; respondedAt: ISODate | null; note: string | null };
  captainPlayerId: string | null;
  wicketKeeperPlayerId: string | null;
  playing: MatchSquadEntry[];
  substitutes: MatchSquadEntry[];
  scorer: { userId: string; displayName: string } | null;
}

export interface ReadinessProblem {
  code: 'OPPONENT_NOT_ACCEPTED' | 'SQUAD_INCOMPLETE' | 'TOO_MANY_GUESTS' | 'CAPTAIN_MISSING' | 'KEEPER_MISSING' | 'SCORER_MISSING' | 'TOSS_MISSING';
  side?: MatchSide;
  stage: 'TOSS' | 'START';
  message: string;
}

export interface MatchViewer {
  isOrganizer: boolean;
  /** Edit details, record the toss, start, cancel/abandon/interrupt */
  canControl: boolean;
  canManageSides: MatchSide[];
  canRespond: boolean;
  scorerForSides: MatchSide[];
}

export interface MatchDetail extends Omit<MatchSummary, 'teams' | 'toss' | 'awaitingMyResponse' | 'scores' | 'resultSummary'> {
  description: string | null;
  ballsPerOver: number;
  playersPerSide: number;
  maxGuestsPerTeam: number;
  rules: MatchRules;
  visibility: 'PUBLIC' | 'PRIVATE';
  shareSlug: string;
  startedAt: ISODate | null;
  createdAt: ISODate;
  organizer: { userId: string; displayName: string };
  teams: [MatchTeamDetail, MatchTeamDetail];
  toss: { wonBy: MatchSide; decision: 'BAT' | 'BOWL'; battingFirst: MatchSide; recordedAt: ISODate } | null;
  officials: Array<{ role: OfficialRole; displayName: string; userId: string | null }>;
  readiness: { canToss: boolean; canStart: boolean; problems: ReadinessProblem[] };
  viewer: MatchViewer | null;
}

export interface EligiblePlayer {
  playerId: string;
  displayName: string;
  primaryRole: PlayerRole;
  jerseyNumber: number | null;
  isGuest: boolean;
  villageName: string;
  inOtherSquad: boolean;
}

export interface NotificationDto {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  entityType: string | null;
  entityId: string | null;
  read: boolean;
  createdAt: ISODate;
}

// ---------- Phase 4: live scoring ----------

export type ExtraType = 'NONE' | 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';
export type WicketKind = 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED' | 'HIT_WICKET' | 'OBSTRUCTING_THE_FIELD' | 'HIT_BALL_TWICE';

export interface BallView {
  id: string;
  seq: number;
  over: number;
  ballInOver: number;
  /** e.g. "4", "Wd", "Nb+4", "2lb", "W", "1+W", "Ret hurt" */
  label: string;
  runs: number;
  isLegal: boolean;
  isWicket: boolean;
  freeHit: boolean;
  bowlerId: string | null;
  strikerId: string | null;
  corrected: boolean;
  bowlerName?: string | null;
  strikerName?: string | null;
}

export interface LiveBatter {
  playerId: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
}

export interface LiveInnings {
  inningsId: string;
  number: 1 | 2;
  battingSide: MatchSide;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  runs: number;
  wickets: number;
  overs: string;
  legalBalls: number;
  target: number | null;
  runRate: number;
  requiredRunRate: number | null;
  runsNeeded: number | null;
  ballsRemaining: number;
  freeHitNext: boolean;
  needs: { openers: boolean; newBatter: boolean; newBowler: boolean };
  striker: LiveBatter | null;
  nonStriker: LiveBatter | null;
  bowler: { playerId: string; name: string; overs: string; maidens: number; runs: number; wickets: number } | null;
  /** The current over is in progress, so the bowler is fixed */
  bowlerContinuing: boolean;
  previousOverBowlerId: string | null;
  recentBalls: BallView[];
  /** Send as expectedSeq / undo's expectedSeq */
  lastSeq: number;
}

export interface MatchResult {
  resultType: 'WIN' | 'TIE' | 'NO_RESULT';
  winnerSide: MatchSide | null;
  margin: number | null;
  marginType: 'RUNS' | 'WICKETS' | null;
  summary: string;
}

/** GET /matches/:id/score */
export interface ScoreState {
  matchId: string;
  status: MatchStatus;
  statusReason: string | null;
  innings: Array<{ id: string; number: 1 | 2; battingSide: MatchSide; status: LiveInnings['status']; runs: number; wickets: number; overs: string; target: number | null; endReason: string | null }>;
  live: LiveInnings | null;
  result: MatchResult | null;
  viewer: { canScore: boolean; canCorrect: boolean; canControl: boolean; scorerForSides: MatchSide[] } | null;
  /** Only for the scorer who can score now */
  scoring: {
    rules: MatchRules & { overs: number; ballsPerOver: number; playersPerSide: number };
    batting: Array<{ playerId: string; name: string; status: 'BATTING' | 'OUT' | 'RETIRED_HURT' | 'YET_TO_BAT' }>;
    bowlers: Array<{ playerId: string; name: string; overs: string; runs: number; wickets: number; canBowl: boolean; reason: string | null }>;
    fielders: Array<{ playerId: string; name: string; substitute: boolean }>;
  } | null;
}

export interface DeliveryInput {
  clientEventId: string;
  expectedSeq?: number;
  strikerId: string;
  nonStrikerId: string | null;
  bowlerId: string;
  runsBat: number;
  extraType: ExtraType;
  extraRuns: number;
  wicket?: { kind: WicketKind; dismissedPlayerId: string; fielderId?: string | null } | null;
}

/** GET /matches/:id/scorecard */
export interface Scorecard {
  matchId: string;
  status: MatchStatus;
  result: { summary: string; resultType: MatchResult['resultType'] } | null;
  innings: Array<{
    id: string;
    number: 1 | 2;
    battingSide: MatchSide;
    battingTeamName: string;
    status: LiveInnings['status'];
    endReason: string | null;
    target: number | null;
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
    extras: { wides: number; noBalls: number; byes: number; legByes: number; total: number };
    batting: Array<{ playerId: string; name: string; dismissal: string; out: boolean; runs: number; balls: number; fours: number; sixes: number; strikeRate: number | null }>;
    didNotBat: Array<{ playerId: string; name: string }>;
    bowling: Array<{ playerId: string; name: string; overs: string; maidens: number; runs: number; wickets: number; economy: number | null; wides: number; noBalls: number }>;
    fallOfWickets: Array<{ wicket: number; runs: number; overs: string; playerId: string; name: string }>;
    balls: BallView[];
    corrections: Array<{ action: 'UNDO' | 'CORRECT'; seq: number; reason: string | null; by: string; at: ISODate }>;
  }>;
}

// ---- Phase 5: live viewer ----

/** POST /matches/:id/live-ticket: lets the holder join the match on the /live Socket.IO namespace for 5 minutes. */
export interface LiveTicket {
  matchId: string;
  ticket: string;
  expiresAt: ISODate;
}

/** Socket.IO "match:update": something about the match changed; refetch what you show. Carries no score. */
export interface MatchUpdate {
  matchId: string;
  /** e.g. ball, retire, undo, correct, close, toss, start, status, update, respond, squad, assignScorer */
  reason: string;
  at: ISODate;
}

// ---- Phase 6: history and statistics ----
// Only COMPLETED, PUBLIC matches count. Averages and rates are null when undefined.

export interface StatsFilter {
  villageId?: string;
  teamId?: string;
  /** Calendar year (India time) */
  season?: number;
  /** YYYY-MM-DD, inclusive */
  from?: string;
  to?: string;
}

export interface BattingFigures {
  innings: number;
  notOuts: number;
  runs: number;
  balls: number;
  average: number | null;
  strikeRate: number | null;
  fours: number;
  sixes: number;
  fifties: number;
  hundreds: number;
}

export interface BowlingFigures {
  innings: number;
  balls: number;
  overs: string;
  runs: number;
  wickets: number;
  maidens: number;
  average: number | null;
  economy: number | null;
  strikeRate: number | null;
}

export interface FieldingFigures {
  catches: number;
  runOuts: number;
  stumpings: number;
}

export interface PlayerMatchPerformance {
  matchId: string;
  title: string;
  scheduledAt: ISODate;
  teamName: string;
  opponentName: string;
  result: string | null;
  outcome: 'W' | 'L' | 'T' | 'NR';
  batted: boolean;
  runs: number;
  balls: number;
  notOut: boolean;
  dismissal: string | null;
  bowlBalls: number;
  bowlOvers: string;
  bowlRuns: number;
  wickets: number;
  catches: number;
  runOuts: number;
  stumpings: number;
}

/** GET /players/:id/stats */
export interface PlayerStats {
  player: { id: string; displayName: string; villageId: string; villageName: string; status: string };
  matches: number;
  batting: BattingFigures;
  bowling: BowlingFigures;
  fielding: FieldingFigures;
  best: {
    batting: { runs: number; notOut: boolean; matchId: string; text: string } | null;
    bowling: { wickets: number; runs: number; matchId: string; text: string } | null;
  };
  /** Latest 20 counted matches, newest first */
  history: PlayerMatchPerformance[];
}

export type LeaderboardCategory = 'runs' | 'wickets' | 'average' | 'strikeRate' | 'economy' | 'sixes' | 'fours' | 'allRounder';

export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  displayName: string;
  villageId: string;
  villageName: string;
  /** The ranked value: runs, wickets, average, strike rate, economy, sixes, fours or all-rounder points */
  value: number;
  matches: number;
  batting: { innings: number; runs: number; balls: number; average: number | null; strikeRate: number | null; fours: number; sixes: number };
  bowling: { overs: string; runs: number; wickets: number; economy: number | null };
}

/** GET /leaderboards?category=…&villageId&teamId&season&from&to&limit */
export interface Leaderboard {
  category: LeaderboardCategory;
  /** Minimum qualification for rate-based rankings, e.g. "At least 30 balls faced" */
  qualification: string | null;
  items: LeaderboardEntry[];
}

export interface TeamTotal {
  runs: number;
  wickets: number;
  overs: string;
  matchId: string;
  opponent: string;
}

/** GET /teams/:id/stats */
export interface TeamStats {
  team: { id: string; name: string; villageId: string; villageName: string };
  played: number;
  won: number;
  lost: number;
  tied: number;
  noResult: number;
  /** Of matches with a result */
  winPercent: number | null;
  /** Latest first, up to 5 */
  form: Array<'W' | 'L' | 'T' | 'NR'>;
  highestTotal: TeamTotal | null;
  lowestTotal: TeamTotal | null;
  topBatters: LeaderboardEntry[];
  topBowlers: LeaderboardEntry[];
}

/** GET /villages/:id/stats */
export interface VillageStats {
  village: { id: string; name: string };
  teams: number;
  players: number;
  matches: number;
  villageMatches: number;
  interVillage: { played: number; won: number; lost: number; tiedOrNoResult: number };
  topBatters: LeaderboardEntry[];
  topBowlers: LeaderboardEntry[];
}

/** GET /matches/:id/scorer-candidates?side=&q= (q: a name, or a mobile number to find any registered user) */
export interface ScorerCandidate {
  userId: string;
  displayName: string;
  reason: 'CAPTAIN' | 'TEAM_OWNER' | 'MATCH_PLAYER' | 'GUEST_PLAYER' | 'TEAM_PLAYER' | 'VILLAGE_ADMIN' | 'MEMBER' | 'BY_PHONE';
  /** e.g. "Captain", "Guest player from Kodad", "Found by mobile number" */
  label: string;
}
