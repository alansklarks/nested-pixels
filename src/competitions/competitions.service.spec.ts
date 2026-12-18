import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  CompetitionsService,
  rankStandings,
} from './competitions.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

describe('rankStandings', () => {
  it('orders by score then team name', () => {
    expect(
      rankStandings([
        { teamId: '2', teamName: 'Blue', score: 5 },
        { teamId: '1', teamName: 'Red', score: 5 },
        { teamId: '3', teamName: 'Green', score: 9 },
      ]).map((row) => [row.rank, row.teamName]),
    ).toEqual([
      [1, 'Green'],
      [2, 'Blue'],
      [3, 'Red'],
    ]);
  });
});

function setup(options: {
  teamId?: string | null;
  endsAt?: Date;
  exists?: boolean;
}) {
  const prisma = {
    competition: {
      findUnique: vi.fn().mockResolvedValue(
        options.exists === false
          ? null
          : {
              id: 'comp-1',
              endsAt: options.endsAt ?? new Date(Date.now() + 60_000),
            },
      ),
      create: vi.fn(),
      findMany: vi.fn(),
    },
    competitionEntry: {
      create: vi.fn().mockResolvedValue({}),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    pixelHistory: { groupBy: vi.fn().mockResolvedValue([]) },
  };
  const teams = {
    teamIdOf: vi
      .fn()
      .mockResolvedValue(
        options.teamId === undefined ? 'team-1' : options.teamId,
      ),
  };
  const service = new CompetitionsService(
    prisma as unknown as PrismaService,
    teams as unknown as never,
  );
  // detail() is composed at the end of enter/leave; stub it on the instance
  // so these tests exercise the entry rules, not the read model.
  vi.spyOn(service, 'detail').mockResolvedValue({
    id: 'comp-1',
    title: 'Cup',
    description: null,
    color: null,
    region: null,
    startsAt: new Date(),
    endsAt: new Date(Date.now() + 60_000),
    status: 'active',
    entries: 1,
    createdAt: new Date(),
    enteredTeamIds: ['team-1'],
    standings: [],
  });
  return { service, prisma, teams };
}

describe('CompetitionsService entry rules', () => {
  it('requires team membership to enter', async () => {
    const { service } = setup({ teamId: null });

    await expect(service.enter('user-1', 'comp-1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('refuses entry after the competition has ended', async () => {
    const { service } = setup({ endsAt: new Date(Date.now() - 1000) });

    await expect(service.enter('user-1', 'comp-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('404s for an unknown competition', async () => {
    const { service } = setup({ exists: false });

    await expect(service.enter('user-1', 'nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('leaving a competition the team never entered is a 404', async () => {
    const { service, prisma } = setup({});
    prisma.competitionEntry.deleteMany.mockResolvedValue({ count: 0 });

    await expect(service.leave('user-1', 'comp-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
