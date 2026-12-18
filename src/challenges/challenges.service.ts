import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  challengeDateKey,
  challengeWindow,
  definitionForDate,
  type DailyChallengeDefinition,
} from './challenge.definition.js';

export interface ChallengeStatus extends DailyChallengeDefinition {
  /** Matching placements by this user that day; null for guests. */
  progress: number | null;
  completed: boolean | null;
  completedAt: Date | null;
}

export interface MyChallengeStatus {
  today: ChallengeStatus;
  totalCompletions: number;
  recentCompletions: Array<{ date: string; completedAt: Date }>;
}

@Injectable()
export class ChallengesService {
  constructor(private readonly prisma: PrismaService) {}

  definitionFor(dateKey: string): DailyChallengeDefinition {
    this.assertValidDate(dateKey);
    return definitionForDate(dateKey);
  }

  /**
   * Challenge for one day plus, when a user is given, how far they have got.
   * Reaching the target records the completion (idempotently); progress is
   * always recomputed from the placement history, never stored as a counter.
   */
  async statusFor(
    dateKey: string,
    userId?: string,
  ): Promise<ChallengeStatus> {
    this.assertValidDate(dateKey);
    const definition = definitionForDate(dateKey);
    if (!userId) {
      return { ...definition, progress: null, completed: null, completedAt: null };
    }

    const progress = await this.progressOn(definition, userId);
    let completedAt: Date | null = null;
    if (progress >= definition.target) {
      completedAt = await this.recordCompletion(userId, dateKey);
    } else {
      const existing = await this.prisma.dailyChallengeCompletion.findUnique({
        where: { userId_date: { userId, date: dateKey } },
        select: { completedAt: true },
      });
      completedAt = existing?.completedAt ?? null;
    }

    return {
      ...definition,
      progress,
      completed: progress >= definition.target,
      completedAt,
    };
  }

  async today(userId?: string): Promise<ChallengeStatus> {
    return this.statusFor(challengeDateKey(), userId);
  }

  async myStatus(userId: string): Promise<MyChallengeStatus> {
    const [today, totalCompletions, recentCompletions] = await Promise.all([
      this.today(userId),
      this.prisma.dailyChallengeCompletion.count({ where: { userId } }),
      this.prisma.dailyChallengeCompletion.findMany({
        where: { userId },
        orderBy: { date: 'desc' },
        take: 30,
        select: { date: true, completedAt: true },
      }),
    ]);
    return { today, totalCompletions, recentCompletions };
  }

  /**
   * Records today's completion when the target has been reached and returns
   * the user's total number of completed days. Used by achievement checks.
   */
  async syncTodayCompletion(userId: string): Promise<number> {
    await this.statusFor(challengeDateKey(), userId);
    return this.prisma.dailyChallengeCompletion.count({ where: { userId } });
  }

  async completionCount(userId: string): Promise<number> {
    return this.prisma.dailyChallengeCompletion.count({ where: { userId } });
  }

  private async progressOn(
    definition: DailyChallengeDefinition,
    userId: string,
  ): Promise<number> {
    const { start, end } = challengeWindow(definition.date);
    const { region } = definition;
    return this.prisma.pixelHistory.count({
      where: {
        userId,
        color: definition.color,
        placedAt: { gte: start, lt: end },
        x: { gte: region.x, lt: region.x + region.width },
        y: { gte: region.y, lt: region.y + region.height },
      },
    });
  }

  private async recordCompletion(
    userId: string,
    dateKey: string,
  ): Promise<Date> {
    try {
      const created = await this.prisma.dailyChallengeCompletion.create({
        data: { userId, date: dateKey },
        select: { completedAt: true },
      });
      return created.completedAt;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const existing = await this.prisma.dailyChallengeCompletion.findUnique({
          where: { userId_date: { userId, date: dateKey } },
          select: { completedAt: true },
        });
        return existing?.completedAt ?? new Date();
      }
      throw error;
    }
  }

  private assertValidDate(dateKey: string): void {
    const { start } = challengeWindow(dateKey);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(dateKey) ||
      Number.isNaN(start.getTime()) ||
      challengeDateKey(start) !== dateKey
    ) {
      throw new BadRequestException(
        'date must be a valid YYYY-MM-DD calendar day',
      );
    }
  }
}
