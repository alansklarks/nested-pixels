import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  BadRequestException,
  HttpException,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Public, WsAuthenticator } from '@nestjs/authentication';
import type { Subscription } from 'rxjs';
import type { Server, Socket } from 'socket.io';
import { CanvasStateService } from './canvas-state.service.js';
import { CanvasBroadcastService } from './canvas-broadcast.service.js';
import { CooldownException } from '../pixels/cooldown.exception.js';
import { PixelEventsService } from '../pixels/pixel-events.service.js';
import { PixelsService } from '../pixels/pixels.service.js';
import { placePixelSchema } from '../pixels/pixels.schemas.js';
import { PresenceService } from '../presence/presence.service.js';
import type { PublicUser } from '../users/user.types.js';

interface SocketData {
  user?: PublicUser;
  identity?: string;
  rate: { count: number; resetAt: number };
}

type CanvasSocket = Socket & { data: SocketData };

interface PlaceAck {
  ok: boolean;
  code?: string;
  message?: string;
  remainingMs?: number;
  issues?: string[];
  placement?: {
    x: number;
    y: number;
    color: number;
    placedAt: Date;
    cooldownMs: number;
    unlockedAchievements?: string[];
  };
}

const MESSAGE_WINDOW_MS = 10_000;
const MESSAGE_LIMIT = 20;

@WebSocketGateway({
  namespace: '/canvas',
  cors: { origin: true, credentials: true },
})
export class CanvasGateway
  implements
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnModuleInit,
    OnModuleDestroy
{
  private readonly logger = new Logger(CanvasGateway.name);
  private subscription?: Subscription;

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly wsAuth: WsAuthenticator,
    private readonly canvas: CanvasStateService,
    private readonly pixels: PixelsService,
    private readonly pixelEvents: PixelEventsService,
    private readonly presence: PresenceService,
    private readonly broadcast: CanvasBroadcastService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.broadcast.start();
    this.broadcast.on((event) => {
      if (event.type === 'pixel:placed') {
        this.server?.emit('pixel:placed', event.payload);
      } else {
        this.server?.emit('presence:update', event.payload);
      }
    });

    // Both the WebSocket handler and POST /pixels go through PixelsService,
    // so listening to its events keeps every connected client in sync
    // whichever transport placed the pixel.
    this.subscription = this.pixelEvents.placed$.subscribe((event) => {
      void this.broadcast
        .emit({
          type: 'pixel:placed',
          payload: {
            x: event.x,
            y: event.y,
            color: event.color,
            username: event.username,
            placedAt: event.placedAt.toISOString(),
          },
        })
        .catch((error: unknown) => {
          this.logger.warn(`Could not broadcast pixel: ${String(error)}`);
        });
    });
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
  }

  async handleConnection(client: CanvasSocket): Promise<void> {
    const token = client.handshake.auth?.token;
    const result = await this.wsAuth.authenticateConnection(client, undefined, {
      required: Boolean(token),
    });
    if (!client.connected) {
      return;
    }

    const user = result?.user as PublicUser | undefined;
    client.data.user = user;
    client.data.identity = user ? `user:${user.id}` : `guest:${client.id}`;
    client.data.rate = { count: 0, resetAt: Date.now() + MESSAGE_WINDOW_MS };

    try {
      const online = await this.presence.add(client.id, client.data.identity);
      const state = await this.canvas.getState();
      const cooldown = user
        ? await this.pixels.cooldown(user.id)
        : { remainingMs: 0, cooldownMs: this.pixels.cooldownDuration };

      client.emit('canvas:init', {
        ...state,
        online,
        user: user ?? null,
        cooldown,
      });
      await this.broadcast.emit({
        type: 'presence:update',
        payload: { online },
      });
    } catch (error) {
      this.logger.error(
        `Could not initialise a canvas connection: ${String(error)}`,
      );
      client.disconnect(true);
    }
  }

  async handleDisconnect(client: CanvasSocket): Promise<void> {
    try {
      const online = await this.presence.remove(client.id);
      await this.broadcast.emit({
        type: 'presence:update',
        payload: { online },
      });
    } catch (error) {
      this.logger.warn(
        `Could not remove a disconnected socket: ${String(error)}`,
      );
    }
  }

  @Public()
  @SubscribeMessage('canvas:sync')
  async sync() {
    const state = await this.canvas.getState();
    return { ...state, online: await this.presence.count() };
  }

  @Public()
  @SubscribeMessage('pixel:place')
  async place(
    @ConnectedSocket() client: CanvasSocket,
    @MessageBody() body: unknown,
  ): Promise<PlaceAck> {
    const user = client.data.user;
    if (!user) {
      return {
        ok: false,
        code: 'unauthorized',
        message: 'Sign in to place a pixel',
      };
    }

    if (!this.withinRateLimit(client)) {
      return {
        ok: false,
        code: 'rate_limited',
        message: 'Too many messages, slow down',
      };
    }

    const parsed = placePixelSchema.safeParse(body);
    if (!parsed.success) {
      return {
        ok: false,
        code: 'invalid',
        message: 'Invalid pixel',
        issues: parsed.error.issues.map(
          (issue) => `${issue.path.join('.')}: ${issue.message}`,
        ),
      };
    }

    try {
      const placement = await this.pixels.place(user, parsed.data);
      return { ok: true, placement };
    } catch (error) {
      return this.toAck(error);
    }
  }

  private withinRateLimit(client: CanvasSocket): boolean {
    const now = Date.now();
    const rate = client.data.rate;
    if (now >= rate.resetAt) {
      rate.count = 0;
      rate.resetAt = now + MESSAGE_WINDOW_MS;
    }
    rate.count += 1;
    return rate.count <= MESSAGE_LIMIT;
  }

  private toAck(error: unknown): PlaceAck {
    if (error instanceof CooldownException) {
      const response = error.getResponse() as { message?: string };
      return {
        ok: false,
        code: 'cooldown',
        message: response.message ?? 'Cooldown is active',
        remainingMs: error.remainingMs,
      };
    }
    if (error instanceof BadRequestException) {
      return { ok: false, code: 'invalid', message: error.message };
    }
    if (error instanceof HttpException) {
      return {
        ok: false,
        code: 'error',
        message: error.message,
      };
    }
    this.logger.error(`Pixel placement failed: ${String(error)}`);
    return {
      ok: false,
      code: 'error',
      message: 'Could not place the pixel',
    };
  }
}
