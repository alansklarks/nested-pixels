import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { CanvasStateService } from '../canvas/canvas-state.service.js';
import { CooldownException } from './cooldown.exception.js';
import { PixelEventsService } from './pixel-events.service.js';
import { PixelsService } from './pixels.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

const user = { id: 'user-1', username: 'alice' };
const input = { x: 10, y: 20, color: 5 };

function setup(options: {
  claimed?: number;
  lastPlacedAt?: Date | null;
  currentUser?: boolean;
  teamId?: string | null;
  previous?: { color: number; userId: string } | null;
  unlocked?: string[];
  achievementsFail?: boolean;
}) {
  const tx = {
    user: {
      updateMany: vi.fn().mockResolvedValue({ count: options.claimed ?? 1 }),
      findUnique: vi
        .fn()
        .mockResolvedValue(
          options.currentUser === false
            ? null
            : { lastPlacedAt: options.lastPlacedAt ?? null },
        ),
    },
    pixel: {
      findUnique: vi.fn().mockResolvedValue(options.previous ?? null),
      upsert: vi.fn().mockResolvedValue({
        x: input.x,
        y: input.y,
        color: input.color,
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
    },
    pixelHistory: {
      create: vi.fn().mockResolvedValue({ id: 1 }),
    },
  };
  const prisma = {
    $transaction: vi.fn(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    ),
    user: {
      findUnique: vi
        .fn()
        .mockResolvedValue(
          options.lastPlacedAt === undefined
            ? null
            : { lastPlacedAt: options.lastPlacedAt },
        ),
    },
  };
  const canvas = { rememberPixel: vi.fn().mockResolvedValue(undefined) };
  const events = new PixelEventsService();
  const teams = {
    teamIdOf: vi
      .fn()
      .mockResolvedValue(
        options.teamId === undefined ? 'team-1' : options.teamId,
      ),
  };
  const achievements = {
    evaluateForUser: options.achievementsFail
      ? vi.fn().mockRejectedValue(new Error('stats unavailable'))
      : vi.fn().mockResolvedValue(options.unlocked ?? []),
  };
  const config = { get: vi.fn().mockReturnValue(30_000) };

  const service = new PixelsService(
    prisma as unknown as PrismaService,
    canvas as unknown as CanvasStateService,
    events,
    teams as unknown as never,
    achievements as unknown as never,
    config as unknown as ConfigService,
  );

  return { service, tx, prisma, canvas, events, teams, achievements };
}

describe('PixelsService', () => {
  it('claims the cooldown, stores the pixel and announces it', async () => {
    const { service, tx, canvas, events } = setup({
      previous: { color: 2, userId: 'other-user' },
      unlocked: ['first-steps'],
    });

    const placed = vi.fn();
    events.placed$.subscribe(placed);

    const result = await service.place(user, input);

    expect(tx.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: user.id }),
        data: { lastPlacedAt: expect.any(Date) },
      }),
    );
    expect(tx.pixel.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { x_y: { x: input.x, y: input.y } },
        create: expect.objectContaining({ userId: user.id }),
        update: expect.objectContaining({ color: input.color }),
      }),
    );
    expect(tx.pixelHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        x: input.x,
        y: input.y,
        color: input.color,
        userId: user.id,
        teamId: 'team-1',
        previousColor: 2,
        previousUserId: 'other-user',
      }),
    });
    expect(result).toMatchObject({
      x: input.x,
      y: input.y,
      color: input.color,
      cooldownMs: 30_000,
      unlockedAchievements: ['first-steps'],
    });
    expect(canvas.rememberPixel).toHaveBeenCalledWith(
      input.x,
      input.y,
      input.color,
    );
    expect(placed).toHaveBeenCalledWith(
      expect.objectContaining({ username: user.username, color: input.color }),
    );
  });

  it('records a null team and no predecessor for a fresh pixel', async () => {
    const { service, tx } = setup({ teamId: null, previous: null });

    await service.place(user, input);

    expect(tx.pixelHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        teamId: null,
        previousColor: null,
        previousUserId: null,
      }),
    });
  });

  it('still succeeds when achievement evaluation fails after the commit', async () => {
    const { service } = setup({ achievementsFail: true });

    await expect(service.place(user, input)).resolves.toMatchObject({
      unlockedAchievements: [],
    });
  });

  it('refuses a second placement while the cooldown is running', async () => {
    const { service, tx } = setup({
      claimed: 0,
      lastPlacedAt: new Date(Date.now() - 10_000),
    });

    const error = await service
      .place(user, input)
      .catch((cause: unknown) => cause);

    expect(error).toBeInstanceOf(CooldownException);
    expect((error as CooldownException).remainingMs).toBeGreaterThan(19_000);
    expect(tx.pixel.upsert).not.toHaveBeenCalled();
  });

  it('rejects a placement whose user disappeared', async () => {
    const { service } = setup({ claimed: 0, currentUser: false });

    await expect(service.place(user, input)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it.each([
    [{ x: -1, y: 0, color: 0 }, 'Pixel is outside the canvas'],
    [{ x: 0, y: 1000, color: 0 }, 'Pixel is outside the canvas'],
    [{ x: 0, y: 0, color: 16 }, 'Unknown palette color'],
  ])('rejects invalid input %o', async (bad, message) => {
    const { service, tx } = setup({});

    await expect(service.place(user, bad)).rejects.toThrow(
      new BadRequestException(message),
    );
    expect(tx.user.updateMany).not.toHaveBeenCalled();
  });

  it('reports no remaining cooldown for a fresh account', async () => {
    const { service } = setup({ lastPlacedAt: null });

    await expect(service.cooldown(user.id)).resolves.toEqual({
      remainingMs: 0,
      cooldownMs: 30_000,
    });
  });

  it('reports the remaining cooldown', async () => {
    const { service } = setup({ lastPlacedAt: new Date(Date.now() - 5_000) });

    const state = await service.cooldown(user.id);

    expect(state.cooldownMs).toBe(30_000);
    expect(state.remainingMs).toBeGreaterThan(24_000);
    expect(state.remainingMs).toBeLessThanOrEqual(25_000);
  });
});
