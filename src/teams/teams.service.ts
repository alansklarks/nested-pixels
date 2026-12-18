import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateTeamDto } from './teams.schemas.js';

export interface TeamSummary {
  id: string;
  name: string;
  description: string | null;
  memberCount: number;
  placements: number;
  createdAt: Date;
}

export interface TeamMemberView {
  userId: string;
  username: string;
  role: string;
  joinedAt: Date;
  placements: number;
}

export interface TeamDetail extends Omit<TeamSummary, 'memberCount'> {
  members: TeamMemberView[];
}

@Injectable()
export class TeamsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, input: CreateTeamDto): Promise<TeamDetail> {
    const existing = await this.prisma.teamMember.findUnique({
      where: { userId },
      select: { teamId: true },
    });
    if (existing) {
      throw new ConflictException('You already belong to a team');
    }

    try {
      const team = await this.prisma.team.create({
        data: {
          name: input.name,
          description: input.description ?? null,
          createdById: userId,
          members: { create: { userId, role: 'owner' } },
        },
        include: { members: { include: { user: { select: { username: true } } } } },
      });
      return this.toDetail(team, new Map([[userId, 0]]));
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const target = Array.isArray(error.meta?.target)
          ? error.meta.target.join(', ')
          : '';
        if (target.includes('userId')) {
          throw new ConflictException('You already belong to a team');
        }
        throw new ConflictException('A team with that name already exists');
      }
      throw error;
    }
  }

  async list(): Promise<TeamSummary[]> {
    const [teams, placements] = await Promise.all([
      this.prisma.team.findMany({
        orderBy: { name: 'asc' },
        include: { _count: { select: { members: true } } },
      }),
      this.prisma.pixelHistory.groupBy({
        by: ['teamId'],
        where: { teamId: { not: null } },
        _count: { _all: true },
      }),
    ]);
    const placementByTeam = new Map(
      placements.map((row) => [row.teamId, row._count._all]),
    );
    return teams.map((team) => ({
      id: team.id,
      name: team.name,
      description: team.description,
      memberCount: team._count.members,
      placements: placementByTeam.get(team.id) ?? 0,
      createdAt: team.createdAt,
    }));
  }

  async detail(teamId: string): Promise<TeamDetail> {
    const team = await this.prisma.team.findUnique({
      where: { id: teamId },
      include: {
        members: {
          include: { user: { select: { username: true } } },
          orderBy: { joinedAt: 'asc' },
        },
      },
    });
    if (!team) {
      throw new NotFoundException('Team not found');
    }

    const byMember = await this.prisma.pixelHistory.groupBy({
      by: ['userId'],
      where: { teamId },
      _count: { _all: true },
    });
    const placements = new Map(
      byMember.map((row) => [row.userId, row._count._all]),
    );
    return this.toDetail(team, placements);
  }

  async myTeam(userId: string): Promise<TeamDetail | null> {
    const membership = await this.prisma.teamMember.findUnique({
      where: { userId },
      select: { teamId: true },
    });
    return membership ? this.detail(membership.teamId) : null;
  }

  async teamIdOf(userId: string): Promise<string | null> {
    const membership = await this.prisma.teamMember.findUnique({
      where: { userId },
      select: { teamId: true },
    });
    return membership?.teamId ?? null;
  }

  async join(userId: string, teamId: string): Promise<TeamDetail> {
    const team = await this.prisma.team.findUnique({
      where: { id: teamId },
      select: { id: true },
    });
    if (!team) {
      throw new NotFoundException('Team not found');
    }

    const existing = await this.prisma.teamMember.findUnique({
      where: { userId },
      select: { teamId: true },
    });
    if (existing) {
      if (existing.teamId === teamId) {
        return this.detail(teamId);
      }
      throw new ConflictException(
        'You already belong to another team; leave it before joining a new one',
      );
    }

    try {
      await this.prisma.teamMember.create({
        data: { teamId, userId, role: 'member' },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('You already belong to a team');
      }
      throw error;
    }
    return this.detail(teamId);
  }

  /**
   * Removes the caller from their team. If the owner leaves, ownership passes
   * to the longest-standing remaining member; an empty team is deleted (its
   * history rows keep the placements, with the team link set to NULL).
   */
  async leave(userId: string): Promise<{ left: true }> {
    const membership = await this.prisma.teamMember.findUnique({
      where: { userId },
      select: { teamId: true, role: true },
    });
    if (!membership) {
      throw new BadRequestException('You are not in a team');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.teamMember.delete({
        where: {
          teamId_userId: { teamId: membership.teamId, userId },
        },
      });

      const remaining = await tx.teamMember.findMany({
        where: { teamId: membership.teamId },
        orderBy: { joinedAt: 'asc' },
        take: 1,
        select: { userId: true },
      });

      if (remaining.length === 0) {
        await tx.team.delete({ where: { id: membership.teamId } });
        return;
      }

      if (membership.role === 'owner') {
        await tx.teamMember.update({
          where: {
            teamId_userId: {
              teamId: membership.teamId,
              userId: remaining[0].userId,
            },
          },
          data: { role: 'owner' },
        });
      }
    });

    return { left: true };
  }

  private toDetail(
    team: {
      id: string;
      name: string;
      description: string | null;
      createdAt: Date;
      members: Array<{
        userId: string;
        role: string;
        joinedAt: Date;
        user: { username: string };
      }>;
    },
    placementsByUser: Map<string, number>,
  ): TeamDetail {
    return {
      id: team.id,
      name: team.name,
      description: team.description,
      placements: [...placementsByUser.values()].reduce(
        (sum, count) => sum + count,
        0,
      ),
      createdAt: team.createdAt,
      members: team.members.map((member) => ({
        userId: member.userId,
        username: member.user.username,
        role: member.role,
        joinedAt: member.joinedAt,
        placements: placementsByUser.get(member.userId) ?? 0,
      })),
    };
  }
}
