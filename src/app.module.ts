import { MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthenticationModule } from '@nestjs/authentication';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller.js';
import { validateEnv } from './config/env.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RedisModule } from './redis/redis.module.js';
import { UsersModule } from './users/users.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CanvasStateModule } from './canvas/canvas-state.module.js';
import { CanvasModule } from './canvas/canvas.module.js';
import { PixelsModule } from './pixels/pixels.module.js';
import { PresenceModule } from './presence/presence.module.js';
import { HealthModule } from './health/health.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { StatsModule } from './stats/stats.module.js';
import { HistoryModule } from './history/history.module.js';
import { TeamsModule } from './teams/teams.module.js';
import { CompetitionsModule } from './competitions/competitions.module.js';
import { ChallengesModule } from './challenges/challenges.module.js';
import { AchievementsModule } from './achievements/achievements.module.js';
import { RequestLoggerMiddleware } from './monitoring/request-logger.middleware.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
    }),
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        accessToken: {
          key: config.getOrThrow<string>('JWT_SECRET'),
          issuer: 'pixel-canvas',
          audience: 'pixel-canvas-web',
          ttl: '7d',
        },
        refreshToken: false,
      }),
    }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    PrismaModule,
    RedisModule,
    UsersModule,
    AuthModule,
    CanvasStateModule,
    PixelsModule,
    PresenceModule,
    HealthModule,
    JobsModule,
    StatsModule,
    HistoryModule,
    TeamsModule,
    CompetitionsModule,
    ChallengesModule,
    AchievementsModule,
    CanvasModule,
  ],
  controllers: [AppController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestLoggerMiddleware).forRoutes('*');
  }
}
