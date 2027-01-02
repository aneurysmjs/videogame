import { describe, expect, it } from 'vitest';
import { CONTENT } from '@/modules/game/infra/content';
import { TEST_LEVEL } from '@/modules/game/lib/fixtures';
import { at, cover, type Level, pillar, type Vec3 } from '@/modules/game/lib/level';
import {
  isSeen,
  pickPlace,
  placesOf,
  SPAWNS,
  type SpawnLevel,
} from '@/modules/game/lib/online/spawns';
import { EYES, overlaps, PLAYER_SIZE, playerBox } from '@/modules/game/lib/physics';
import { clearLine } from '@/modules/game/lib/ray';

const LENS = CONTENT.camera.settings;

/** Whether a player can be put at `spot` on `level`: on its floor, in no block. */
function isFree(spot: Vec3, level: SpawnLevel): boolean {
  const limit = level.halfExtent - PLAYER_SIZE.width / 2;

  return (
    spot.y === 0 &&
    Math.max(Math.abs(spot.x), Math.abs(spot.z)) <= limit &&
    level.blocks.every((block) => !overlaps(playerBox(spot), block))
  );
}

/** How far apart two places are. */
function between(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** A floor with a wall across its middle, from edge to edge, higher than any camera. */
const HALVED: Level = {
  ...TEST_LEVEL,
  blocks: [{ ...cover('wall', { x: 0, z: 0, length: TEST_LEVEL.halfExtent * 2, along: 'x' }) }].map(
    (block) => ({ ...block, max: { ...block.max, y: 12 } }),
  ),
};

describe('the places of a level', () => {
  it('are all on the floor and clear of its blocks, on every shipped level', () => {
    expect(CONTENT.levels.length).toBeGreaterThan(0);
    for (const level of CONTENT.levels) {
      const places = placesOf(level);

      expect(places.length, level.id).toBeGreaterThan(50);
      expect(
        places.every((place) => isFree(place, level)),
        level.id,
      ).toBe(true);
    }
  });

  it('leave out one inside a block, or too near its side', () => {
    const open: Level = { ...TEST_LEVEL, blocks: [] };
    const [first] = placesOf(open);
    const blocked: Level = { ...open, blocks: [pillar(first.x, first.z)] };

    expect(placesOf(blocked)).not.toContainEqual(first);
    expect(placesOf(blocked).length).toBeLessThan(placesOf(open).length);
  });
});

describe('a place seen', () => {
  const open: Level = { ...TEST_LEVEL, blocks: [] };

  it('is one with nothing between, and not one behind a wall', () => {
    expect(isSeen(at(0, -6), at(0, 6), { level: open, lens: LENS })).toBe(true);
    expect(isSeen(at(0, -6), at(0, 6), { level: HALVED, lens: LENS })).toBe(false);
  });

  it('is one only the camera sees, over a wall that hides it from her eyes', () => {
    const wall = cover('wall', { x: 0, z: 4, length: TEST_LEVEL.halfExtent * 2, along: 'x' });
    const low: Level = { ...open, blocks: [{ ...wall, max: { ...wall.max, y: 2 } }] };
    const foe = at(0, 6);
    const place = at(0, -8);
    const eyes = { ...foe, y: EYES };

    expect(
      SPAWNS.hidden.some((y) => clearLine(eyes, { ...place, y }, low.blocks)),
      'her eyes see her',
    ).toBe(false);
    expect(isSeen(place, foe, { level: low, lens: LENS })).toBe(true);
  });
});

describe('the place picked', () => {
  /** Every shipped level in parts, so that no test is long on a slow runner. */
  const parts = CONTENT.levels.flatMap((level) => {
    const count = Math.ceil(placesOf(level).length / 150);

    return Array.from({ length: count }, (_, part) => ({ id: level.id, level, part, count }));
  });

  it.each(parts)(
    'is hidden and far, wherever the other stands on $id, part $part of $count',
    ({ level, part, count }) => {
      const on = { level, lens: LENS };
      const wrong = placesOf(level).filter((foe, index) => {
        if (index % count !== part) {
          return false;
        }
        const place = pickPlace({ ...on, foes: [foe], roll: [index] });

        return (
          !place || isSeen(place, foe, on) || between(place, foe) < SPAWNS.far * level.halfExtent
        );
      });

      expect(wrong).toEqual([]);
    },
  );

  it('is any of them with nobody to hide from, as the roll has it', () => {
    const level = HALVED;
    const picked = Array.from({ length: 40 }, (_, roll) =>
      pickPlace({ level, lens: LENS, foes: [], roll: [roll] }),
    );

    expect(new Set(picked.map((place) => JSON.stringify(place))).size).toBeGreaterThan(10);
    expect(pickPlace({ level, lens: LENS, foes: [], roll: [3] })).toEqual(picked[3]);
  });

  it('is the furthest hidden one when none hidden is far', () => {
    // She stands at the wall's foot: all behind it is nearer than far asks, but for the corners.
    const foe = at(0, 1);
    const level: Level = { ...HALVED, halfExtent: 4 };
    const near = { ...level, blocks: level.blocks };
    const hidden = placesOf(near).filter(
      (place) => !isSeen(place, foe, { level: near, lens: LENS }),
    );
    const foes = [foe, at(-3, -3), at(3, -3)];
    const place = pickPlace({ level: near, lens: LENS, foes: [foe], roll: [1] });

    expect(hidden.length).toBeGreaterThan(0);
    expect(hidden).toContainEqual(place);
    // And when none is hidden, the furthest of all.
    const seen = pickPlace({ level: near, lens: LENS, foes, roll: [1] });
    const least = (spot: Vec3) => Math.min(...foes.map((each) => between(spot, each)));
    expect(seen && least(seen)).toBe(Math.max(...placesOf(near).map(least)));
  });

  it('is none on a level with no room', () => {
    const level: Level = { ...TEST_LEVEL, halfExtent: 1, blocks: [pillar(0, 0)] };

    expect(pickPlace({ level, lens: LENS, foes: [], roll: [1] })).toBeNull();
  });
});
