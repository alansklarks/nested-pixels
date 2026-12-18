import { describe, expect, it } from 'vitest';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  PALETTE,
} from '../canvas/canvas.constants.js';
import {
  challengeWindow,
  definitionForDate,
  matchesChallenge,
} from './challenge.definition.js';

describe('definitionForDate', () => {
  it('is deterministic for the same date', () => {
    expect(definitionForDate('2026-12-15')).toEqual(
      definitionForDate('2026-12-15'),
    );
  });

  it('varies between dates', () => {
    expect(definitionForDate('2026-12-15')).not.toEqual(
      definitionForDate('2026-12-16'),
    );
  });

  it('keeps the region inside the canvas and the color in the palette', () => {
    for (let day = 1; day <= 28; day += 1) {
      const definition = definitionForDate(
        `2026-12-${String(day).padStart(2, '0')}`,
      );
      expect(definition.region.x).toBeGreaterThanOrEqual(0);
      expect(definition.region.x + definition.region.width).toBeLessThanOrEqual(
        CANVAS_WIDTH,
      );
      expect(definition.region.y).toBeGreaterThanOrEqual(0);
      expect(
        definition.region.y + definition.region.height,
      ).toBeLessThanOrEqual(CANVAS_HEIGHT);
      expect(definition.color).toBeGreaterThanOrEqual(0);
      expect(definition.color).toBeLessThan(PALETTE.length);
      expect(definition.target).toBeGreaterThanOrEqual(3);
      expect(definition.target).toBeLessThanOrEqual(10);
      expect(definition.description).toContain(PALETTE[definition.color]);
    }
  });

  it('ends at the next UTC midnight', () => {
    const { start, end } = challengeWindow('2026-12-15');
    expect(start.toISOString()).toBe('2026-12-15T00:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-16T00:00:00.000Z');
  });
});

describe('matchesChallenge', () => {
  const definition = definitionForDate('2026-12-15');
  const inside = {
    x: definition.region.x,
    y: definition.region.y + definition.region.height - 1,
    color: definition.color,
  };

  it('matches a placement of the right color inside the region', () => {
    expect(matchesChallenge(inside, definition)).toBe(true);
  });

  it('rejects the wrong color', () => {
    expect(
      matchesChallenge(
        { ...inside, color: (definition.color + 1) % PALETTE.length },
        definition,
      ),
    ).toBe(false);
  });

  it('rejects placements outside the region', () => {
    expect(
      matchesChallenge(
        {
          x: definition.region.x + definition.region.width,
          y: inside.y,
          color: definition.color,
        },
        definition,
      ),
    ).toBe(false);
  });
});
