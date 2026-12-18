import { Controller, Get } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { AchievementsService } from './achievements.service.js';
import type { PublicUser } from '../users/user.types.js';

@Controller('achievements')
export class AchievementsController {
  constructor(private readonly achievements: AchievementsService) {}

  @Get('me')
  mine(@CurrentUser() user: PublicUser) {
    return this.achievements.getForUser(user.id);
  }
}
