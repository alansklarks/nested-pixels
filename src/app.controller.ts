import { Controller, Get } from '@nestjs/common';
import { Public } from '@nestjs/authentication';

@Public()
@Controller('api')
export class AppController {
  @Get()
  info() {
    return {
      name: 'Pixel Canvas',
      description: 'A shared 1000x1000 canvas, one pixel every 30 seconds.',
      canvas: '/canvas',
      websocket: '/canvas',
      health: '/health',
    };
  }
}
