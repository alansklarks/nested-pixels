import { Module } from '@nestjs/common';
import { CanvasStateModule } from '../canvas/canvas-state.module.js';
import { JobsService } from './jobs.service.js';

@Module({
  imports: [CanvasStateModule],
  providers: [JobsService],
})
export class JobsModule {}
