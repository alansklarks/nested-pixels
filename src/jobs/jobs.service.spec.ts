import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { CanvasStateService } from '../canvas/canvas-state.service.js';
import type { RedisService } from '../redis/redis.service.js';
import { JobsService } from './jobs.service.js';

function setup(options: { url?: string; connected?: boolean }) {
  const config = {
    get: vi.fn().mockReturnValue(options.url),
  };
  const redis = {
    ensureConnected: vi.fn().mockResolvedValue(options.connected ?? false),
  };
  const canvas = { refreshCache: vi.fn() } as unknown as CanvasStateService;
  const service = new JobsService(
    config as unknown as ConfigService,
    redis as unknown as RedisService,
    canvas,
  );
  return { service, redis };
}

describe('JobsService', () => {
  it('skips background jobs when Redis is not configured', async () => {
    const { service, redis } = setup({});

    await service.onModuleInit();
    await service.onModuleDestroy();

    expect(redis.ensureConnected).not.toHaveBeenCalled();
  });

  it('skips background jobs when Redis is configured but unavailable', async () => {
    const { service, redis } = setup({
      url: 'redis://localhost:6379',
      connected: false,
    });

    await service.onModuleInit();
    await service.onModuleDestroy();

    expect(redis.ensureConnected).toHaveBeenCalledOnce();
  });
});
