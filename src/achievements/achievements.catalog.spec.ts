import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  earnedKeys,
  type AchievementSnapshot,
} from './achievements.catalog.js';

const empty: AchievementSnapshot = {
  placements: 0,
  pixelsOwned: 0,
  overwrites: 0,
  distinctColors: 0,
  quadrants: 0,
  inTeam: false,
  dailyCompletions: 0,
};

describe('earnedKeys', () => {
  it('earns nothing from an empty snapshot', () => {
    expect(earnedKeys(empty)).toEqual([]);
  });

  it('tracks each threshold independently', () => {
    expect(
      earnedKeys({
        ...empty,
        placements: 10,
        distinctColors: 8,
        quadrants: 3,
        inTeam: true,
      }),
    ).toEqual(['first-steps', 'serial-artist', 'colorist', 'team-player']);
  });

  it('reports partial progress below the target', () => {
    const serial = ACHIEVEMENTS.find((entry) => entry.key === 'serial-artist');
    expect(serial?.measure({ ...empty, placements: 4 })).toEqual({
      current: 4,
      target: 10,
    });
  });

  it('has unique keys', () => {
    const keys = ACHIEVEMENTS.map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
