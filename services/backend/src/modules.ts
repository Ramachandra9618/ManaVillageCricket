import { PinResetService } from './villages/pin-reset.service';
import { StatisticsController } from './statistics/statistics.controller';
import { StatisticsService } from './statistics/statistics.service';
import { LiveController } from './live/live.controller';
import { LiveGateway } from './live/live.gateway';
import { LiveService } from './live/live.service';
import { LiveUpdateInterceptor } from './live/live-update.interceptor';
import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AdminController } from './admin/admin.controller';
import { AdminService } from './admin/admin.service';
import { AuditService } from './audit/audit.service';
import { AuthController } from './auth/auth.controller';
import { JwtAuthGuard, PermissionsGuard } from './auth/auth.guards';
import { AuthService } from './auth/auth.service';
import { OtpService } from './auth/otp.service';
import { AndroidGatewaySmsSender, ConsoleSmsSender, SMS_SENDER } from './auth/sms/sms-sender';
import { APP_CONFIG, AppConfig } from './config/app-config';
import { TokenService } from './auth/token.service';
import { MatchAccess } from './matches/match-access.service';
import { MatchSetupService } from './matches/match-setup.service';
import { MatchesController } from './matches/matches.controller';
import { MatchesService } from './matches/matches.service';
import { NotificationsController } from './notifications/notifications.controller';
import { NotificationsService } from './notifications/notifications.service';
import { PlayersController } from './players/players.controller';
import { ScoringController } from './scoring/scoring.controller';
import { ScoringService } from './scoring/scoring.service';
import { PlayersService } from './players/players.service';
import { RbacService } from './rbac/rbac.service';
import { TeamsController } from './teams/teams.controller';
import { TeamsService } from './teams/teams.service';
import { ReferenceController } from './reference/reference.controller';
import { ReferenceService } from './reference/reference.service';
import { SettingsService } from './settings/settings.service';
import { PhotosController } from './users/photos.controller';
import { PhotosService } from './users/photos.service';
import { UsersController } from './users/users.controller';
import { UsersService } from './users/users.service';
import { AccessRequestsService } from './villages/access-requests.service';
import { MembershipService } from './villages/membership.service';
import { VillageDuplicateService } from './villages/village-duplicate.service';
import { VillagePolicy } from './villages/village-policy.service';
import { VillagesController } from './villages/villages.controller';
import { VillagesService } from './villages/villages.service';

/** Cross-cutting services: audit trail, platform RBAC, settings. */
@Global()
@Module({
  providers: [AuditService, RbacService, SettingsService],
  exports: [AuditService, RbacService, SettingsService],
})
export class PlatformModule {}

@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController],
  providers: [AuthService, OtpService, TokenService, JwtAuthGuard, PermissionsGuard, { provide: SMS_SENDER, inject: [APP_CONFIG], useFactory: (config: AppConfig) => (config.sms.gateway ? new AndroidGatewaySmsSender(config.sms.gateway) : new ConsoleSmsSender()) }],
  exports: [OtpService, TokenService, JwtAuthGuard, PermissionsGuard],
})
export class AuthModule {}

@Module({
  imports: [AuthModule],
  controllers: [UsersController, PhotosController],
  providers: [UsersService, PhotosService],
})
export class UsersModule {}

@Module({
  controllers: [VillagesController, ReferenceController],
  providers: [VillagesService, VillageDuplicateService, VillagePolicy, MembershipService, AccessRequestsService, ReferenceService, PinResetService],
  exports: [VillagesService, AccessRequestsService, ReferenceService, VillagePolicy, PinResetService],
})
export class VillagesModule {}

/** Phase 2: the shared village player database and teams. */
@Module({
  imports: [VillagesModule],
  controllers: [PlayersController, TeamsController],
  providers: [PlayersService, TeamsService],
})
export class PlayersTeamsModule {}

/** Phase 3: match setup and in-app notifications. Phase 4: ball-by-ball scoring. Phase 5: live updates and share links. Phase 6: statistics. */
@Module({
  imports: [VillagesModule],
  controllers: [MatchesController, ScoringController, NotificationsController, LiveController, StatisticsController],
  providers: [MatchAccess, MatchesService, MatchSetupService, ScoringService, NotificationsService, LiveService, LiveGateway, LiveUpdateInterceptor, StatisticsService],
  exports: [NotificationsService],
})
export class MatchesModule {}

@Module({
  imports: [AuthModule, VillagesModule],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
