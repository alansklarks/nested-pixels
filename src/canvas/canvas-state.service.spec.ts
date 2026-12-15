import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { RedisService } from '../redis/redis.service.js';
import { CanvasStateService } from './canvas-state.service.js';
import {
  CANVAS_CHUNK_SIZE,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  PALETTE,
} from './canvas.constants.js';

function setup(options: {
  loaded?: boolean;
  chunks?: Record<string, Record<string, string>>;
  rows?: Array<{ x: number; y: number; color: number }>;
}) {
  const strings = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();
  if (options.loaded) {
    strings.set('canvas:pixels:loaded', '1');
  }
  for (const [chunkId, entries] of Object.entries(options.chunks ?? {})) {
    hashes.set(`canvas:chunk:${chunkId}`, new Map(Object.entries(entries)));
  }
  if (Object.keys(options.chunks ?? {}).length > 0) {
    hashes.set(
      'canvas:chunks',
      new Map(
        Object.keys(options.chunks ?? {}).map((chunkId) => [chunkId, '1']),
      ),
    );
  }

  const prisma = {
    pixel: {
      findMany: vi.fn().mockResolvedValue(options.rows ?? []),
    },
  };
  const redis = {
    exists: vi.fn(async (key: string) => {
      if (strings.has(key)) return true;
      return (hashes.get(key)?.size ?? 0) > 0;
    }),
    hgetall: vi.fn(async (key: string) =>
      Object.fromEntries(hashes.get(key) ?? []),
    ),
    hsetMany: vi.fn(async (key: string, entries: Record<string, string>) => {
      let hash = hashes.get(key);
      if (!hash) {
        hash = new Map();
        hashes.set(key, hash);
      }
      for (const [field, value] of Object.entries(entries)) {
        hash.set(field, value);
      }
    }),
    hset: vi.fn(async (key: string, field: string, value: string) => {
      let hash = hashes.get(key);
      if (!hash) {
        hash = new Map();
        hashes.set(key, hash);
      }
      hash.set(field, value);
    }),
    set: vi.fn(async (key: string, value: string) => {
      strings.set(key, value);
    }),
    del: vi.fn(async (key: string) => {
      strings.delete(key);
      hashes.delete(key);
    }),
  };

  const service = new CanvasStateService(
    prisma as unknown as PrismaService,
    redis as unknown as RedisService,
  );
  return { service, prisma, redis, hashes, strings };
}

describe('CanvasStateService', () => {
  it('serves the fixed canvas dimensions and palette', async () => {
    const { service } = setup({ loaded: true, chunks: {} });

    const state = await service.getState();

    expect(state.width).toBe(CANVAS_WIDTH);
    expect(state.height).toBe(CANVAS_HEIGHT);
    expect(state.palette).toBe(PALETTE);
  });

  it('reads a warm chunked cache instead of PostgreSQL', async () => {
    const { service, prisma } = setup({
      loaded: true,
      chunks: {
        '0:0': { '10:20': '5', '11:21': '7' },
        '1:1': { '75:80': '2' },
      },
    });

    const state = await service.getState();

    expect(state.pixels).toEqual([
      [10, 20, 5],
      [11, 21, 7],
      [75, 80, 2],
    ]);
    expect(prisma.pixel.findMany).not.toHaveBeenCalled();
  });

  it('loads PostgreSQL and fills 50x50 chunks on a cold start', async () => {
    const { service, prisma, redis, hashes } = setup({
      loaded: false,
      rows: [
        { x: 1, y: 2, color: 3 },
        { x: CANVAS_CHUNK_SIZE, y: 0, color: 4 },
        { x: CANVAS_CHUNK_SIZE - 1, y: CANVAS_CHUNK_SIZE - 1, color: 5 },
      ],
    });

    const state = await service.getState();

    expect(state.pixels).toEqual([
      [1, 2, 3],
      [CANVAS_CHUNK_SIZE, 0, 4],
      [CANVAS_CHUNK_SIZE - 1, CANVAS_CHUNK_SIZE - 1, 5],
    ]);
    expect(prisma.pixel.findMany).toHaveBeenCalledOnce();
    expect(redis.hsetMany).toHaveBeenCalledWith('canvas:chunk:0:0', {
      '1:2': '3',
      [`${CANVAS_CHUNK_SIZE - 1}:${CANVAS_CHUNK_SIZE - 1}`]: '5',
    });
    expect(redis.hsetMany).toHaveBeenCalledWith('canvas:chunk:1:0', {
      [`${CANVAS_CHUNK_SIZE}:0`]: '4',
    });
    expect(redis.hsetMany).toHaveBeenCalledWith('canvas:chunks', {
      '0:0': '1',
      '1:0': '1',
    });
    expect(redis.set).toHaveBeenCalledWith(
      'canvas:pixels:loaded',
      '1',
      expect.any(Number),
    );
    expect(hashes.get('canvas:chunk:0:0')?.size).toBe(2);
  });

  it('does not populate an empty canvas, so the next read retries', async () => {
    const { service, redis } = setup({ loaded: false, rows: [] });

    await service.getState();

    expect(redis.hsetMany).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('keeps a warm cache in step with a new pixel in its chunk', async () => {
    const { service, redis } = setup({
      loaded: true,
      chunks: { '0:0': { '4:5': '1' } },
    });

    await service.rememberPixel(4, 5, 6);

    expect(redis.hset).toHaveBeenCalledWith('canvas:chunk:0:0', '4:5', '6');
    expect(redis.hset).toHaveBeenCalledWith('canvas:chunks', '0:0', '1');
  });

  it('selects the chunk for pixels near and over a chunk boundary', async () => {
    const { service, redis } = setup({ loaded: true, chunks: {} });

    await service.rememberPixel(49, 49, 1);
    await service.rememberPixel(50, 0, 2);

    expect(redis.hset).toHaveBeenCalledWith('canvas:chunk:0:0', '49:49', '1');
    expect(redis.hset).toHaveBeenCalledWith('canvas:chunk:1:0', '50:0', '2');
  });

  it('leaves a cold cache alone so the next read includes every pixel', async () => {
    const { service, redis } = setup({ loaded: false });

    await service.rememberPixel(4, 5, 6);

    expect(redis.hset).not.toHaveBeenCalled();
  });

  it('rebuilds the cache from PostgreSQL and removes stale chunks', async () => {
    const { service, prisma, hashes } = setup({
      loaded: true,
      chunks: { '0:0': { '1:1': '1' } },
      rows: [{ x: 75, y: 80, color: 9 }],
    });

    await service.refreshCache();

    expect(prisma.pixel.findMany).toHaveBeenCalledOnce();
    expect(hashes.has('canvas:chunk:0:0')).toBe(false);
    expect(hashes.get('canvas:chunk:1:1')?.get('75:80')).toBe('9');
  });
});
