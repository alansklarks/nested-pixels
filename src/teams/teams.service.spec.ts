import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { TeamsService } from './teams.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

function setup(options: {
  membership?: { teamId: string; role?: string } | null;
  remaining?: Array<{ userId: string }>;
}) {
  const tx = {
    teamMember: {
      delete: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue(options.remaining ?? []),
      update: vi.fn().mockResolvedValue({}),
    },
    team: { delete: vi.fn().mockResolvedValue({}) },
  };
  const prisma = {
    team: {
      findUnique: vi.fn().mockResolvedValue({ id: 'team-1' }),
      create: vi.fn(),
    },
    teamMember: {
      findUnique: vi
        .fn()
        .mockResolvedValue(
          options.membership === null
            ? null
            : { teamId: 'team-1', role: 'member', ...options.membership },
        ),
      create: vi.fn().mockResolvedValue({}),
    },
    pixelHistory: { groupBy: vi.fn().mockResolvedValue([]) },
    $transaction: vi.fn(
      async (callback: (client: typeof tx) => Promise<unknown>) =>
        callback(tx),
    ),
  };
  // detail() needs a full team row; keep it out of the leave/join paths
  // exercised where possible by resolving it to a minimal shape.
  prisma.team.findUnique.mockImplementation(async (args: { include?: unknown }) =>
    args.include
      ? {
          id: 'team-1',
          name: 'Red',
          description: null,
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          members: [],
        }
      : { id: 'team-1' },
  );
  const service = new TeamsService(prisma as unknown as PrismaService);
  return { service, prisma, tx };
}

describe('TeamsService', () => {
  it('joining the current team again is idempotent', async () => {
    const { service } = setup({ membership: { teamId: 'team-1' } });

    await expect(service.join('user-1', 'team-1')).resolves.toMatchObject({
      id: 'team-1',
    });
  });

  it('refuses to join a second team', async () => {
    const { service } = setup({ membership: { teamId: 'team-other' } });

    await expect(service.join('user-1', 'team-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('joining an unknown team is a 404', async () => {
    const { service, prisma } = setup({ membership: null });
    prisma.team.findUnique.mockResolvedValue(null);

    await expect(service.join('user-1', 'nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('leaving without a team is a 400', async () => {
    const { service } = setup({ membership: null });

    await expect(service.leave('user-1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('owner leaving promotes the longest-standing remaining member', async () => {
    const { service, tx } = setup({
      membership: { teamId: 'team-1', role: 'owner' },
      remaining: [{ userId: 'user-2' }],
    });

    await expect(service.leave('user-1')).resolves.toEqual({ left: true });
    expect(tx.teamMember.update).toHaveBeenCalledWith({
      where: { teamId_userId: { teamId: 'team-1', userId: 'user-2' } },
      data: { role: 'owner' },
    });
    expect(tx.team.delete).not.toHaveBeenCalled();
  });

  it('deletes the team when the last member leaves', async () => {
    const { service, tx } = setup({
      membership: { teamId: 'team-1', role: 'owner' },
      remaining: [],
    });

    await service.leave('user-1');

    expect(tx.team.delete).toHaveBeenCalledWith({
      where: { id: 'team-1' },
    });
  });

  it('creating a team while already in one is a conflict', async () => {
    const { service } = setup({ membership: { teamId: 'team-1' } });

    await expect(
      service.create('user-1', { name: 'Blue' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
