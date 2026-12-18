import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ChallengesService } from './challenges.service.js';
import { definitionForDate } from './challenge.definition.js';
import type { PrismaService } from '../prisma/prisma.service.js';

function setup(options: { progress?: number; completions?: number }) {
  const prisma = {
    pixelHistory: { count: vi.fn().mockResolvedValue(options.progress ?? 0) },
    dailyChallengeCompletion: {
      count: vi.fn().mockResolvedValue(options.completions ?? 0),
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({
        completedAt: new Date('2026-12-15T12:00:00.000Z'),
      }),
    },
  };
  const service = new ChallengesService(
    prisma as unknown as PrismaService,
  );
  return { service, prisma };
}

const DATE = '2026-12-15';

describe('ChallengesService', () => {
  it('reports progress without recording a completion below target', async () => {
    const definition = definitionForDate(DATE);
    const { service, prisma } = setup({ progress: definition.target - 1 });

    const status = await service.statusFor(DATE, 'user-1');

    expect(status.progress).toBe(definition.target - 1);
    expect(status.completed).toBe(false);
    expect(prisma.dailyChallengeCompletion.create).not.toHaveBeenCalled();
    expect(prisma.pixelHistory.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        userId: 'user-1',
        color: definition.color,
        x: {
          gte: definition.region.x,
          lt: definition.region.x + definition.region.width,
        },
      }),
    });
  });

  it('records the completion when the target is reached', async () => {
    const definition = definitionForDate(DATE);
    const { service, prisma } = setup({ progress: definition.target });

    const status = await service.statusFor(DATE, 'user-1');

    expect(status.completed).toBe(true);
    expect(status.completedAt).toEqual(
      new Date('2026-12-15T12:00:00.000Z'),
    );
    expect(prisma.dailyChallengeCompletion.create).toHaveBeenCalledWith({
      data: { userId: 'user-1', date: DATE },
      select: { completedAt: true },
    });
  });

  it('returns null progress for guests', async () => {
    const { service, prisma } = setup({});

    const status = await service.statusFor(DATE);

    expect(status.progress).toBeNull();
    expect(status.completed).toBeNull();
    expect(prisma.pixelHistory.count).not.toHaveBeenCalled();
  });

  it('rejects impossible calendar dates', async () => {
    const { service } = setup({});

    await expect(service.statusFor('2026-02-30')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.statusFor('15-12-2026')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
