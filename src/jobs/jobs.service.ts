import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job, Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { CanvasStateService } from '../canvas/canvas-state.service.js';
import { RedisService } from '../redis/redis.service.js';

const QUEUE_NAME = 'canvas-maintenance';
const REFRESH_SCHEDULER = 'canvas-cache-refresh';
const REFRESH_INTERVAL_MS = 10 * 60 * 1000;

/**
 * Background work that does not belong on a request path. BullMQ is enabled
 * when Redis is reachable; without Redis the app runs synchronously and simply
 * skips periodic maintenance.
 */
@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private queue?: Queue;
  private worker?: Worker;
  private queueConnection?: Redis;
  private workerConnection?: Redis;

  constructor(
    private readonly config: ConfigService,
    private readonly redis: RedisService,
    private readonly canvas: CanvasStateService,
  ) {}

  async onModuleInit(): Promise<void> {
    const url = this.config.get<string>('REDIS_URL');
    if (!url || !(await this.redis.ensureConnected())) {
      this.logger.log('Redis unavailable: background maintenance disabled');
      return;
    }

    try {
      this.queueConnection = new Redis(url, { maxRetriesPerRequest: null });
      this.workerConnection = new Redis(url, { maxRetriesPerRequest: null });

      this.queue = new Queue(QUEUE_NAME, {
        connection: this.queueConnection,
      });
      const queue = this.queue;
      this.worker = new Worker(QUEUE_NAME, (job) => this.process(job), {
        connection: this.workerConnection,
      });
      this.worker.on('failed', (job, error) => {
        this.logger.warn(
          `Background job ${job?.name ?? 'unknown'} failed: ${
            error instanceof Error ? error.stack ?? error.message : String(error)
          }`,
        );
      });

      await queue.upsertJobScheduler(
        REFRESH_SCHEDULER,
        { every: REFRESH_INTERVAL_MS },
        { name: 'refresh-canvas-cache', data: {} },
      );
      // Refresh after startup so the cache build never races database
      // initialization (and the scheduler's own cadence handles steady state).
      setTimeout(() => {
        void queue
          .add('refresh-canvas-cache', {}, {
            removeOnComplete: true,
            removeOnFail: 20,
          })
          .catch((error: unknown) => {
            this.logger.warn(
              `Could not enqueue initial cache refresh: ${
                error instanceof Error ? error.message : String(error)
              }`,
            );
          });
      }, 2_000);
      this.logger.log('Canvas maintenance background job scheduled');
    } catch (error) {
      this.logger.warn(
        `Could not start background jobs: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      await this.close();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.close();
  }

  private async process(job: Job): Promise<void> {
    if (job.name === 'refresh-canvas-cache') {
      await this.canvas.refreshCache();
    }
  }

  private async close(): Promise<void> {
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
    this.queueConnection?.disconnect();
    this.workerConnection?.disconnect();
    this.worker = undefined;
    this.queue = undefined;
    this.queueConnection = undefined;
    this.workerConnection = undefined;
  }
}
