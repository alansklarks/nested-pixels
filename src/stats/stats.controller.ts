import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
} from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { StatsService, type LeaderboardWindow } from './stats.service.js';
import type { PublicUser } from '../users/user.types.js';

const WINDOWS: LeaderboardWindow[] = ['all', 'day', 'week'];
const MAX_LIMIT = 100;

@Controller('stats')
export class StatsController {
  constructor(private readonly stats: StatsService) {}

  @Public()
  @Get('leaderboard')
  leaderboard(@Query('window') window?: string, @Query('limit') limit?: string) {
    const resolvedWindow = (window ?? 'all') as LeaderboardWindow;
    if (!WINDOWS.includes(resolvedWindow)) {
      throw new BadRequestException('window must be one of: all, day, week');
    }
    const parsedLimit = limit === undefined ? 50 : Number(limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > MAX_LIMIT) {
      throw new BadRequestException(`limit must be an integer between 1 and ${MAX_LIMIT}`);
    }
    return this.stats.leaderboard(resolvedWindow, parsedLimit);
  }

  @Get('me')
  mine(@CurrentUser() user: PublicUser) {
    return this.stats.userStats(user.id);
  }

  @Public()
  @Get('users/:userId')
  async forUser(@Param('userId') userId: string) {
    const stats = await this.stats.userStats(userId);
    if (!stats) {
      throw new NotFoundException('User not found');
    }
    return stats;
  }
}
