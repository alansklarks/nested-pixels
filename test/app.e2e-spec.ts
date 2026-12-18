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
    await cleanDatabase();
    await redis.del('canvas:pixels');
    await redis.del('canvas:pixels:loaded');
  });

  async function cleanDatabase(): Promise<void> {
    await prisma.competitionEntry.deleteMany();
    await prisma.competition.deleteMany();
    await prisma.team.deleteMany();
    await prisma.pixelHistory.deleteMany();
    await prisma.pixel.deleteMany();
    await prisma.dailyChallengeCompletion.deleteMany();
    await prisma.userAchievement.deleteMany();
    await prisma.user.deleteMany();
  }

  afterAll(async () => {
    for (const socket of sockets) {
      socket.disconnect();
    }
    if (app) {
      await cleanDatabase();
      await app.close();
    }
  });

  let counter = 0;
  const unique = () => `${Date.now()}-${counter++}`;

  // Phase 5 tests share two accounts: registration is throttled per minute,
  // so creating fresh users per test would trip the rate limit.
  let phase5Alice: Auth;
  let phase5Bob: Auth;
  let phase5TeamId: string;

  /** Rewinds a user's cooldown so a test can place again immediately. */
  async function allowPlacement(userId: string): Promise<void> {
    await prisma.user.update({
      where: { id: userId },
      data: { lastPlacedAt: new Date(Date.now() - 60_000) },
    });
  }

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

  it('tracks teams, stats, history and replay from placements', async () => {
    phase5Alice = await register();
    phase5Bob = await register();
    const alice = phase5Alice;
    const bob = phase5Bob;
    const aliceAuth = `Bearer ${alice.accessToken}`;
    const bobAuth = `Bearer ${bob.accessToken}`;
    const teamName = `Reds-${unique()}`;

    const created = await request(app.getHttpServer())
      .post('/teams')
      .set('Authorization', aliceAuth)
      .send({ name: teamName })
      .expect(201);
    expect(created.body.members).toMatchObject([
      { username: alice.user.username, role: 'owner' },
    ]);
    phase5TeamId = created.body.id as string;

    await request(app.getHttpServer())
      .post('/teams')
      .set('Authorization', aliceAuth)
      .send({ name: `Other-${unique()}` })
      .expect(409);

    await request(app.getHttpServer())
      .post(`/teams/${created.body.id}/join`)
      .set('Authorization', bobAuth)
      .expect(200);

    // Bob cannot also create a team while he belongs to one.
    await request(app.getHttpServer())
      .post('/teams')
      .set('Authorization', bobAuth)
      .send({ name: `Blues-${unique()}` })
      .expect(409);

    const first = await request(app.getHttpServer())
      .post('/pixels')
      .set('Authorization', aliceAuth)
      .send({ x: 10, y: 10, color: 5 })
      .expect(201);
    expect(first.body.unlockedAchievements).toContain('first-steps');

    await allowPlacement(alice.user.id);
    await request(app.getHttpServer())
      .post('/pixels')
      .set('Authorization', aliceAuth)
      .send({ x: 11, y: 10, color: 5 })
      .expect(201);

    // Bob overwrites Alice's pixel; the history log keeps both placements.
    await request(app.getHttpServer())
      .post('/pixels')
      .set('Authorization', bobAuth)
      .send({ x: 10, y: 10, color: 7 })
      .expect(201);

    const pixelHistory = await request(app.getHttpServer())
      .get('/history/pixel?x=10&y=10')
      .expect(200);
    expect(pixelHistory.body).toHaveLength(2);
    expect(pixelHistory.body[0]).toMatchObject({
      username: bob.user.username,
      color: 7,
      previousColor: 5,
      previousUserId: alice.user.id,
    });
    expect(pixelHistory.body[1]).toMatchObject({
      username: alice.user.username,
      previousColor: null,
    });

    const aliceFeed = await request(app.getHttpServer())
      .get(`/history?userId=${alice.user.id}`)
      .expect(200);
    expect(aliceFeed.body.items).toHaveLength(2);
    expect(aliceFeed.body.items[0].teamId).toBe(created.body.id);

    const replay = await request(app.getHttpServer())
      .get('/replay/events?limit=3')
      .expect(200);
    const ids = (replay.body.events as Array<{ id: number }>).map(
      (event) => event.id,
    );
    expect(ids).toEqual([...ids].sort((a, b) => a - b));

    const ancient = await request(app.getHttpServer())
      .get('/replay/canvas?at=2000-01-01T00:00:00.000Z')
      .expect(200);
    expect(ancient.body.pixels).toEqual([]);
    expect(ancient.body.appliedEvents).toBe(0);

    const asOfNow = await request(app.getHttpServer())
      .get(`/replay/canvas?at=${new Date(Date.now() + 60_000).toISOString()}`)
      .expect(200);
    expect(asOfNow.body.pixels).toContainEqual([10, 10, 7]);
    expect(asOfNow.body.pixels).toContainEqual([11, 10, 5]);

    const aliceStats = await request(app.getHttpServer())
      .get('/stats/me')
      .set('Authorization', aliceAuth)
      .expect(200);
    expect(aliceStats.body).toMatchObject({
      placements: 2,
      pixelsOwned: 1,
      overwrites: 0,
      team: { id: created.body.id, name: teamName },
    });

    const bobStats = await request(app.getHttpServer())
      .get(`/stats/users/${bob.user.id}`)
      .expect(200);
    expect(bobStats.body).toMatchObject({ placements: 1, overwrites: 1 });

    const board = await request(app.getHttpServer())
      .get('/stats/leaderboard?window=all&limit=50')
      .expect(200);
    const placements = (board.body.entries as Array<{ placements: number }>).map(
      (entry) => entry.placements,
    );
    expect(placements).toEqual([...placements].sort((a, b) => b - a));
    expect(
      (board.body.entries as Array<{ username: string }>).map(
        (entry) => entry.username,
      ),
    ).toContain(alice.user.username);

    const achievements = await request(app.getHttpServer())
      .get('/achievements/me')
      .set('Authorization', aliceAuth)
      .expect(200);
    const firstSteps = (
      achievements.body.achievements as Array<{
        key: string;
        unlocked: boolean;
      }>
    ).find((entry) => entry.key === 'first-steps');
    expect(firstSteps?.unlocked).toBe(true);

    const teams = await request(app.getHttpServer()).get('/teams').expect(200);
    expect(teams.body).toContainEqual(
      expect.objectContaining({
        id: created.body.id,
        memberCount: 2,
        placements: 3,
      }),
    );
  });

  it('promotes a new owner when the owner leaves, and deletes an empty team', async () => {
    // Continues the previous test: Alice owns the shared Phase 5 team and
    // Bob is its only other member.
    await request(app.getHttpServer())
      .post('/teams/leave')
      .set('Authorization', `Bearer ${phase5Alice.accessToken}`)
      .expect(200);

    const afterLeave = await request(app.getHttpServer())
      .get(`/teams/${phase5TeamId}`)
      .expect(200);
    expect(afterLeave.body.members).toMatchObject([
      { username: phase5Bob.user.username, role: 'owner' },
    ]);

    await request(app.getHttpServer())
      .post('/teams/leave')
      .set('Authorization', `Bearer ${phase5Bob.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/teams/${phase5TeamId}`)
      .expect(404);
  });

  it('completes the daily challenge and scores a competition', async () => {
    // Bob is teamless after the previous test, which the competition flow
    // below relies on; Alice plays the part of the teamless entrant.
    const pia = phase5Bob;
    const piaAuth = `Bearer ${pia.accessToken}`;

    const today = await request(app.getHttpServer())
      .get('/challenges/today')
      .set('Authorization', piaAuth)
      .expect(200);
    expect(today.body.date).toBe(new Date().toISOString().slice(0, 10));
    expect(today.body.target).toBeGreaterThanOrEqual(1);

    const { region, color, target } = today.body as {
      region: { x: number; y: number };
      color: number;
      target: number;
    };
    await allowPlacement(pia.user.id);
    for (let index = 0; index < target; index += 1) {
      await request(app.getHttpServer())
        .post('/pixels')
        .set('Authorization', piaAuth)
        .send({ x: region.x + index, y: region.y, color })
        .expect(201);
      await allowPlacement(pia.user.id);
    }

    const mine = await request(app.getHttpServer())
      .get('/challenges/me')
      .set('Authorization', piaAuth)
      .expect(200);
    expect(mine.body.today.completed).toBe(true);
    expect(mine.body.totalCompletions).toBeGreaterThanOrEqual(1);

    const achievements = await request(app.getHttpServer())
      .get('/achievements/me')
      .set('Authorization', piaAuth)
      .expect(200);
    const champion = (
      achievements.body.achievements as Array<{
        key: string;
        unlocked: boolean;
      }>
    ).find((entry) => entry.key === 'daily-champion');
    expect(champion?.unlocked).toBe(true);

    const teamName = `PiaTeam-${unique()}`;
    const team = await request(app.getHttpServer())
      .post('/teams')
      .set('Authorization', piaAuth)
      .send({ name: teamName })
      .expect(201);

    const endsAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const competition = await request(app.getHttpServer())
      .post('/competitions')
      .set('Authorization', piaAuth)
      .send({ title: `Cup ${unique()}`, endsAt })
      .expect(201);
    expect(competition.body.status).toBe('active');

    await request(app.getHttpServer())
      .post('/competitions')
      .set('Authorization', piaAuth)
      .send({ title: 'Already over', endsAt: new Date(Date.now() - 1000).toISOString() })
      .expect(400);

    const entered = await request(app.getHttpServer())
      .post(`/competitions/${competition.body.id}/enter`)
      .set('Authorization', piaAuth)
      .expect(200);
    expect(entered.body.standings).toMatchObject([
      { teamName, score: 0 },
    ]);

    await request(app.getHttpServer())
      .post('/pixels')
      .set('Authorization', piaAuth)
      .send({ x: 900, y: 900, color: 3 })
      .expect(201);

    const standings = await request(app.getHttpServer())
      .get(`/competitions/${competition.body.id}`)
      .expect(200);
    expect(standings.body.standings).toMatchObject([
      { rank: 1, teamId: team.body.id, teamName, score: 1 },
    ]);

    // Alice left her team in the previous test, so she cannot enter.
    await request(app.getHttpServer())
      .post(`/competitions/${competition.body.id}/enter`)
      .set('Authorization', `Bearer ${phase5Alice.accessToken}`)
      .expect(400);
  });
});
