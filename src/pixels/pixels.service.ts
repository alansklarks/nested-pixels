import {
  BadRequestException,
  Injectable,
  Logger,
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
import { AchievementsService } from '../achievements/achievements.service.js';
import { TeamsService } from '../teams/teams.service.js';
import { CooldownException } from './cooldown.exception.js';
import { PixelEventsService } from './pixel-events.service.js';
import type { PlacePixelDto } from './pixels.schemas.js';

export interface PixelPlacement {
  x: number;
  y: number;
  color: number;
  placedAt: Date;
  cooldownMs: number;
  /** Achievement keys newly unlocked by this placement, if any. */
  unlockedAchievements: string[];
}

export interface CooldownState {
  remainingMs: number;
  cooldownMs: number;
}

@Injectable()
export class PixelsService {
  private readonly logger = new Logger(PixelsService.name);
  private readonly cooldownMs: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly canvas: CanvasStateService,
    private readonly events: PixelEventsService,
    private readonly teams: TeamsService,
    private readonly achievements: AchievementsService,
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
    // Snapshot team attribution before the transaction: a placement belongs
    // to the team the player was in when they placed it, even if they leave
    // the team later.
    const teamId = await this.teams.teamIdOf(user.id);

    const pixel = await this.prisma.$transaction(async (tx) => {
      // Claiming the placement and writing the pixel happen in one
      // transaction. The conditional UPDATE takes a row lock on this user, so
      // two simultaneous placements cannot both pass the cooldown check; the
      // pixel upsert itself is atomic across users (`ON CONFLICT`).
      const claimed = await tx.user.updateMany({
        where: {
          id: user.id,
          OR: [{ lastPlacedAt: null }, { lastPlacedAt: { lte: cutoff } }],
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

      const previous = await tx.pixel.findUnique({
        where: { x_y: { x: input.x, y: input.y } },
        select: { color: true, userId: true },
      });

      const placed = await tx.pixel.upsert({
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

      // The history row shares the placement transaction, so the log can
      // never miss a successful placement or record a failed one.
      await tx.pixelHistory.create({
        data: {
          x: input.x,
          y: input.y,
          color: input.color,
          userId: user.id,
          teamId,
          previousColor: previous?.color ?? null,
          previousUserId: previous?.userId ?? null,
          placedAt: placed.updatedAt,
        },
      });

      return placed;
    });

    const placedAt = pixel.updatedAt;
    await this.canvas.rememberPixel(input.x, input.y, input.color);

    // Achievements are evaluated after the commit: a failure here must not
    // fail a placement that already succeeded, and the achievements endpoint
    // re-evaluates lazily, so an unlock can never be lost, only delayed.
    let unlockedAchievements: string[] = [];
    try {
      unlockedAchievements =
        await this.achievements.evaluateForUser(user.id);
    } catch (error) {
      this.logger.warn(
        `Could not evaluate achievements for user ${user.id}: ${String(error)}`,
      );
    }

    this.events.emit({
      x: input.x,
      y: input.y,
      color: input.color,
      userId: user.id,
      username: user.username,
      placedAt,
      cooldownMs: this.cooldownMs,
      unlockedAchievements,
    });

    return {
      x: input.x,
      y: input.y,
      color: input.color,
      placedAt,
      cooldownMs: this.cooldownMs,
      unlockedAchievements,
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
