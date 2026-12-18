import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { TeamsService } from '../teams/teams.service.js';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
} from '../canvas/canvas.constants.js';
import type { CreateCompetitionDto } from './competitions.schemas.js';

export type CompetitionStatus = 'upcoming' | 'active' | 'ended';

export interface CompetitionView {
  id: string;
  title: string;
  description: string | null;
  color: number | null;
  region: { x: number; y: number; width: number; height: number } | null;
  startsAt: Date;
  endsAt: Date;
  status: CompetitionStatus;
  entries: number;
  createdAt: Date;
}

export interface Standing {
  rank: number;
  teamId: string;
  teamName: string;
  score: number;
}

export interface CompetitionDetail extends CompetitionView {
  enteredTeamIds: string[];
  standings: Standing[];
}

interface CompetitionRow {
  id: string;
  title: string;
  description: string | null;
  color: number | null;
  regionX: number | null;
  regionY: number | null;
  regionWidth: number | null;
  regionHeight: number | null;
  startsAt: Date;
  endsAt: Date;
  createdAt: Date;
  _count?: { entries: number };
}

/** Score desc, then team name asc; ranks are ordinal after that sort. */
export function rankStandings(
  rows: Array<{ teamId: string; teamName: string; score: number }>,
): Standing[] {
  return [...rows]
    .sort(
      (a, b) => b.score - a.score || a.teamName.localeCompare(b.teamName),
    )
    .map((row, index) => ({ ...row, rank: index + 1 }));
}

function statusOf(row: Pick<CompetitionRow, 'startsAt' | 'endsAt'>): CompetitionStatus {
  const now = Date.now();
  if (row.startsAt.getTime() > now) {
    return 'upcoming';
  }
  if (row.endsAt.getTime() <= now) {
    return 'ended';
  }
  return 'active';
}

@Injectable()
export class CompetitionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly teams: TeamsService,
  ) {}

  async create(
    userId: string,
    input: CreateCompetitionDto,
  ): Promise<CompetitionView> {
    const startsAt = input.startsAt ? new Date(input.startsAt) : new Date();
    const endsAt = new Date(input.endsAt);
    if (endsAt.getTime() <= startsAt.getTime()) {
      throw new BadRequestException('endsAt must be after startsAt');
    }
    if (
      input.region &&
      (input.region.x + input.region.width > CANVAS_WIDTH ||
        input.region.y + input.region.height > CANVAS_HEIGHT)
    ) {
      throw new BadRequestException('Region extends outside the canvas');
    }

    const competition = await this.prisma.competition.create({
      data: {
        title: input.title,
        description: input.description ?? null,
        color: input.color ?? null,
        regionX: input.region?.x ?? null,
        regionY: input.region?.y ?? null,
        regionWidth: input.region?.width ?? null,
        regionHeight: input.region?.height ?? null,
        startsAt,
        endsAt,
        createdById: userId,
      },
      include: { _count: { select: { entries: true } } },
    });
    return this.toView(competition);
  }

  async list(status?: string): Promise<CompetitionView[]> {
    const competitions = await this.prisma.competition.findMany({
      orderBy: { endsAt: 'asc' },
      include: { _count: { select: { entries: true } } },
    });
    const views = competitions.map((competition) => this.toView(competition));
    if (!status || status === 'all') {
      return views;
    }
    if (status !== 'upcoming' && status !== 'active' && status !== 'ended') {
      throw new BadRequestException(
        'status must be one of: upcoming, active, ended, all',
      );
    }
    return views.filter((view) => view.status === status);
  }

  async detail(competitionId: string): Promise<CompetitionDetail> {
    const competition = await this.prisma.competition.findUnique({
      where: { id: competitionId },
      include: {
        _count: { select: { entries: true } },
        entries: {
          include: { team: { select: { id: true, name: true } } },
        },
      },
    });
    if (!competition) {
      throw new NotFoundException('Competition not found');
    }

    const enteredTeamIds = competition.entries.map((entry) => entry.teamId);
    const standings =
      enteredTeamIds.length > 0
        ? await this.standings(competition, competition.entries)
        : [];

    return {
      ...this.toView(competition),
      enteredTeamIds,
      standings,
    };
  }

  /** Enters the caller's team; idempotent for teams already entered. */
  async enter(userId: string, competitionId: string): Promise<CompetitionDetail> {
    const competition = await this.prisma.competition.findUnique({
      where: { id: competitionId },
      select: { id: true, endsAt: true },
    });
    if (!competition) {
      throw new NotFoundException('Competition not found');
    }
    if (competition.endsAt.getTime() <= Date.now()) {
      throw new ConflictException('This competition has ended');
    }

    const teamId = await this.teams.teamIdOf(userId);
    if (!teamId) {
      throw new BadRequestException('Join a team before entering a competition');
    }

    try {
      await this.prisma.competitionEntry.create({
        data: { competitionId, teamId },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        // Already entered: return the current standings unchanged.
      } else {
        throw error;
      }
    }
    return this.detail(competitionId);
  }

  async leave(userId: string, competitionId: string): Promise<CompetitionDetail> {
    const teamId = await this.teams.teamIdOf(userId);
    if (!teamId) {
      throw new BadRequestException('Join a team before entering a competition');
    }
    const deleted = await this.prisma.competitionEntry.deleteMany({
      where: { competitionId, teamId },
    });
    if (deleted.count === 0) {
      throw new NotFoundException('Your team is not entered in this competition');
    }
    return this.detail(competitionId);
  }

  private async standings(
    competition: CompetitionRow,
    entries: Array<{ team: { id: string; name: string } }>,
  ): Promise<Standing[]> {
    const teamIds = entries.map((entry) => entry.team.id);
    const names = new Map(entries.map((entry) => [entry.team.id, entry.team.name]));
    const windowEnd = new Date(
      Math.min(competition.endsAt.getTime(), Date.now()),
    );

    const where: Prisma.PixelHistoryWhereInput = {
      teamId: { in: teamIds },
      placedAt: { gte: competition.startsAt, lte: windowEnd },
    };
    if (competition.color !== null) {
      where.color = competition.color;
    }
    if (
      competition.regionX !== null &&
      competition.regionY !== null &&
      competition.regionWidth !== null &&
      competition.regionHeight !== null
    ) {
      where.x = {
        gte: competition.regionX,
        lt: competition.regionX + competition.regionWidth,
      };
      where.y = {
        gte: competition.regionY,
        lt: competition.regionY + competition.regionHeight,
      };
    }

    const grouped = await this.prisma.pixelHistory.groupBy({
      by: ['teamId'],
      where,
      _count: { _all: true },
    });
    const scores = new Map(
      grouped.map((row) => [row.teamId, row._count._all]),
    );

    return rankStandings(
      teamIds.map((teamId) => ({
        teamId,
        teamName: names.get(teamId) ?? teamId,
        score: scores.get(teamId) ?? 0,
      })),
    );
  }

  private toView(competition: CompetitionRow): CompetitionView {
    const hasRegion =
      competition.regionX !== null &&
      competition.regionY !== null &&
      competition.regionWidth !== null &&
      competition.regionHeight !== null;
    return {
      id: competition.id,
      title: competition.title,
      description: competition.description,
      color: competition.color,
      region: hasRegion
        ? {
            x: competition.regionX as number,
            y: competition.regionY as number,
            width: competition.regionWidth as number,
            height: competition.regionHeight as number,
          }
        : null,
      startsAt: competition.startsAt,
      endsAt: competition.endsAt,
      status: statusOf(competition),
      entries: competition._count?.entries ?? 0,
      createdAt: competition.createdAt,
    };
  }
}
