import { describe, expect, it, vi } from 'vitest';
import { AchievementsService } from './achievements.service.js';
import type { UserStats } from '../stats/stats.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

function stats(overrides: Partial<UserStats> = {}): UserStats {
  return {
    userId: 'user-1',
    username: 'alice',
    memberSince: new Date('2026-01-01T00:00:00.000Z'),
    placements: 1,
    pixelsOwned: 1,
    overwrites: 0,
    distinctColors: 1,
    favoriteColor: 5,
    quadrants: 1,
    firstPlacedAt: new Date('2026-01-02T00:00:00.000Z'),
    lastPlacedAt: new Date('2026-01-02T00:00:00.000Z'),
    dailyCompletions: 0,
    team: null,
    ...overrides,
  };
}

function setup(options: {
  snapshot?: UserStats | null;
  existing?: string[];
  dailyCompletions?: number;
}) {
  const prisma = {
    userAchievement: {
      findMany: vi.fn().mockResolvedValue(
        (options.existing ?? []).map((achievementKey) => ({
          achievementKey,
          unlockedAt: new Date('2026-01-02T00:00:00.000Z'),
        })),
      ),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const statsService = {
    userStats: vi.fn().mockResolvedValue(options.snapshot === undefined ? stats() : options.snapshot),
  };
  const challenges = {
    syncTodayCompletion: vi
      .fn()
      .mockResolvedValue(options.dailyCompletions ?? 0),
  };
  const service = new AchievementsService(
    prisma as unknown as PrismaService,
    statsService as unknown as never,
    challenges as unknown as never,
  );
  return { service, prisma, statsService, challenges };
}

describe('AchievementsService', () => {
  it('unlocks newly earned achievements once', async () => {
    const { service, prisma } = setup({ existing: [] });

    await expect(service.evaluateForUser('user-1')).resolves.toEqual([
      'first-steps',
    ]);
    expect(prisma.userAchievement.createMany).toHaveBeenCalledWith({
      data: [{ userId: 'user-1', achievementKey: 'first-steps' }],
      skipDuplicates: true,
    });
  });

  it('does not re-unlock achievements the user already has', async () => {
    const { service, prisma } = setup({ existing: ['first-steps'] });

    await expect(service.evaluateForUser('user-1')).resolves.toEqual([]);
    expect(prisma.userAchievement.createMany).not.toHaveBeenCalled();
  });

  it('counts a daily completion synced during evaluation', async () => {
    const { service } = setup({ dailyCompletions: 1 });

    await expect(service.evaluateForUser('user-1')).resolves.toContain(
      'daily-champion',
    );
  });

  it('returns an empty list for a missing user without writing', async () => {
    const { service, prisma } = setup({ snapshot: null });

    await expect(service.evaluateForUser('ghost')).resolves.toEqual([]);
    expect(prisma.userAchievement.createMany).not.toHaveBeenCalled();
  });

  it('getForUser syncs, then reports progress for the whole catalog', async () => {
    const { service } = setup({
      snapshot: stats({ placements: 4 }),
      existing: ['first-steps'],
    });

    const result = await service.getForUser('user-1');

    expect(result.totalCount).toBeGreaterThan(0);
    expect(result.unlockedCount).toBe(1);
    const serial = result.achievements.find(
      (entry) => entry.key === 'serial-artist',
    );
    expect(serial).toMatchObject({ unlocked: false, current: 4, target: 10 });
  });
});
