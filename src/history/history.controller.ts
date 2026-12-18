import {
  BadRequestException,
  Controller,
  Get,
  Query,
} from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { HistoryService } from './history.service.js';

@Controller()
export class HistoryController {
  constructor(private readonly history: HistoryService) {}

  @Public()
  @Get('history')
  feed(
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
    @Query('since') since?: string,
    @Query('until') until?: string,
    @Query('userId') userId?: string,
  ) {
    return this.history.feed({ limit, cursor, since, until, userId });
  }

  @Public()
  @Get('history/pixel')
  pixelHistory(
    @Query('x') x?: string,
    @Query('y') y?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedX = Number(x);
    const parsedY = Number(y);
    if (x === undefined || y === undefined || Number.isNaN(parsedX) || Number.isNaN(parsedY)) {
      throw new BadRequestException('x and y query parameters are required');
    }
    return this.history.forPixel(parsedX, parsedY, limit);
  }

  @Public()
  @Get('replay/events')
  replayEvents(
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
    @Query('since') since?: string,
    @Query('until') until?: string,
  ) {
    return this.history.replayEvents({ limit, cursor, since, until });
  }

  @Public()
  @Get('replay/canvas')
  canvasAt(@Query('at') at?: string) {
    const parsed = at === undefined ? new Date() : new Date(at);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException('at must be an ISO 8601 date');
    }
    return this.history.canvasAt(parsed);
  }
}
