import 'reflect-metadata';
import { DataSourceOptions } from 'typeorm';
import { OtpVerification, Permission, Role, RolePermission, User, UserRole, UserSession } from '../entities/user.entities';
import {
  ApplicationSetting,
  AuditLog,
  Village,
  VillageAccessRequest,
  VillageAdmin,
  VillageDuplicateCandidate,
  VillageMember,
  VillageRegistrationRequest,
} from '../entities/village.entities';
import { Phase1Foundation1766400000000 } from './migrations/1766400000000-Phase1Foundation';
import { LgdAdminAreas1766500000000 } from './migrations/1766500000000-LgdAdminAreas';
import { Phase2PlayersTeams1766600000000 } from './migrations/1766600000000-Phase2PlayersTeams';
import { Phase3Matches1766700000000 } from './migrations/1766700000000-Phase3Matches';
import { Phase4Scoring1766800000000 } from './migrations/1766800000000-Phase4Scoring';
import { Phase6Statistics1766900000000 } from './migrations/1766900000000-Phase6Statistics';
import { PinLogin1767000000000 } from './migrations/1767000000000-PinLogin';
import { PinResetCodes1767100000000 } from './migrations/1767100000000-PinResetCodes';
import { PlayerDeleted1767200000000 } from './migrations/1767200000000-PlayerDeleted';
import { UserPhotos1767300000000 } from './migrations/1767300000000-UserPhotos';
import { BallEvent, BallEventCorrection, Innings, MatchResultRow } from '../entities/scoring.entities';
import { Match, MatchOfficial, MatchScorer, MatchSquad, MatchTeam, MatchToss, Notification } from '../entities/match.entities';
import { Player, Team, TeamPlayer } from '../entities/team.entities';
import { SnakeNamingStrategy } from './snake-naming.strategy';

export const ENTITIES = [
  User,
  OtpVerification,
  UserSession,
  Role,
  Permission,
  RolePermission,
  UserRole,
  Village,
  VillageAdmin,
  VillageMember,
  VillageRegistrationRequest,
  VillageDuplicateCandidate,
  VillageAccessRequest,
  AuditLog,
  ApplicationSetting,
  Player,
  Team,
  TeamPlayer,
  Match,
  MatchTeam,
  MatchSquad,
  MatchScorer,
  MatchOfficial,
  MatchToss,
  Notification,
  Innings,
  BallEvent,
  BallEventCorrection,
  MatchResultRow,
];

export const MIGRATIONS = [Phase1Foundation1766400000000, LgdAdminAreas1766500000000, Phase2PlayersTeams1766600000000, Phase3Matches1766700000000, Phase4Scoring1766800000000, Phase6Statistics1766900000000, PinLogin1767000000000, PinResetCodes1767100000000, PlayerDeleted1767200000000, UserPhotos1767300000000];

export function buildDataSourceOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    entities: ENTITIES,
    migrations: MIGRATIONS,
    namingStrategy: new SnakeNamingStrategy(),
    synchronize: false,
    migrationsTransactionMode: 'each',
  };
}

