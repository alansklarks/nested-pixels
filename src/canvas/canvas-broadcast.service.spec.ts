import { describe, expect, it, vi } from 'vitest';
import type { RedisService } from '../redis/redis.service.js';
import { CanvasBroadcastService } from './canvas-broadcast.service.js';

function setup(
  publish: (channel: string, message: string) => Promise<number | null>,
) {
  let subscriber: ((message: string) => void) | null = null;
  const redis = {
    subscribe: vi.fn(
      async (_channel: string, handler: (message: string) => void) => {
        subscriber = handler;
        return () => {
          subscriber = null;
        };
      },
    ),
    publish: vi.fn(publish),
  };
  const broadcast = new CanvasBroadcastService(
    redis as unknown as RedisService,
  );
  return {
    broadcast,
    redis,
    deliver: (message: string) => subscriber?.(message),
    hasSubscriber: () => subscriber !== null,
  };
}

describe('CanvasBroadcastService', () => {
  it('delivers locally when Redis is unavailable', async () => {
    const { broadcast, redis } = setup(async () => null);
    const received: unknown[] = [];
    await broadcast.start();
    broadcast.on((event) => received.push(event));

    const event = {
      type: 'presence:update' as const,
      payload: { online: 3 },
    };
    await broadcast.emit(event);

    expect(redis.publish).toHaveBeenCalledWith(
      'canvas:events',
      JSON.stringify(event),
    );
    expect(received).toEqual([event]);
  });

  it('delivers locally when Redis has no subscribers', async () => {
    const { broadcast } = setup(async () => 0);
    const received: unknown[] = [];
    await broadcast.start();
    broadcast.on((event) => received.push(event));

    const event = { type: 'presence:update' as const, payload: { online: 1 } };
    await broadcast.emit(event);

    expect(received).toEqual([event]);
  });

  it('waits for the Redis subscription instead of double-delivering', async () => {
    const { broadcast, deliver } = setup(async () => 1);
    const received: unknown[] = [];
    await broadcast.start();
    broadcast.on((event) => received.push(event));

    const event = { type: 'presence:update' as const, payload: { online: 2 } };
    await broadcast.emit(event);
    expect(received).toEqual([]);

    deliver(JSON.stringify(event));
    expect(received).toEqual([event]);
  });

  it('ignores malformed messages without crashing listeners', async () => {
    const { broadcast, deliver } = setup(async () => 1);
    const received: unknown[] = [];
    await broadcast.start();
    broadcast.on((event) => received.push(event));

    deliver('not json');
    expect(received).toEqual([]);
  });

  it('unsubscribes on destroy', async () => {
    const { broadcast, hasSubscriber } = setup(async () => 1);
    await broadcast.start();
    expect(hasSubscriber()).toBe(true);
    broadcast.onModuleDestroy();
    expect(hasSubscriber()).toBe(false);
  });
});
