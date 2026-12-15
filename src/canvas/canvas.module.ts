import { Module } from '@nestjs/common';
import { PixelsModule } from '../pixels/pixels.module.js';
import { PresenceModule } from '../presence/presence.module.js';
import { CanvasController } from './canvas.controller.js';
import { CanvasGateway } from './canvas.gateway.js';
import { CanvasBroadcastService } from './canvas-broadcast.service.js';
import { CanvasStateModule } from './canvas-state.module.js';

@Module({
  imports: [CanvasStateModule, PixelsModule, PresenceModule],
  controllers: [CanvasController],
  providers: [CanvasGateway, CanvasBroadcastService],
})
export class CanvasModule {}
