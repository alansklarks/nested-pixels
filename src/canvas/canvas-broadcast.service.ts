import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { RedisService } from '../redis/redis.service.js';

export interface PixelPlacedPayload {
  x: number;
  y: number;
  color: number;
  username: string;
  placedAt: string;
}

export interface PresencePayload {
  online: number;
}

export type CanvasBroadcastEvent =
  | { type: 'pixel:placed'; payload: PixelPlacedPayload }
  | { type: 'presence:update'; payload: PresencePayload };

const CHANNEL = 'canvas:events';

type Listener = (event: CanvasBroadcastEvent) => void;

/**
 * Fans canvas events out to every gateway instance. With Redis configured the
 * event travels over pub/sub so clients connected to another instance receive
 * it too; without Redis (or when Redis is unavailable) it is delivered locally.
 */
@Injectable()
export class CanvasBroadcastService implements OnModuleDestroy {
  private readonly logger = new Logger(CanvasBroadcastService.name);
  private readonly listeners = new Set<Listener>();
  private unsubscribe?: () => void;
  private starting?: Promise<void>;

  constructor(private readonly redis: RedisService) {}

  async start(): Promise<void> {
    this.starting ??= this.redis
      .subscribe(CHANNEL, (message) => this.receive(message))
      .then((unsubscribe) => {
        this.unsubscribe = unsubscribe;
      });
    await this.starting;
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
  }

  on(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async emit(event: CanvasBroadcastEvent): Promise<void> {
    const receivers = await this.redis.publish(CHANNEL, JSON.stringify(event));
    // If Redis reached at least one subscriber it also reaches this process
    // through the subscription above. Otherwise deliver directly.
    if (receivers === null || receivers === 0) {
      this.dispatch(event);
    }
  }

  private receive(message: string): void {
    try {
      this.dispatch(JSON.parse(message) as CanvasBroadcastEvent);
    } catch (error) {
      this.logger.warn(`Ignoring malformed canvas event: ${String(error)}`);
    }
  }

  private dispatch(event: CanvasBroadcastEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        this.logger.warn(`Canvas event listener failed: ${String(error)}`);
      }
    }
  }
}
