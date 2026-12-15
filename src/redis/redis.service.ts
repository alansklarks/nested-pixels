import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

interface MemoryValue {
  value: string;
  expiresAt?: number;
}

/**
 * Redis is a cache and a cross-instance coordination point, never the source
 * of truth. When it is missing or down, every operation falls back to memory:
 * the game stays playable on a single instance, and PostgreSQL keeps the
 * canvas and cooldowns correct.
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis | null;
  private readonly subscriber: Redis | null;
  private readonly values = new Map<string, MemoryValue>();
  private readonly hashes = new Map<string, Map<string, string>>();
  private readonly handlers = new Map<string, Set<(message: string) => void>>();
  private readonly subscribedChannels = new Set<string>();
  private connecting: Promise<boolean> | null = null;
  private subscriberConnecting: Promise<boolean> | null = null;
  private retryAt = 0;

  constructor(config: ConfigService) {
    const url = config.get<string>('REDIS_URL');
    if (!url) {
      this.client = null;
      this.subscriber = null;
      this.logger.log('REDIS_URL is not set: using in-memory presence/cache');
      return;
    }

    this.client = new Redis(url, {
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      retryStrategy: () => null,
    });
    this.client.on('error', (error: Error) => {
      this.logger.warn(`Redis error: ${error.message}`);
      this.retryAt = Date.now() + 30_000;
    });

    this.subscriber = new Redis(url, {
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      retryStrategy: () => null,
    });
    this.subscriber.on('error', (error: Error) => {
      this.logger.warn(`Redis subscriber error: ${error.message}`);
    });
    this.subscriber.on('message', (channel: string, message: string) => {
      for (const handler of this.handlers.get(channel) ?? []) {
        try {
          handler(message);
        } catch (error) {
          this.logger.warn(`Redis message handler failed: ${String(error)}`);
        }
      }
    });
  }

  async onModuleInit(): Promise<void> {
    await this.ready();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client && this.client.status !== 'end') {
      await this.client.quit().catch(() => undefined);
    }
    if (this.subscriber && this.subscriber.status !== 'end') {
      await this.subscriber.quit().catch(() => undefined);
    }
  }

  /** Attempts a connection when Redis is configured; `false` means fallback memory. */
  ensureConnected(): Promise<boolean> {
    return this.ready();
  }

  /** `true` when the calls below talk to Redis rather than to memory. */
  get distributed(): boolean {
    return this.client !== null && this.client.status === 'ready';
  }

  private async ready(): Promise<boolean> {
    if (!this.client) {
      return false;
    }
    if (this.client.status === 'ready') {
      return true;
    }
    if (this.connecting) {
      return (await this.connecting) ?? false;
    }
    if (Date.now() < this.retryAt) {
      return false;
    }

    this.connecting = this.client
      .connect()
      .then(() => true)
      .catch((error: Error) => {
        this.logger.warn(`Redis is unavailable: ${error.message}`);
        this.retryAt = Date.now() + 30_000;
        return false;
      })
      .finally(() => {
        this.connecting = null;
      });
    return this.connecting;
  }

  /**
   * Publishes a message to every process subscribed to `channel`. Returns the
   * number of Redis subscribers reached, or `null` when Redis is unavailable so
   * the caller can fall back to local delivery.
   */
  async publish(channel: string, message: string): Promise<number | null> {
    if (!(await this.ready())) {
      return null;
    }
    try {
      return await this.client!.publish(channel, message);
    } catch (error) {
      this.report(error);
      return null;
    }
  }

  /** Subscribes to a pub/sub channel; returns an unsubscribe function. */
  async subscribe(
    channel: string,
    handler: (message: string) => void,
  ): Promise<() => void> {
    let handlers = this.handlers.get(channel);
    if (!handlers) {
      handlers = new Set();
      this.handlers.set(channel, handlers);
    }
    handlers.add(handler);

    if ((await this.ready()) && (await this.ensureSubscriber())) {
      if (!this.subscribedChannels.has(channel)) {
        try {
          await this.subscriber!.subscribe(channel);
          this.subscribedChannels.add(channel);
        } catch (error) {
          this.report(error);
        }
      }
    }

    return () => {
      handlers?.delete(handler);
    };
  }

  private async ensureSubscriber(): Promise<boolean> {
    if (!this.subscriber) {
      return false;
    }
    if (this.subscriber.status === 'ready') {
      return true;
    }
    if (this.subscriberConnecting) {
      return this.subscriberConnecting;
    }
    this.subscriberConnecting = this.subscriber
      .connect()
      .then(() => true)
      .catch((error: Error) => {
        this.logger.warn(`Redis subscriber unavailable: ${error.message}`);
        return false;
      })
      .finally(() => {
        this.subscriberConnecting = null;
      });
    return this.subscriberConnecting;
  }

  async get(key: string): Promise<string | null> {
    if (await this.ready()) {
      try {
        return await this.client!.get(key);
      } catch (error) {
        this.report(error);
      }
    }
    const entry = this.values.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAt !== undefined && entry.expiresAt <= Date.now()) {
      this.values.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlMs?: number): Promise<void> {
    if (await this.ready()) {
      try {
        if (ttlMs === undefined) {
          await this.client!.set(key, value);
        } else {
          await this.client!.set(key, value, 'PX', ttlMs);
        }
        return;
      } catch (error) {
        this.report(error);
      }
    }
    this.values.set(key, {
      value,
      expiresAt: ttlMs === undefined ? undefined : Date.now() + ttlMs,
    });
  }

  async del(key: string): Promise<void> {
    if (await this.ready()) {
      try {
        await this.client!.del(key);
      } catch (error) {
        this.report(error);
      }
    }
    this.values.delete(key);
  }

  async exists(key: string): Promise<boolean> {
    if (await this.ready()) {
      try {
        return (await this.client!.exists(key)) === 1;
      } catch (error) {
        this.report(error);
      }
    }
    const entry = this.values.get(key);
    if (entry) {
      if (entry.expiresAt !== undefined && entry.expiresAt <= Date.now()) {
        this.values.delete(key);
        return false;
      }
      return true;
    }
    return (this.hashes.get(key)?.size ?? 0) > 0;
  }

  async hset(key: string, field: string, value: string): Promise<void> {
    if (await this.ready()) {
      try {
        await this.client!.hset(key, field, value);
        return;
      } catch (error) {
        this.report(error);
      }
    }
    this.hash(key).set(field, value);
  }

  async hsetMany(key: string, entries: Record<string, string>): Promise<void> {
    if (Object.keys(entries).length === 0) {
      return;
    }
    if (await this.ready()) {
      try {
        await this.client!.hset(key, entries);
        return;
      } catch (error) {
        this.report(error);
      }
    }
    const hash = this.hash(key);
    for (const [field, value] of Object.entries(entries)) {
      hash.set(field, value);
    }
  }

  async hdel(key: string, field: string): Promise<void> {
    if (await this.ready()) {
      try {
        await this.client!.hdel(key, field);
      } catch (error) {
        this.report(error);
      }
    }
    this.hashes.get(key)?.delete(field);
  }

  async hgetall(key: string): Promise<Record<string, string>> {
    if (await this.ready()) {
      try {
        return await this.client!.hgetall(key);
      } catch (error) {
        this.report(error);
      }
    }
    return Object.fromEntries(this.hashes.get(key) ?? []);
  }

  async hvals(key: string): Promise<string[]> {
    if (await this.ready()) {
      try {
        return await this.client!.hvals(key);
      } catch (error) {
        this.report(error);
      }
    }
    return [...(this.hashes.get(key)?.values() ?? [])];
  }

  private hash(key: string): Map<string, string> {
    let hash = this.hashes.get(key);
    if (!hash) {
      hash = new Map();
      this.hashes.set(key, hash);
    }
    return hash;
  }

  private report(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.warn(`Redis operation failed, using memory: ${message}`);
    this.retryAt = Date.now() + 30_000;
  }
}
