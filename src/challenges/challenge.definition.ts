import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  PALETTE,
} from '../canvas/canvas.constants.js';

export interface ChallengeRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DailyChallengeDefinition {
  /** UTC calendar day the challenge belongs to, YYYY-MM-DD. */
  date: string;
  title: string;
  description: string;
  /** Palette index the player must use. */
  color: number;
  /** Placements matching color + region required to complete the day. */
  target: number;
  region: ChallengeRegion;
  /** End of the challenge day (exclusive), UTC. */
  endsAt: Date;
}

const TITLES = [
  'Canvas Sprint',
  'Corner Claim',
  'Hue Hunt',
  'Block Party',
  'Region Rush',
  'Daily Dart',
] as const;

/** FNV-1a hash: stable across restarts and instances for a given string. */
function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** mulberry32 PRNG seeded from `seed`; each call returns the next float in [0, 1). */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** UTC YYYY-MM-DD key for a date. */
export function challengeDateKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/** [start, end) UTC bounds of the day named by a YYYY-MM-DD key. */
export function challengeWindow(dateKey: string): { start: Date; end: Date } {
  const start = new Date(`${dateKey}T00:00:00.000Z`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

/**
 * The daily challenge is a pure function of the UTC date: every instance
 * derives the same challenge for the same day without storing or scheduling
 * anything. Progress is counted from the placement history, so a challenge
 * stays verifiable after restarts and for past dates.
 */
export function definitionForDate(dateKey: string): DailyChallengeDefinition {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    throw new Error(`Invalid challenge date: ${dateKey}`);
  }
  const random = seededRandom(hashString(`daily-challenge:${dateKey}`));
  const pick = (min: number, maxInclusive: number): number =>
    min + Math.floor(random() * (maxInclusive - min + 1));

  const width = pick(80, 300);
  const height = pick(80, 300);
  const region: ChallengeRegion = {
    x: pick(0, CANVAS_WIDTH - width),
    y: pick(0, CANVAS_HEIGHT - height),
    width,
    height,
  };
  const color = pick(0, PALETTE.length - 1);
  const target = pick(3, 10);
  const { end } = challengeWindow(dateKey);

  return {
    date: dateKey,
    title: TITLES[pick(0, TITLES.length - 1)],
    description: `Place ${target} pixels of color ${PALETTE[color]} inside the highlighted region today.`,
    color,
    target,
    region,
    endsAt: end,
  };
}

/** Whether one placement counts towards a challenge definition. */
export function matchesChallenge(
  placement: { x: number; y: number; color: number },
  definition: DailyChallengeDefinition,
): boolean {
  const { region } = definition;
  return (
    placement.color === definition.color &&
    placement.x >= region.x &&
    placement.x < region.x + region.width &&
    placement.y >= region.y &&
    placement.y < region.y + region.height
  );
}
