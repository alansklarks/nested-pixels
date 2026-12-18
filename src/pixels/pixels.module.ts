import { Module } from '@nestjs/common';
import { AchievementsModule } from '../achievements/achievements.module.js';
import { CanvasStateModule } from '../canvas/canvas-state.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { TeamsModule } from '../teams/teams.module.js';
import { PixelEventsService } from './pixel-events.service.js';
import { PixelsController } from './pixels.controller.js';
import { PixelsService } from './pixels.service.js';

@Module({
  imports: [PrismaModule, CanvasStateModule, TeamsModule, AchievementsModule],
  controllers: [PixelsController],
  providers: [PixelsService, PixelEventsService],
  exports: [PixelsService, PixelEventsService],
})
export class PixelsModule {}
