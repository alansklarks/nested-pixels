import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  PALETTE,
} from './canvas.constants.js';

export type CompactPixel = [x: number, y: number, color: number];

export interface CanvasState {
  width: number;
  height: number;
  palette: readonly string[];
  pixels: CompactPixel[];
}

const PIXEL_HASH = 'canvas:pixels';
const PIXEL_HASH_LOADED = 'canvas:pixels:loaded';
const CACHE_TTL_MS = 60 * 60 * 1000;

@Injectable()
export class CanvasStateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async getState(): Promise<CanvasState> {
    return {
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      palette: PALETTE,
      pixels: await this.getPixels(),
    };
  }

  private async getPixels(): Promise<CompactPixel[]> {
    if (await this.redis.exists(PIXEL_HASH_LOADED)) {
      const cached = await this.redis.hgetall(PIXEL_HASH);
      if (Object.keys(cached).length > 0) {
        return Object.entries(cached).map(([field, color]) => {
          const [x, y] = field.split(':').map(Number);
          return [x, y, Number(color)];
        });
      }
    }

    const rows = await this.prisma.pixel.findMany({
      select: { x: true, y: true, color: true },
    });

    if (rows.length > 0) {
      const entries: Record<string, string> = {};
      for (const row of rows) {
        entries[`${row.x}:${row.y}`] = String(row.color);
      }
      await this.redis.hsetMany(PIXEL_HASH, entries);
      await this.redis.set(PIXEL_HASH_LOADED, '1', CACHE_TTL_MS);
    }

    return rows.map((row) => [row.x, row.y, row.color]);
  }

  /**
   * Keeps a warm cache in step with a placement. When the cache has not been
   * loaded yet there is nothing to keep in step: the next read takes the
   * complete canvas from PostgreSQL, this pixel included.
   */
  async rememberPixel(x: number, y: number, color: number): Promise<void> {
    if (!(await this.redis.exists(PIXEL_HASH_LOADED))) {
      return;
    }
    await this.redis.hset(PIXEL_HASH, `${x}:${y}`, String(color));
  }
}
