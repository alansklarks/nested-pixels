import { Body, Controller, Get, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { PixelsService } from './pixels.service.js';
import { placePixelSchema, type PlacePixelDto } from './pixels.schemas.js';
import type { PublicUser } from '../users/user.types.js';

@Controller('pixels')
export class PixelsController {
  constructor(private readonly pixels: PixelsService) {}

  @Post()
  place(
    @CurrentUser() user: PublicUser,
    @Body({ schema: placePixelSchema }) body: PlacePixelDto,
  ) {
    return this.pixels.place(user, body);
  }

  @Get('cooldown')
  cooldown(@CurrentUser() user: PublicUser) {
    return this.pixels.cooldown(user.id);
  }
}
