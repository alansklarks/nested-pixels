import { Injectable } from '@nestjs/common';
import { RedisService } from '../redis/redis.service.js';

const PRESENCE_KEY = 'presence:sockets';

/**
 * Tracks online identities. A user with two tabs counts once; guests count
 * individually. Redis makes the number correct across several instances;
 * without it, the in-memory map is still correct for one instance.
 */
@Injectable()
export class PresenceService {
  private readonly sockets = new Map<string, string>();

  constructor(private readonly redis: RedisService) {}

  async add(socketId: string, identity: string): Promise<number> {
    this.sockets.set(socketId, identity);
    await this.redis.hset(PRESENCE_KEY, socketId, identity);
    return this.count();
  }

  async remove(socketId: string): Promise<number> {
    this.sockets.delete(socketId);
    await this.redis.hdel(PRESENCE_KEY, socketId);
    return this.count();
  }

  async count(): Promise<number> {
    if (this.redis.distributed) {
      return new Set(await this.redis.hvals(PRESENCE_KEY)).size;
    }
    return new Set(this.sockets.values()).size;
  }
}
