import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { foldPlacements, HistoryService } from './history.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

describe('foldPlacements', () => {
  it('keeps the latest placement per coordinate', () => {
    expect(
      foldPlacements([
        { x: 1, y: 2, color: 3 },
        { x: 4, y: 5, color: 6 },
        { x: 1, y: 2, color: 9 },
      ]).sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    ).toEqual([
      [1, 2, 9],
      [4, 5, 6],
    ]);
  });

  it('folds an empty log to an empty canvas', () => {
    expect(foldPlacements([])).toEqual([]);
  });
});

function row(id: number) {
  return {
    id,
    x: 1,
    y: 2,
    color: 3,
    userId: 'user-1',
    teamId: null,
    previousColor: null,
    previousUserId: null,
    placedAt: new Date('2026-01-02T00:00:00.000Z'),
    user: { username: 'alice' },
  };
}

describe('HistoryService', () => {
  it('feed pages newest-first with a cursor', async () => {
    const prisma = {
      pixelHistory: {
        findMany: vi.fn().mockResolvedValue([row(9), row(8), row(7)]),
      },
    };
    const service = new HistoryService(
      prisma as unknown as PrismaService,
    );

    const page = await service.feed({ limit: '2', cursor: '10' });

    expect(page.items.map((item) => item.id)).toEqual([9, 8]);
    expect(page.items[0].username).toBe('alice');
    expect(page.nextCursor).toBe(8);
    expect(prisma.pixelHistory.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { lt: 10 } },
        orderBy: { id: 'desc' },
        take: 3,
      }),
    );
  });

  it('rejects out-of-canvas coordinates for pixel history', async () => {
    const prisma = { pixelHistory: { findMany: vi.fn() } };
    const service = new HistoryService(
      prisma as unknown as PrismaService,
    );

    await expect(service.forPixel(1000, 0)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.pixelHistory.findMany).not.toHaveBeenCalled();
  });

  it('replay events page oldest-first', async () => {
    const prisma = {
      pixelHistory: {
        findMany: vi.fn().mockResolvedValue([row(1), row(2), row(3)]),
      },
    };
    const service = new HistoryService(
      prisma as unknown as PrismaService,
    );

    const page = await service.replayEvents({ limit: '2' });

    expect(page.events.map((event) => event.id)).toEqual([1, 2]);
    expect(page.nextCursor).toBe(2);
    expect(prisma.pixelHistory.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { id: 'asc' }, take: 3 }),
    );
  });
});
