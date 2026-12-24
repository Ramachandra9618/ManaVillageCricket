import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtAuthGuard, PermissionsGuard } from './auth/auth.guards';
import { APP_CONFIG, AppConfig } from './config/app-config';
import { buildDataSourceOptions } from './database/orm';
import { HealthController } from './health.controller';
import { StatsController } from './stats.controller';
import { AdminModule, AuthModule, MatchesModule, PlatformModule, PlayersTeamsModule, UsersModule, VillagesModule } from './modules';

@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [
        TypeOrmModule.forRoot({ ...buildDataSourceOptions(config.databaseUrl), migrationsRun: false }),
        // Baseline per-IP limit; sensitive routes set stricter limits with @Throttle.
        ThrottlerModule.forRoot({
          throttlers: [{ name: 'default', ttl: 60_000, limit: 120 }],
          skipIf: () => !config.rateLimitEnabled,
        }),
        PlatformModule,
        AuthModule,
        UsersModule,
        VillagesModule,
        PlayersTeamsModule,
        MatchesModule,
        AdminModule,
      ],
      controllers: [HealthController, StatsController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useExisting: JwtAuthGuard },
        { provide: APP_GUARD, useExisting: PermissionsGuard },
      ],
      exports: [APP_CONFIG],
    };
  }
}
