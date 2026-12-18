import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { ChallengesService } from './challenges.service.js';
import type { PublicUser } from '../users/user.types.js';
import { challengeDateKey } from './challenge.definition.js';

@Controller('challenges')
export class ChallengesController {
  constructor(private readonly challenges: ChallengesService) {}

  @Public()
  @Get('today')
  today(@CurrentUser() user?: PublicUser) {
    return this.challenges.today(user?.id);
  }

  @Get('me')
  mine(@CurrentUser() user: PublicUser) {
    return this.challenges.myStatus(user.id);
  }

  @Public()
  @Get()
  forDate(
    @CurrentUser() user: PublicUser | undefined,
    @Query('date') date?: string,
  ) {
    return this.challenges.statusFor(date ?? challengeDateKey(), user?.id);
  }
}

