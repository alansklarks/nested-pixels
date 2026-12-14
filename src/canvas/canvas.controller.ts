import { Controller, Get } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { CanvasStateService } from './canvas-state.service.js';

@Controller('canvas')
export class CanvasController {
  constructor(private readonly canvas: CanvasStateService) {}

  @Public()
  @Get()
  state() {
    return this.canvas.getState();
  }
}
