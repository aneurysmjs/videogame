import { describe, expect, it } from 'vitest';
import {
  cuboidOf,
  EDGE_MEMBERSHIP,
  interactionGroups,
  interacts,
  LAYERS,
  LEVEL_MEMBERSHIP,
  levelSolids,
  PHYSICS,
} from '@/modules/game/lib/bodies';
import { STEP } from '@/modules/game/lib/clock';
import type { Box } from '@/modules/game/lib/level';
import { MOVEMENT } from '@/modules/game/lib/physics';

describe('PHYSICS', () => {
  it('runs at the game’s own step and falls at its own gravity', () => {
    expect(PHYSICS.timestep).toBe(STEP);
    expect(PHYSICS.gravity).toBe(MOVEMENT.gravity);
  });
});

describe('interactionGroups', () => {
  it('puts what a collider is in the upper 16 bits and what it meets in the lower', () => {
    expect(interactionGroups({ is: ['projectiles'], meets: ['level', 'enemies'] })).toBe(
      ((LAYERS.projectiles << 16) | LAYERS.level | LAYERS.enemies) >>> 0,
    );
    expect(interactionGroups({ is: [], meets: [] })).toBe(0);
  });
});

describe('interacts', () => {
  const level = interactionGroups(LEVEL_MEMBERSHIP);
  const grenade = interactionGroups({ is: ['projectiles'], meets: ['level', 'enemies'] });
  const player = interactionGroups({ is: ['player'], meets: ['level', 'projectiles'] });
  const enemy = interactionGroups({ is: ['enemies'], meets: ['level', 'projectiles'] });

  it('lets two colliders touch when each is something the other meets', () => {
    expect(interacts(grenade, level)).toBe(true);
    expect(interacts(grenade, enemy)).toBe(true);
    expect(interacts(level, grenade)).toBe(true);
  });

  it('holds what meets the edge in, and lets what meets the level alone over it', () => {
    const edge = interactionGroups(EDGE_MEMBERSHIP);
    const rocket = interactionGroups({ is: ['projectiles'], meets: ['level', 'enemies'] });
    const grenade = interactionGroups({ is: ['projectiles'], meets: ['level', 'edge'] });

    expect(interacts(grenade, edge)).toBe(true);
    expect(interacts(rocket, edge)).toBe(false);
    expect(interacts(rocket, level)).toBe(true);
  });

  it('keeps them apart when either does not meet the other', () => {
    // The player meets grenades, but this one does not meet her: it passes through.
    expect(interacts(grenade, player)).toBe(false);
    expect(interacts(player, grenade)).toBe(false);
    expect(interacts(grenade, grenade)).toBe(false);
  });
});

describe('cuboidOf', () => {
  it('gives a box’s middle and half its size', () => {
    const box: Box = { min: { x: -1, y: 0, z: 2 }, max: { x: 3, y: 2, z: 3 } };

    expect(cuboidOf(box)).toEqual({
      centre: { x: 1, y: 1, z: 2.5 },
      half: { x: 2, y: 1, z: 0.5 },
    });
  });
});

describe('levelSolids', () => {
  const block: Box = { min: { x: 1, y: 0, z: 1 }, max: { x: 2, y: 1, z: 2 } };
  const solids = levelSolids({ halfExtent: 10, blocks: [block] });
  const [floor, ...rest] = solids;
  const walls = rest.slice(0, 4);

  it('lays a floor whose top is y = 0, running under the walls', () => {
    expect(floor.centre.y + floor.half.y).toBe(0);
    expect(floor.half.x).toBe(10 + PHYSICS.edgeThickness);
    expect(floor.half.z).toBe(10 + PHYSICS.edgeThickness);
  });

  it('stands a wall just past each edge, from under the floor to over anything thrown', () => {
    for (const wall of walls) {
      // Its face toward the floor, on the axis it stands across.
      const inner =
        wall.centre.x === 0
          ? Math.abs(wall.centre.z) - wall.half.z
          : Math.abs(wall.centre.x) - wall.half.x;
      expect(inner).toBe(10);
      expect(wall.centre.y - wall.half.y).toBe(-PHYSICS.floorDepth);
      expect(wall.centre.y + wall.half.y).toBe(PHYSICS.edgeHeight);
    }
    // One on each side.
    expect(
      walls
        .map(({ centre }) => Math.sign(centre.x) + 2 * Math.sign(centre.z))
        .sort((a, b) => a - b),
    ).toEqual([-2, -1, 1, 2]);
  });

  it('then each block as it is', () => {
    expect(solids).toHaveLength(5 + 1);
    expect(solids[5]).toEqual({ ...cuboidOf(block), layer: 'level' });
  });

  it('makes the walls the edge, and the floor and the blocks the level', () => {
    expect(solids.map(({ layer }) => layer)).toEqual([
      'level',
      'edge',
      'edge',
      'edge',
      'edge',
      'level',
    ]);
  });
});
