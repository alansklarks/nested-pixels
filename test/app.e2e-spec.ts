import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { execSync } from 'node:child_process';
import request from 'supertest';
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { RedisService } from '../src/redis/redis.service.js';

interface Auth {
  accessToken: string;
  user: { id: string; email: string; username: string };
}

interface InitState {
  width: number;
  height: number;
  palette: string[];
  pixels: Array<[number, number, number]>;
  online: number;
  user: { id: string; username: string } | null;
  cooldown: { remainingMs: number; cooldownMs: number };
}

describe('Pixel Canvas (e2e)', () => {
  let app: INestApplication;
  let url: string;
  let prisma: PrismaService;
  let redis: RedisService;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    execSync('npx prisma migrate deploy', {
      cwd: new URL('..', import.meta.url).pathname,
      stdio: 'ignore',
    });

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      // scrypt at its production cost would make this suite needlessly slow.
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();

    app = moduleFixture.createNestApplication();
    app.useWebSocketAdapter(new IoAdapter(app));
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.listen(0);
    url = await app.getUrl();

    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    await prisma.pixel.deleteMany();
    await prisma.user.deleteMany();
    await redis.del('canvas:pixels');
    await redis.del('canvas:pixels:loaded');
  });

  afterAll(async () => {
    for (const socket of sockets) {
      socket.disconnect();
    }
    if (app) {
      await prisma.pixel.deleteMany();
      await prisma.user.deleteMany();
      await app.close();
    }
  });

  let counter = 0;
  const unique = () => `${Date.now()}-${counter++}`;

  async function register(): Promise<Auth> {
    const suffix = unique();
    const response = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        email: `player-${suffix}@example.com`,
        username: `player_${suffix.replaceAll('-', '_')}`.slice(0, 20),
        password: 'password123',
      })
      .expect(201);
    return response.body as Auth;
  }

  async function connect(token?: string): Promise<{
    socket: Socket;
    state: InitState;
  }> {
    const socket = io(`${url}/canvas`, {
      auth: token ? { token } : {},
      transports: ['websocket'],
      forceNew: true,
    });
    sockets.push(socket);

    const state = await new Promise<InitState>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('canvas:init timed out')),
        5_000,
      );
      socket.once('canvas:init', (value: InitState) => {
        clearTimeout(timer);
        resolve(value);
      });
      socket.once('connect_error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });

    return { socket, state };
  }

  function placeOverSocket(
    socket: Socket,
    pixel: { x: number; y: number; color: number },
  ): Promise<{
    ok: boolean;
    code?: string;
    placement?: { cooldownMs: number };
  }> {
    return new Promise((resolve) => {
      socket.emit('pixel:place', pixel, resolve);
    });
  }

  it('reports health and the public canvas', async () => {
    const health = await request(app.getHttpServer())
      .get('/health')
      .expect(200);
    expect(health.body.status).toBe('ok');

    const canvas = await request(app.getHttpServer())
      .get('/canvas')
      .expect(200);
    expect(canvas.body).toMatchObject({
      width: 1000,
      height: 1000,
    });
    expect(canvas.body.palette).toHaveLength(16);
    expect(Array.isArray(canvas.body.pixels)).toBe(true);
  });

  it('registers, signs in and rejects duplicate accounts', async () => {
    const account = await register();

    const me = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${account.accessToken}`)
      .expect(200);
    expect(me.body.user).toMatchObject({
      id: account.user.id,
      email: account.user.email,
      username: account.user.username,
    });

    await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        email: account.user.email,
        username: `other_${unique().replaceAll('-', '_')}`.slice(0, 20),
        password: 'password123',
      })
      .expect(409);

    const wrong = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: account.user.email, password: 'wrong-password' })
      .expect(401);
    expect(wrong.body.message).toBe('Invalid email or password');

    const signedIn = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: account.user.email, password: 'password123' })
      .expect(200);
    expect(signedIn.body.user.id).toBe(account.user.id);
  });

  it('requires authentication to place a pixel and enforces the cooldown', async () => {
    await request(app.getHttpServer())
      .post('/pixels')
      .send({ x: 1, y: 1, color: 1 })
      .expect(401);

    const account = await register();
    const auth = `Bearer ${account.accessToken}`;

    await request(app.getHttpServer())
      .post('/pixels')
      .set('Authorization', auth)
      .send({ x: 1, y: 1, color: 1 })
      .expect(201);

    const blocked = await request(app.getHttpServer())
      .post('/pixels')
      .set('Authorization', auth)
      .send({ x: 2, y: 2, color: 2 })
      .expect(429);
    expect(blocked.body.remainingMs).toBeGreaterThan(0);

    await request(app.getHttpServer())
      .post('/pixels')
      .set('Authorization', auth)
      .send({ x: 1000, y: 2, color: 2 })
      .expect(400);

    const cooldown = await request(app.getHttpServer())
      .get('/pixels/cooldown')
      .set('Authorization', auth)
      .expect(200);
    expect(cooldown.body.remainingMs).toBeGreaterThan(0);

    const canvas = await request(app.getHttpServer())
      .get('/canvas')
      .expect(200);
    expect(canvas.body.pixels).toContainEqual([1, 1, 1]);
  });

  it('lets a second user overwrite a pixel; the latest placement wins', async () => {
    const first = await register();
    const second = await register();

    await request(app.getHttpServer())
      .post('/pixels')
      .set('Authorization', `Bearer ${first.accessToken}`)
      .send({ x: 50, y: 60, color: 3 })
      .expect(201);

    await request(app.getHttpServer())
      .post('/pixels')
      .set('Authorization', `Bearer ${second.accessToken}`)
      .send({ x: 50, y: 60, color: 9 })
      .expect(201);

    const canvas = await request(app.getHttpServer())
      .get('/canvas')
      .expect(200);
    const pixel = (canvas.body.pixels as Array<[number, number, number]>).find(
      ([x, y]) => x === 50 && y === 60,
    );
    expect(pixel).toEqual([50, 60, 9]);
  });

  it('synchronous placements from the same user cannot both pass', async () => {
    const account = await register();
    const auth = `Bearer ${account.accessToken}`;

    const results = await Promise.all([
      request(app.getHttpServer())
        .post('/pixels')
        .set('Authorization', auth)
        .send({ x: 70, y: 80, color: 4 }),
      request(app.getHttpServer())
        .post('/pixels')
        .set('Authorization', auth)
        .send({ x: 71, y: 81, color: 5 }),
    ]);

    const statuses = results
      .map((result) => result.status)
      .sort((a, b) => a - b);
    expect(statuses).toEqual([201, 429]);
  });

  it('broadcasts WebSocket placements and lets guests watch', async () => {
    const account = await register();
    const guest = await connect();
    expect(guest.state.online).toBeGreaterThanOrEqual(1);
    expect(guest.state.user).toBeNull();

    const guestAck = await placeOverSocket(guest.socket, {
      x: 5,
      y: 5,
      color: 1,
    });
    expect(guestAck).toMatchObject({ ok: false, code: 'unauthorized' });

    const player = await connect(account.accessToken);
    expect(player.state.user).toMatchObject({
      id: account.user.id,
      username: account.user.username,
    });

    const broadcast = new Promise<{
      x: number;
      y: number;
      color: number;
      username: string;
    }>((resolve) => {
      guest.socket.once('pixel:placed', resolve);
    });

    const ack = await placeOverSocket(player.socket, {
      x: 120,
      y: 130,
      color: 12,
    });
    expect(ack).toMatchObject({ ok: true });
    expect(ack.placement?.cooldownMs).toBe(30_000);

    await expect(broadcast).resolves.toMatchObject({
      x: 120,
      y: 130,
      color: 12,
      username: account.user.username,
    });

    guest.socket.disconnect();
    player.socket.disconnect();
  });
});
