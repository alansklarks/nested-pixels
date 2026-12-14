import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { CanvasStateService } from './canvas-state.service.js';

@Module({
  imports: [PrismaModule],
  providers: [CanvasStateService],
  exports: [CanvasStateService],
})
export class CanvasStateModule {}
