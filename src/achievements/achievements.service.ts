import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { StatsService } from '../stats/stats.service.js';
import { ChallengesService } from '../challenges/challenges.service.js';
import {
  ACHIEVEMENTS,
  earnedKeys,
  snapshotFromStats,
  type AchievementSnapshot,
} from './achievements.catalog.js';

export interface AchievementView {
  key: string;
  title: string;
  description: string;
  icon: string;
  unlocked: boolean;
  unlockedAt: Date | null;
  current: number;
  target: number;
}

export interface MyAchievements {
  achievements: AchievementView[];
  unlockedCount: number;
  totalCount: number;
}

@Injectable()
export class AchievementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stats: StatsService,
    private readonly challenges: ChallengesService,
  ) {}

  /**
   * Evaluates the catalog against the user's current snapshot, persists any
   * newly earned unlocks, and returns the keys unlocked by this call.
   * Idempotent: unlocks are unique per (user, achievement).
   */
  async evaluateForUser(userId: string): Promise<string[]> {
    const snapshot = await this.snapshotFor(userId);
    if (!snapshot) {
      return [];
    }
    const earned = earnedKeys(snapshot);
    const existing = await this.prisma.userAchievement.findMany({
      where: { userId },
      select: { achievementKey: true },
    });
    const owned = new Set(existing.map((row) => row.achievementKey));
    const missing = earned.filter((key) => !owned.has(key));
    if (missing.length === 0) {
      return [];
    }
    await this.prisma.userAchievement.createMany({
      data: missing.map((achievementKey) => ({ userId, achievementKey })),
      skipDuplicates: true,
    });
    return missing;
  }

  /** Catalog with progress, syncing any unlocks the user has just earned. */
  async getForUser(userId: string): Promise<MyAchievements> {
    await this.evaluateForUser(userId);
    const snapshot = await this.snapshotFor(userId);
    const rows = await this.prisma.userAchievement.findMany({
      where: { userId },
      select: { achievementKey: true, unlockedAt: true },
    });
    const unlocked = new Map(
      rows.map((row) => [row.achievementKey, row.unlockedAt]),
    );

    const achievements: AchievementView[] = ACHIEVEMENTS.map((definition) => {
      const progress = snapshot
        ? definition.measure(snapshot)
        : { current: 0, target: 1 };
      const unlockedAt = unlocked.get(definition.key) ?? null;
      return {
        key: definition.key,
        title: definition.title,
        description: definition.description,
        icon: definition.icon,
        unlocked: unlockedAt !== null,
        unlockedAt,
        current: progress.current,
        target: progress.target,
      };
    });

    return {
      achievements,
      unlockedCount: achievements.filter((entry) => entry.unlocked).length,
      totalCount: achievements.length,
    };
  }

  private async snapshotFor(
    userId: string,
  ): Promise<AchievementSnapshot | null> {
    const stats = await this.stats.userStats(userId);
    if (!stats) {
      return null;
    }
    // Syncing today's challenge first means finishing it unlocks the
    // daily-champion achievement on the very placement that completes it.
    const dailyCompletions =
      await this.challenges.syncTodayCompletion(userId);
    return snapshotFromStats(stats, dailyCompletions);
  }
}
