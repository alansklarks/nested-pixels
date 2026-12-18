import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  PALETTE,
} from '../canvas/canvas.constants.js';
import type { CompactPixel } from '../canvas/canvas-state.service.js';

export interface HistoryEntry {
  id: number;
  x: number;
  y: number;
  color: number;
  userId: string;
  username: string;
  teamId: string | null;
  previousColor: number | null;
  previousUserId: string | null;
  placedAt: Date;
}

export interface HistoryPage {
  items: HistoryEntry[];
  nextCursor: number | null;
}

export interface ReplayPage {
  events: HistoryEntry[];
  nextCursor: number | null;
}

export interface CanvasAtTime {
  width: number;
  height: number;
  palette: readonly string[];
  at: Date;
  appliedEvents: number;
  pixels: CompactPixel[];
}

const MAX_FEED_LIMIT = 200;
const MAX_REPLAY_EVENTS = 100_000;

interface HistoryRow {
  id: number;
  x: number;
  y: number;
  color: number;
  userId: string;
  teamId: string | null;
  previousColor: number | null;
  previousUserId: string | null;
  placedAt: Date;
  user: { username: string };
}

const historySelect = {
  id: true,
  x: true,
  y: true,
  color: true,
  userId: true,
  teamId: true,
  previousColor: true,
  previousUserId: true,
  placedAt: true,
  user: { select: { username: true } },
} satisfies Prisma.PixelHistorySelect;

/**
 * Folds an ascending placement log into the canvas state it produces: the
 * latest placement per coordinate wins, exactly as live placements do.
 * Pure so replay behaviour can be tested without a database.
 */
export function foldPlacements(
  placements: Array<{ x: number; y: number; color: number }>,
): CompactPixel[] {
  const latest = new Map<string, CompactPixel>();
  for (const placement of placements) {
    latest.set(`${placement.x}:${placement.y}`, [
      placement.x,
      placement.y,
      placement.color,
    ]);
  }
  return [...latest.values()];
}

function toEntry(row: HistoryRow): HistoryEntry {
  return {
    id: row.id,
    x: row.x,
    y: row.y,
    color: row.color,
    userId: row.userId,
    username: row.user.username,
    teamId: row.teamId,
    previousColor: row.previousColor,
    previousUserId: row.previousUserId,
    placedAt: row.placedAt,
  };
}

function parseLimit(value: string | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_FEED_LIMIT) {
    throw new BadRequestException(
      `limit must be an integer between 1 and ${MAX_FEED_LIMIT}`,
    );
  }
  return parsed;
}

function parseCursor(value: string | undefined): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new BadRequestException('cursor must be a positive integer');
  }
  return parsed;
}

function parseDate(value: string | undefined, name: string): Date | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`${name} must be an ISO 8601 date`);
  }
  return parsed;
}

@Injectable()
export class HistoryService {
  constructor(private readonly prisma: PrismaService) {}

  /** Newest-first placement feed, optionally filtered and cursor-paged. */
  async feed(query: {
    limit?: string;
    cursor?: string;
    since?: string;
    until?: string;
    userId?: string;
  }): Promise<HistoryPage> {
    const limit = parseLimit(query.limit, 50);
    const cursor = parseCursor(query.cursor);
    const where: Prisma.PixelHistoryWhereInput = {};
    const named: Array<Record<string, Prisma.DateTimeFilter>> = [];
    const since = parseDate(query.since, 'since');
    const until = parseDate(query.until, 'until');
    if (since) {
      named.push({ placedAt: { gte: since } });
    }
    if (until) {
      named.push({ placedAt: { lte: until } });
    }
    if (query.userId) {
      where.userId = query.userId;
    }
    if (cursor) {
      where.id = { lt: cursor };
    }
    if (named.length > 0) {
      where.AND = named;
    }

    const rows = (await this.prisma.pixelHistory.findMany({
      where,
      orderBy: { id: 'desc' },
      take: limit + 1,
      select: historySelect,
    })) as HistoryRow[];
    const page = rows.slice(0, limit);
    return {
      items: page.map(toEntry),
      nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
    };
  }

  /** Placements at one coordinate, newest first. */
  async forPixel(x: number, y: number, limit?: string): Promise<HistoryEntry[]> {
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      x >= CANVAS_WIDTH ||
      y < 0 ||
      y >= CANVAS_HEIGHT
    ) {
      throw new BadRequestException('Pixel is outside the canvas');
    }
    const rows = (await this.prisma.pixelHistory.findMany({
      where: { x, y },
      orderBy: { id: 'desc' },
      take: parseLimit(limit, 50),
      select: historySelect,
    })) as HistoryRow[];
    return rows.map(toEntry);
  }

  /**
   * Oldest-first events for replay playback, cursor-paged by id so a client
   * can stream the log in order without duplicates or gaps.
   */
  async replayEvents(query: {
    limit?: string;
    cursor?: string;
    since?: string;
    until?: string;
  }): Promise<ReplayPage> {
    const limit = parseLimit(query.limit, 200);
    const cursor = parseCursor(query.cursor);
    const where: Prisma.PixelHistoryWhereInput = {};
    const filters: Array<Record<string, Prisma.DateTimeFilter>> = [];
    const since = parseDate(query.since, 'since');
    const until = parseDate(query.until, 'until');
    if (since) {
      filters.push({ placedAt: { gte: since } });
    }
    if (until) {
      filters.push({ placedAt: { lte: until } });
    }
    if (filters.length > 0) {
      where.AND = filters;
    }
    if (cursor) {
      where.id = { gt: cursor };
    }

    const rows = (await this.prisma.pixelHistory.findMany({
      where,
      orderBy: { id: 'asc' },
      take: limit + 1,
      select: historySelect,
    })) as HistoryRow[];
    const page = rows.slice(0, limit);
    return {
      events: page.map(toEntry),
      nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
    };
  }

  /**
   * Reconstructs the canvas as it was at `at` by folding every placement up
   * to that moment. Refuses very large replays instead of loading unbounded
   * history into memory; clients can page through replayEvents instead.
   */
  async canvasAt(at: Date): Promise<CanvasAtTime> {
    const rows = await this.prisma.pixelHistory.findMany({
      where: { placedAt: { lte: at } },
      orderBy: [{ placedAt: 'asc' }, { id: 'asc' }],
      take: MAX_REPLAY_EVENTS + 1,
      select: { x: true, y: true, color: true },
    });
    if (rows.length > MAX_REPLAY_EVENTS) {
      throw new BadRequestException(
        `Too many placements before that time to replay at once (limit ${MAX_REPLAY_EVENTS}); page through replay events instead`,
      );
    }
    return {
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      palette: PALETTE,
      at,
      appliedEvents: rows.length,
      pixels: foldPlacements(rows),
    };
  }
}
