import { Module } from '@nestjs/common';
import { CanvasStateModule } from '../canvas/canvas-state.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PixelEventsService } from './pixel-events.service.js';
import { PixelsController } from './pixels.controller.js';
import { PixelsService } from './pixels.service.js';

@Module({
  imports: [PrismaModule, CanvasStateModule],
  controllers: [PixelsController],
  providers: [PixelsService, PixelEventsService],
  exports: [PixelsService, PixelEventsService],
})
export class PixelsModule {}
