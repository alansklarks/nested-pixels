import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { CompetitionsService } from './competitions.service.js';
import {
  createCompetitionSchema,
  type CreateCompetitionDto,
} from './competitions.schemas.js';
import type { PublicUser } from '../users/user.types.js';

@Controller('competitions')
export class CompetitionsController {
  constructor(private readonly competitions: CompetitionsService) {}

  @Public()
  @Get()
  list(@Query('status') status?: string) {
    return this.competitions.list(status);
  }

  @Public()
  @Get(':id')
  detail(@Param('id') id: string) {
    return this.competitions.detail(id);
  }

  @Post()
  create(
    @CurrentUser() user: PublicUser,
    @Body({ schema: createCompetitionSchema }) body: CreateCompetitionDto,
  ) {
    return this.competitions.create(user.id, body);
  }

  @Post(':id/enter')
  @HttpCode(200)
  enter(@CurrentUser() user: PublicUser, @Param('id') id: string) {
    return this.competitions.enter(user.id, id);
  }

  @Post(':id/leave')
  @HttpCode(200)
  leave(@CurrentUser() user: PublicUser, @Param('id') id: string) {
    return this.competitions.leave(user.id, id);
  }
}
