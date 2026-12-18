import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { TeamsService } from './teams.service.js';
import { createTeamSchema, type CreateTeamDto } from './teams.schemas.js';
import type { PublicUser } from '../users/user.types.js';

@Controller('teams')
export class TeamsController {
  constructor(private readonly teams: TeamsService) {}

  @Public()
  @Get()
  list() {
    return this.teams.list();
  }

  @Get('me')
  mine(@CurrentUser() user: PublicUser) {
    return this.teams.myTeam(user.id);
  }

  @Public()
  @Get(':id')
  detail(@Param('id') id: string) {
    return this.teams.detail(id);
  }

  @Post()
  create(
    @CurrentUser() user: PublicUser,
    @Body({ schema: createTeamSchema }) body: CreateTeamDto,
  ) {
    return this.teams.create(user.id, body);
  }

  @Post('leave')
  @HttpCode(200)
  leave(@CurrentUser() user: PublicUser) {
    return this.teams.leave(user.id);
  }

  @Post(':id/join')
  @HttpCode(200)
  join(@CurrentUser() user: PublicUser, @Param('id') id: string) {
    return this.teams.join(user.id, id);
  }
}
