import { describe, expect, it, vi } from 'vitest';
import type { RedisService } from '../redis/redis.service.js';
import { PresenceService } from './presence.service.js';

describe('PresenceService', () => {
  it('counts a user with two tabs once in the single-instance fallback', async () => {
    const redis = {
      distributed: false,
      hset: vi.fn().mockResolvedValue(undefined),
      hdel: vi.fn().mockResolvedValue(undefined),
      hvals: vi.fn().mockResolvedValue([]),
    };
    const presence = new PresenceService(redis as unknown as RedisService);

    await expect(presence.add('socket-1', 'user:1')).resolves.toBe(1);
    await expect(presence.add('socket-2', 'user:1')).resolves.toBe(1);
    await expect(presence.add('socket-3', 'guest:socket-3')).resolves.toBe(2);
    await expect(presence.remove('socket-1')).resolves.toBe(2);
    await expect(presence.remove('socket-2')).resolves.toBe(1);
  });

  it('counts distinct identities across instances through Redis', async () => {
    const redis = {
      distributed: true,
      hset: vi.fn().mockResolvedValue(undefined),
      hdel: vi.fn().mockResolvedValue(undefined),
      hvals: vi
        .fn()
        .mockResolvedValue(['user:1', 'user:1', 'guest:a', 'guest:b']),
    };
    const presence = new PresenceService(redis as unknown as RedisService);

    await expect(presence.count()).resolves.toBe(3);
    expect(redis.hvals).toHaveBeenCalledWith('presence:sockets');
  });
});
