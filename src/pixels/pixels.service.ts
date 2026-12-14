import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service.js';
import { CanvasStateService } from '../canvas/canvas-state.service.js';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  DEFAULT_PIXEL_COOLDOWN_MS,
  PALETTE,
} from '../canvas/canvas.constants.js';
import { CooldownException } from './cooldown.exception.js';
import { PixelEventsService } from './pixel-events.service.js';
import type { PlacePixelDto } from './pixels.schemas.js';

export interface PixelPlacement {
  x: number;
  y: number;
  color: number;
  placedAt: Date;
  cooldownMs: number;
}

export interface CooldownState {
  remainingMs: number;
  cooldownMs: number;
}

@Injectable()
export class PixelsService {
  private readonly cooldownMs: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly canvas: CanvasStateService,
    private readonly events: PixelEventsService,
    config: ConfigService,
  ) {
    this.cooldownMs =
      config.get<number>('PIXEL_COOLDOWN_MS') ?? DEFAULT_PIXEL_COOLDOWN_MS;
  }

  get cooldownDuration(): number {
    return this.cooldownMs;
  }

  async place(
    user: { id: string; username: string },
    input: PlacePixelDto,
  ): Promise<PixelPlacement> {
    this.assertValid(input);
    const now = new Date();
    const cutoff = new Date(now.getTime() - this.cooldownMs);

    const pixel = await this.prisma.$transaction(async (tx) => {
      // Claiming the placement and writing the pixel happen in one
      // transaction. The conditional UPDATE takes a row lock on this user, so
      // two simultaneous placements cannot both pass the cooldown check; the
      // pixel upsert itself is atomic across users (`ON CONFLICT`).
      const claimed = await tx.user.updateMany({
        where: {
          id: user.id,
          OR: [
            { lastPlacedAt: null },
            { lastPlacedAt: { lte: cutoff } },
          ],
        },
        data: { lastPlacedAt: now },
      });

      if (claimed.count === 0) {
        const current = await tx.user.findUnique({
          where: { id: user.id },
          select: { lastPlacedAt: true },
        });
        if (!current) {
          throw new UnauthorizedException('Account no longer exists');
        }
        const last = current.lastPlacedAt?.getTime() ?? now.getTime();
        throw new CooldownException(
          Math.max(1, last + this.cooldownMs - now.getTime()),
        );
      }

      return tx.pixel.upsert({
        where: { x_y: { x: input.x, y: input.y } },
        create: {
          x: input.x,
          y: input.y,
          color: input.color,
          userId: user.id,
        },
        update: {
          color: input.color,
          userId: user.id,
        },
      });
    });

    const placedAt = pixel.updatedAt;
    await this.canvas.rememberPixel(input.x, input.y, input.color);
    this.events.emit({
      x: input.x,
      y: input.y,
      color: input.color,
      userId: user.id,
      username: user.username,
      placedAt,
      cooldownMs: this.cooldownMs,
    });

    return {
      x: input.x,
      y: input.y,
      color: input.color,
      placedAt,
      cooldownMs: this.cooldownMs,
    };
  }

  async cooldown(userId: string): Promise<CooldownState> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { lastPlacedAt: true },
    });
    if (!user?.lastPlacedAt) {
      return { remainingMs: 0, cooldownMs: this.cooldownMs };
    }
    return {
      remainingMs: Math.max(
        0,
        user.lastPlacedAt.getTime() + this.cooldownMs - Date.now(),
      ),
      cooldownMs: this.cooldownMs,
    };
  }

  private assertValid(input: PlacePixelDto): void {
    if (
      input.x < 0 ||
      input.x >= CANVAS_WIDTH ||
      input.y < 0 ||
      input.y >= CANVAS_HEIGHT
    ) {
      throw new BadRequestException('Pixel is outside the canvas');
    }
    if (input.color < 0 || input.color >= PALETTE.length) {
      throw new BadRequestException('Unknown palette color');
    }
  }
}
