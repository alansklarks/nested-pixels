import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RedisService } from './redis.service.js';

function memoryOnly(): RedisService {
  const config = {
    get: vi.fn().mockReturnValue(undefined),
  };
  return new RedisService(config as unknown as ConfigService);
}

describe('RedisService fallback', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('stores strings and expires them', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const redis = memoryOnly();

    await redis.set('key', 'value');
    await expect(redis.get('key')).resolves.toBe('value');
    await expect(redis.exists('key')).resolves.toBe(true);

    await redis.set('short', 'value', 1_000);
    vi.setSystemTime(new Date('2026-01-01T00:00:02.000Z'));
    await expect(redis.get('short')).resolves.toBeNull();
    await expect(redis.exists('short')).resolves.toBe(false);

    await redis.del('key');
    await expect(redis.get('key')).resolves.toBeNull();
  });

  it('reports pub/sub as unavailable in memory-only mode', async () => {
    const redis = memoryOnly();
    const handler = vi.fn();

    await expect(redis.publish('channel', 'message')).resolves.toBeNull();
    const unsubscribe = await redis.subscribe('channel', handler);
    expect(unsubscribe).toBeTypeOf('function');
    unsubscribe();
  });

  it('stores hashes and removes fields', async () => {
    const redis = memoryOnly();

    await redis.hset('hash', 'a', '1');
    await redis.hsetMany('hash', { b: '2', c: '3' });

    await expect(redis.exists('hash')).resolves.toBe(true);
    await expect(redis.hgetall('hash')).resolves.toEqual({
      a: '1',
      b: '2',
      c: '3',
    });
    await expect(redis.hvals('hash')).resolves.toEqual(
      expect.arrayContaining(['1', '2', '3']),
    );

    await redis.hdel('hash', 'a');
    await expect(redis.hgetall('hash')).resolves.toEqual({ b: '2', c: '3' });

    await redis.hdel('hash', 'b');
    await redis.hdel('hash', 'c');
    await expect(redis.exists('hash')).resolves.toBe(false);
  });
});
