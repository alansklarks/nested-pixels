import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';

export type LeaderboardWindow = 'all' | 'day' | 'week';

export interface UserStats {
  userId: string;
  username: string;
  memberSince: Date;
  /** All successful placements ever (from the history log). */
  placements: number;
  /** Pixels currently owned on the canvas. */
  pixelsOwned: number;
  /** Placements that overwrote another player's pixel. */
  overwrites: number;
  distinctColors: number;
  favoriteColor: number | null;
  /** How many of the four canvas quadrants the player has placed in. */
  quadrants: number;
  firstPlacedAt: Date | null;
  lastPlacedAt: Date | null;
  dailyCompletions: number;
  team: { id: string; name: string } | null;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  placements: number;
  pixelsOwned: number;
  team: { id: string; name: string } | null;
}

export interface LeaderboardRow {
  userId: string;
  username: string;
  placements: number;
  pixelsOwned: number;
  team: { id: string; name: string } | null;
}

/**
 * Deterministic ordering: most placements first, ties broken by pixels
 * currently owned, then username. Ranks are ordinal after that sort.
 */
export function rankLeaderboard(rows: LeaderboardRow[]): LeaderboardEntry[] {
  return [...rows]
    .sort(
      (a, b) =>
        b.placements - a.placements ||
        b.pixelsOwned - a.pixelsOwned ||
        a.username.localeCompare(b.username),
    )
    .map((row, index) => ({ ...row, rank: index + 1 }));
}

@Injectable()
export class StatsService {
  constructor(private readonly prisma: PrismaService) {}

  async userStats(userId: string): Promise<UserStats | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, createdAt: true },
    });
    if (!user) {
      return null;
    }

    const spans = await this.prisma.pixelHistory.aggregate({
      where: { userId },
      _count: { _all: true },
      _min: { placedAt: true },
      _max: { placedAt: true },
    });

    const [owned, overwritesOthers, colors, quadrantRows, dailyCompletions, membership] =
      await Promise.all([
        this.prisma.pixel.count({ where: { userId } }),
        this.prisma.pixelHistory.count({
          where: {
            userId,
            AND: [
              { previousUserId: { not: null } },
              { previousUserId: { not: userId } },
            ],
          },
        }),
        this.prisma.pixelHistory.groupBy({
          by: ['color'],
          where: { userId },
          _count: { _all: true },
        }),
        // The 500 split is the canvas midpoint (the canvas is fixed at
        // 1000x1000 in canvas.constants), so this counts distinct quadrants
        // the player has placed in without scanning every history row.
        this.prisma.$queryRaw<Array<{ quadrants: number }>>(Prisma.sql`
          SELECT COUNT(DISTINCT (
            (CASE WHEN x < 500 THEN 1 ELSE 2 END) * 10 +
            (CASE WHEN y < 500 THEN 1 ELSE 2 END)
          ))::int AS quadrants
          FROM "PixelHistory"
          WHERE "userId" = ${userId}
        `),
        this.prisma.dailyChallengeCompletion.count({ where: { userId } }),
        this.prisma.teamMember.findUnique({
          where: { userId },
          select: { team: { select: { id: true, name: true } } },
        }),
      ]);

    const favorite =
      colors.length > 0
        ? colors.reduce((best, row) =>
            row._count._all > best._count._all ? row : best,
          )
        : null;

    return {
      userId: user.id,
      username: user.username,
      memberSince: user.createdAt,
      placements: spans._count._all,
      pixelsOwned: owned,
      overwrites: overwritesOthers,
      distinctColors: colors.length,
      favoriteColor: favorite?.color ?? null,
      quadrants: quadrantRows[0]?.quadrants ?? 0,
      firstPlacedAt: spans._min.placedAt,
      lastPlacedAt: spans._max.placedAt,
      dailyCompletions,
      team: membership?.team ?? null,
    };
  }

  async leaderboard(
    window: LeaderboardWindow,
    limit: number,
  ): Promise<{ window: LeaderboardWindow; entries: LeaderboardEntry[] }> {
    const since = this.windowStart(window);
    // Fetch extra candidates: the final order also uses pixelsOwned, which
    // is only known after joining the current canvas state.
    const grouped = await this.prisma.pixelHistory.groupBy({
      by: ['userId'],
      where: since ? { placedAt: { gte: since } } : undefined,
      _count: { _all: true },
      orderBy: [{ _count: { userId: 'desc' } }],
      take: Math.min(limit * 3, 300),
    });
    if (grouped.length === 0) {
      return { window, entries: [] };
    }

    const userIds = grouped.map((row) => row.userId);
    const [users, ownedRows, memberships] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, username: true },
      }),
      this.prisma.pixel.groupBy({
        by: ['userId'],
        where: { userId: { in: userIds } },
        _count: { _all: true },
      }),
      this.prisma.teamMember.findMany({
        where: { userId: { in: userIds } },
        select: {
          userId: true,
          team: { select: { id: true, name: true } },
        },
      }),
    ]);

    const usernames = new Map(users.map((user) => [user.id, user.username]));
    const owned = new Map(
      ownedRows.map((row) => [row.userId, row._count._all]),
    );
    const teams = new Map(memberships.map((row) => [row.userId, row.team]));

    const rows: LeaderboardRow[] = grouped
      .filter((row) => usernames.has(row.userId))
      .map((row) => ({
        userId: row.userId,
        username: usernames.get(row.userId) as string,
        placements: row._count._all,
        pixelsOwned: owned.get(row.userId) ?? 0,
        team: teams.get(row.userId) ?? null,
      }));

    return { window, entries: rankLeaderboard(rows).slice(0, limit) };
  }

  private windowStart(window: LeaderboardWindow): Date | undefined {
    const now = Date.now();
    if (window === 'day') {
      return new Date(now - 24 * 60 * 60 * 1000);
    }
    if (window === 'week') {
      return new Date(now - 7 * 24 * 60 * 60 * 1000);
    }
    return undefined;
  }
}
