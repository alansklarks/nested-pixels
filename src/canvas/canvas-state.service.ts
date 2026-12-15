import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import {
  CANVAS_CHUNK_SIZE,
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

const CHUNK_KEY_PREFIX = 'canvas:chunk:';
const CHUNK_REGISTRY = 'canvas:chunks';
const CACHE_LOADED = 'canvas:pixels:loaded';
const LEGACY_PIXEL_HASH = 'canvas:pixels';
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

  /**
   * Rebuilds the cache from PostgreSQL. Used by the background maintenance job
   * to repair a cache that expired or drifted from the source of truth.
   */
  async refreshCache(): Promise<void> {
    await this.clearCache();
    await this.getPixels();
  }

  private async getPixels(): Promise<CompactPixel[]> {
    if (await this.redis.exists(CACHE_LOADED)) {
      const chunkIds = Object.keys(await this.redis.hgetall(CHUNK_REGISTRY));
      if (chunkIds.length > 0) {
        const chunks = await Promise.all(
          chunkIds.map((chunkId) =>
            this.redis.hgetall(`${CHUNK_KEY_PREFIX}${chunkId}`),
          ),
        );
        const pixels: CompactPixel[] = [];
        for (const chunk of chunks) {
          for (const [field, color] of Object.entries(chunk)) {
            const [x, y] = field.split(':').map(Number);
            pixels.push([x, y, Number(color)]);
          }
        }
        if (pixels.length > 0) {
          return pixels;
        }
      }
    }

    const rows = await this.prisma.pixel.findMany({
      select: { x: true, y: true, color: true },
    });

    await this.clearCache();

    if (rows.length > 0) {
      const chunks = new Map<string, Record<string, string>>();
      for (const row of rows) {
        const chunkId = this.chunkId(row.x, row.y);
        let entries = chunks.get(chunkId);
        if (!entries) {
          entries = {};
          chunks.set(chunkId, entries);
        }
        entries[`${row.x}:${row.y}`] = String(row.color);
      }

      for (const [chunkId, entries] of chunks) {
        await this.redis.hsetMany(`${CHUNK_KEY_PREFIX}${chunkId}`, entries);
      }
      await this.redis.hsetMany(
        CHUNK_REGISTRY,
        Object.fromEntries([...chunks.keys()].map((id) => [id, '1'])),
      );
      await this.redis.set(CACHE_LOADED, '1', CACHE_TTL_MS);
    }

    return rows.map((row) => [row.x, row.y, row.color]);
  }

  /**
   * Keeps a warm cache in step with a placement. When the cache has not been
   * loaded yet there is nothing to keep in step: the next read takes the
   * complete canvas from PostgreSQL, this pixel included.
   */
  async rememberPixel(x: number, y: number, color: number): Promise<void> {
    if (!(await this.redis.exists(CACHE_LOADED))) {
      return;
    }
    const chunkId = this.chunkId(x, y);
    await this.redis.hset(
      `${CHUNK_KEY_PREFIX}${chunkId}`,
      `${x}:${y}`,
      String(color),
    );
    await this.redis.hset(CHUNK_REGISTRY, chunkId, '1');
  }

  private async clearCache(): Promise<void> {
    const chunkIds = Object.keys(await this.redis.hgetall(CHUNK_REGISTRY));
    await Promise.all(
      chunkIds.map((chunkId) =>
        this.redis.del(`${CHUNK_KEY_PREFIX}${chunkId}`),
      ),
    );
    await this.redis.del(CHUNK_REGISTRY);
    await this.redis.del(LEGACY_PIXEL_HASH);
    await this.redis.del(CACHE_LOADED);
  }

  private chunkId(x: number, y: number): string {
    return `${Math.floor(x / CANVAS_CHUNK_SIZE)}:${Math.floor(y / CANVAS_CHUNK_SIZE)}`;
  }
}
