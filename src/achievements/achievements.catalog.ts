import type { UserStats } from '../stats/stats.service.js';

/**
 * Everything an achievement rule may look at. `UserStats` plus the user's
 * daily-challenge completion total, which the achievements service syncs
 * before evaluating so a just-finished challenge unlocks immediately.
 */
export interface AchievementSnapshot {
  placements: number;
  pixelsOwned: number;
  overwrites: number;
  distinctColors: number;
  quadrants: number;
  inTeam: boolean;
  dailyCompletions: number;
}

export interface AchievementProgress {
  current: number;
  target: number;
}

export interface AchievementDefinition {
  key: string;
  title: string;
  description: string;
  icon: string;
  /** Current progress towards `target` for a snapshot. */
  measure: (snapshot: AchievementSnapshot) => AchievementProgress;
}

function atLeast(
  pick: (snapshot: AchievementSnapshot) => number,
  target: number,
): (snapshot: AchievementSnapshot) => AchievementProgress {
  return (snapshot) => ({ current: pick(snapshot), target });
}

export const ACHIEVEMENTS: AchievementDefinition[] = [
  {
    key: 'first-steps',
    title: 'First Steps',
    description: 'Place your first pixel',
    icon: '✦',
    measure: atLeast((s) => s.placements, 1),
  },
  {
    key: 'serial-artist',
    title: 'Serial Artist',
    description: 'Place 10 pixels',
    icon: '●',
    measure: atLeast((s) => s.placements, 10),
  },
  {
    key: 'prolific',
    title: 'Prolific Painter',
    description: 'Place 100 pixels',
    icon: '◆',
    measure: atLeast((s) => s.placements, 100),
  },
  {
    key: 'colorist',
    title: 'Colorist',
    description: 'Use 8 different colors',
    icon: '◐',
    measure: atLeast((s) => s.distinctColors, 8),
  },
  {
    key: 'rainbow',
    title: 'Rainbow',
    description: 'Use all 16 colors',
    icon: '◎',
    measure: atLeast((s) => s.distinctColors, 16),
  },
  {
    key: 'keeper',
    title: 'Keeper',
    description: 'Currently own 25 pixels on the canvas',
    icon: '⬢',
    measure: atLeast((s) => s.pixelsOwned, 25),
  },
  {
    key: 'vandal',
    title: 'Vandal',
    description: "Overwrite 10 of other players' pixels",
    icon: '✕',
    measure: atLeast((s) => s.overwrites, 10),
  },
  {
    key: 'globetrotter',
    title: 'Globetrotter',
    description: 'Place pixels in all four quadrants of the canvas',
    icon: '✜',
    measure: atLeast((s) => s.quadrants, 4),
  },
  {
    key: 'team-player',
    title: 'Team Player',
    description: 'Join a team',
    icon: '⚑',
    measure: (s) => ({ current: s.inTeam ? 1 : 0, target: 1 }),
  },
  {
    key: 'daily-champion',
    title: 'Daily Champion',
    description: 'Complete a daily challenge',
    icon: '☀',
    measure: atLeast((s) => s.dailyCompletions, 1),
  },
  {
    key: 'week-of-wins',
    title: 'Week of Wins',
    description: 'Complete 7 daily challenges',
    icon: '★',
    measure: atLeast((s) => s.dailyCompletions, 7),
  },
];

export function isSatisfied(
  definition: AchievementDefinition,
  snapshot: AchievementSnapshot,
): boolean {
  const { current, target } = definition.measure(snapshot);
  return current >= target;
}

/** Keys of every achievement satisfied by a snapshot, in catalog order. */
export function earnedKeys(snapshot: AchievementSnapshot): string[] {
  return ACHIEVEMENTS.filter((definition) =>
    isSatisfied(definition, snapshot),
  ).map((definition) => definition.key);
}

export function snapshotFromStats(
  stats: UserStats,
  dailyCompletions: number,
): AchievementSnapshot {
  return {
    placements: stats.placements,
    pixelsOwned: stats.pixelsOwned,
    overwrites: stats.overwrites,
    distinctColors: stats.distinctColors,
    quadrants: stats.quadrants,
    inTeam: stats.team !== null,
    dailyCompletions,
  };
}
