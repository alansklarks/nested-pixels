import { describe, expect, it, vi } from 'vitest';
import { rankLeaderboard, StatsService } from './stats.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

describe('rankLeaderboard', () => {
  it('orders by placements, owned pixels, then username', () => {
    const ranked = rankLeaderboard([
      { userId: 'b', username: 'bob', placements: 10, pixelsOwned: 3, team: null },
      { userId: 'a', username: 'amy', placements: 10, pixelsOwned: 3, team: null },
      { userId: 'c', username: 'cam', placements: 10, pixelsOwned: 9, team: null },
      { userId: 'd', username: 'dan', placements: 12, pixelsOwned: 0, team: null },
    ]);

    expect(ranked.map((entry) => [entry.rank, entry.username])).toEqual([
      [1, 'dan'],
      [2, 'cam'],
      [3, 'amy'],
      [4, 'bob'],
    ]);
  });
});

function setup() {
  const prisma = {
    user: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'user-1',
        username: 'alice',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
    },
    pixelHistory: {
      aggregate: vi.fn().mockResolvedValue({
        _count: { _all: 7 },
        _min: { placedAt: new Date('2026-01-02T00:00:00.000Z') },
        _max: { placedAt: new Date('2026-01-03T00:00:00.000Z') },
      }),
      count: vi.fn().mockResolvedValue(2),
      groupBy: vi.fn().mockResolvedValue([
        { color: 5, _count: { _all: 4 } },
        { color: 9, _count: { _all: 3 } },
      ]),
    },
    pixel: { count: vi.fn().mockResolvedValue(6), groupBy: vi.fn() },
    dailyChallengeCompletion: { count: vi.fn().mockResolvedValue(1) },
    teamMember: {
      findUnique: vi.fn().mockResolvedValue({
        team: { id: 'team-1', name: 'Red' },
      }),
    },
    $queryRaw: vi.fn().mockResolvedValue([{ quadrants: 3 }]),
  };
  const service = new StatsService(prisma as unknown as PrismaService);
  return { service, prisma };
}

describe('StatsService.userStats', () => {
  it('combines lifetime counts, favorite color and team', async () => {
    const { service } = setup();

    await expect(service.userStats('user-1')).resolves.toMatchObject({
      username: 'alice',
      placements: 7,
      pixelsOwned: 6,
      overwrites: 2,
      distinctColors: 2,
      favoriteColor: 5,
      quadrants: 3,
      dailyCompletions: 1,
      team: { id: 'team-1', name: 'Red' },
    });
  });

  it('counts overwrites of others only', async () => {
    const { service, prisma } = setup();

    await service.userStats('user-1');

    expect(prisma.pixelHistory.count).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        AND: [
          { previousUserId: { not: null } },
          { previousUserId: { not: 'user-1' } },
        ],
      },
    });
  });

  it('returns null for an unknown user', async () => {
    const { service, prisma } = setup();
    prisma.user.findUnique.mockResolvedValue(null);

    await expect(service.userStats('ghost')).resolves.toBeNull();
  });
});
