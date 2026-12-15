import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { RedisService } from '../redis/redis.service.js';
import { CanvasStateService } from './canvas-state.service.js';
import { CANVAS_HEIGHT, CANVAS_WIDTH, PALETTE } from './canvas.constants.js';

function setup(options: {
  loaded?: boolean;
  cached?: Record<string, string>;
  rows?: Array<{ x: number; y: number; color: number }>;
}) {
  const prisma = {
    pixel: {
      findMany: vi.fn().mockResolvedValue(options.rows ?? []),
    },
  };
  const redis = {
    exists: vi.fn().mockResolvedValue(options.loaded ?? false),
    hgetall: vi.fn().mockResolvedValue(options.cached ?? {}),
    hsetMany: vi.fn().mockResolvedValue(undefined),
    hset: vi.fn().mockResolvedValue(undefined),
    set: vi.fn().mockResolvedValue(undefined),
  };

  const service = new CanvasStateService(
    prisma as unknown as PrismaService,
    redis as unknown as RedisService,
  );
  return { service, prisma, redis };
}

describe('CanvasStateService', () => {
  it('serves the fixed canvas dimensions and palette', async () => {
    const { service } = setup({ loaded: true, cached: {} });

    const state = await service.getState();

    expect(state.width).toBe(CANVAS_WIDTH);
    expect(state.height).toBe(CANVAS_HEIGHT);
    expect(state.palette).toBe(PALETTE);
  });

  it('reads a warm cache instead of PostgreSQL', async () => {
    const { service, prisma } = setup({
      loaded: true,
      cached: { '10:20': '5', '11:21': '7' },
    });

    const state = await service.getState();

    expect(state.pixels).toEqual([
      [10, 20, 5],
      [11, 21, 7],
    ]);
    expect(prisma.pixel.findMany).not.toHaveBeenCalled();
  });

  it('loads PostgreSQL and fills the cache on a cold start', async () => {
    const { service, prisma, redis } = setup({
      loaded: false,
      rows: [{ x: 1, y: 2, color: 3 }],
    });

    const state = await service.getState();

    expect(state.pixels).toEqual([[1, 2, 3]]);
    expect(prisma.pixel.findMany).toHaveBeenCalledOnce();
    expect(redis.hsetMany).toHaveBeenCalledWith('canvas:pixels', { '1:2': '3' });
    expect(redis.set).toHaveBeenCalledWith(
      'canvas:pixels:loaded',
      '1',
      expect.any(Number),
    );
  });

  it('does not populate an empty canvas, so the next read retries', async () => {
    const { service, redis } = setup({ loaded: false, rows: [] });

    await service.getState();

    expect(redis.hsetMany).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('keeps a warm cache in step with a new pixel', async () => {
    const { service, redis } = setup({ loaded: true });

    await service.rememberPixel(4, 5, 6);

    expect(redis.hset).toHaveBeenCalledWith('canvas:pixels', '4:5', '6');
  });

  it('leaves a cold cache alone so the next read includes every pixel', async () => {
    const { service, redis } = setup({ loaded: false });

    await service.rememberPixel(4, 5, 6);

    expect(redis.hset).not.toHaveBeenCalled();
  });
});
