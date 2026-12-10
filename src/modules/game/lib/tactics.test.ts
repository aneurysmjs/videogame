import { describe, expect, it } from 'vitest';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import { createNavGrid, isWalkable, lineWalkable } from '@/modules/game/lib/navigation';
import { clearLine } from '@/modules/game/lib/ray';
import {
  type Battlefield,
  distanceToLine,
  isHidden,
  leadAim,
  pickShelter,
  pickSpot,
  searchPoints,
  spotHolds,
  TACTICS,
} from '@/modules/game/lib/tactics';

const EYE = 1.2;
const CHEST = 1.1;
const NEAR = 6;
const FAR = 12;

function at(x: number, z: number): Vec3 {
  return { x, y: 0, z };
}

function box({
  minX,
  minZ,
  maxX,
  maxZ,
  height = 3,
}: {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  height?: number;
}): Box {
  return { min: { x: minX, y: 0, z: minZ }, max: { x: maxX, y: height, z: maxZ } };
}

function flat(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

/** A fight over `target` on a 60 by 60 floor with `blocks` on it. */
function field(target: Vec3, blocks: Box[] = []): Battlefield {
  return {
    target,
    aim: { ...target, y: CHEST },
    grid: createNavGrid({ halfExtent: 30, blocks }, { radius: 0.55, height: 1.5 }),
    blocks,
    eyeHeight: EYE,
    width: 0.9,
    near: NEAR,
    far: FAR,
  };
}

describe('distanceToLine', () => {
  it('is the distance to the nearest point of the line, its ends included', () => {
    expect(distanceToLine(at(5, 3), at(0, 0), at(10, 0))).toBeCloseTo(3);
    expect(distanceToLine(at(-4, 3), at(0, 0), at(10, 0))).toBeCloseTo(5);
    expect(distanceToLine(at(3, 4), at(0, 0), at(0, 0))).toBeCloseTo(5);
  });
});

describe('leadAim', () => {
  const origin = { x: 0, y: 1.2, z: 0 };
  const target = { x: 10, y: 1.1, z: 0 };

  it('aims at a target that stands still, and at where it is now with no lead', () => {
    expect(leadAim({ origin, target, velocity: at(0, 0), speed: 18 })).toEqual(target);
    expect(leadAim({ origin, target, velocity: at(0, 6), speed: 18, lead: 0 })).toEqual(target);
  });

  it('aims where a target that keeps going will be when the shot gets there', () => {
    for (const velocity of [at(0, 6), at(-4, 3), at(5, -2)]) {
      const aim = leadAim({ origin, target, velocity, speed: 18 });
      const flight = Math.hypot(aim.x - origin.x, aim.y - origin.y, aim.z - origin.z) / 18;

      expect(aim.x).toBeCloseTo(target.x + velocity.x * flight);
      expect(aim.z).toBeCloseTo(target.z + velocity.z * flight);
      expect(aim.y).toBe(target.y);
    }
  });

  it('aims part of the way ahead with part of the lead', () => {
    const full = leadAim({ origin, target, velocity: at(0, 6), speed: 18 });
    const half = leadAim({ origin, target, velocity: at(0, 6), speed: 18, lead: 0.5 });

    expect(half.z).toBeCloseTo(full.z / 2);
    expect(half.x).toBeCloseTo(target.x);
  });

  it('does not follow a jump: only movement over the floor counts', () => {
    const running = leadAim({ origin, target, velocity: at(0, 6), speed: 18 });
    const jumping = leadAim({ origin, target, velocity: { x: 0, y: 8.5, z: 6 }, speed: 18 });

    expect(jumping).toEqual(running);
  });

  it('never aims further ahead than the target goes in a couple of seconds', () => {
    // Faster than the shot and running away: nothing can catch it.
    const aim = leadAim({ origin, target, velocity: at(30, 0), speed: 18 });

    expect(aim.x - target.x).toBeLessThanOrEqual(30 * TACTICS.maxLead);
    expect(Number.isFinite(aim.x)).toBe(true);
  });
});

describe('spotHolds', () => {
  it('holds at fighting distance with a clear line of fire', () => {
    expect(spotHolds(at(9, 0), field(at(0, 0)))).toBe(true);
  });

  it('does not hold too close, too far, or behind a block', () => {
    const open = field(at(0, 0));
    const walled = field(at(0, 0), [box({ minX: 4, minZ: -2, maxX: 5, maxZ: 2 })]);

    expect(spotHolds(at(4, 0), open)).toBe(false);
    expect(spotHolds(at(20, 0), open)).toBe(false);
    expect(spotHolds(at(9, 0), walled)).toBe(false);
  });

  it('lets the target stroll a little further off before the place is given up', () => {
    const open = field(at(0, 0));

    expect(spotHolds(at(12.5, 0), open)).toBe(true);
    expect(spotHolds(at(12.5, 0), open, 0)).toBe(false);
  });

  it('needs the whole fighter out from behind a wall, not only its eye', () => {
    // A wall across the way to the target, ending at z = 2.5.
    const walled = field(at(0, 0), [box({ minX: 8, minZ: -2.5, maxX: 9, maxZ: 2.5 })]);
    const eyeOut = at(10.5, 3.5);

    // Its eye has a line past the end of the wall...
    expect(clearLine({ ...eyeOut, y: EYE }, walled.aim, walled.blocks)).toBe(true);
    // ...but one shoulder is still behind it: a step short of there would see nothing.
    expect(spotHolds(eyeOut, walled)).toBe(false);
    expect(spotHolds(at(10.5, 4.5), walled)).toBe(true);
  });
});

describe('isHidden', () => {
  // A wall across the way to the target, five units long.
  const wall = box({ minX: 8, minZ: -2.5, maxX: 9, maxZ: 2.5 });
  const walled = field(at(0, 0), [wall]);

  it('is out of sight behind a wall, and in sight beside it or with no wall', () => {
    expect(isHidden(at(10.5, 0), walled)).toBe(true);
    expect(isHidden(at(10.5, 6), walled)).toBe(false);
    expect(isHidden(at(10.5, 0), field(at(0, 0)))).toBe(false);
  });

  it('is in sight with a shoulder showing past the end of the wall', () => {
    const edge = at(10.5, 3);

    // Its eye is behind the wall, so it cannot shoot from there, and yet it can be shot.
    expect(clearLine({ ...edge, y: EYE }, walled.aim, walled.blocks)).toBe(false);
    expect(isHidden(edge, walled)).toBe(false);
  });

  it('is in sight behind something low enough to shoot over', () => {
    const low = field(at(0, 0), [box({ minX: 8, minZ: -2.5, maxX: 9, maxZ: 2.5, height: 1 })]);

    expect(isHidden(at(10.5, 0), low)).toBe(false);
  });
});

describe('pickShelter', () => {
  const wall = box({ minX: 8, minZ: -2.5, maxX: 9, maxZ: 2.5 });
  const walled = field(at(0, 0), [wall]);
  // Shooting from past the end of the wall.
  const from = at(10.5, 4.5);

  it('finds a place out of sight a short dash away: behind the wall it stands by', () => {
    const shelter = pickShelter({ from, field: walled }) as Vec3;

    expect(isHidden(shelter, walled)).toBe(true);
    expect(isWalkable(walled.grid, shelter)).toBe(true);
    expect(lineWalkable(walled.grid, from, shelter)).toBe(true);
    // The nearest there is: two units back along the wall, not somewhere deeper behind it.
    expect(flat(from, shelter)).toBeCloseTo(2);
  });

  it('stays where it is when that is already out of sight', () => {
    expect(pickShelter({ from: at(10.5, 0), field: walled })).toEqual(at(10.5, 0));
  });

  it('has nowhere to hide in the open, or with the wall too far to dash to', () => {
    expect(pickShelter({ from, field: field(at(0, 0)) })).toBeNull();
    expect(pickShelter({ from: at(10.5, 9), field: walled })).toBeNull();
  });

  it('does not count a place it cannot go straight to: the far side of the wall it faces', () => {
    // In front of the wall, on the target's side: out of sight is right there, through it.
    expect(pickShelter({ from: at(7, 0), field: walled })).toBeNull();
  });

  it('does not take something low for a hiding place', () => {
    const low = field(at(0, 0), [box({ minX: 8, minZ: -2.5, maxX: 9, maxZ: 2.5, height: 1 })]);

    expect(pickShelter({ from, field: low })).toBeNull();
  });

  it('hides apart from an ally already hiding there', () => {
    const first = pickShelter({ from, field: walled }) as Vec3;
    const ally = { position: first, spot: first };
    const second = pickShelter({ from, field: walled, allies: [ally] }) as Vec3;

    expect(isHidden(second, walled)).toBe(true);
    expect(flat(first, second)).toBeGreaterThan(1.5);
  });
});

describe('pickSpot', () => {
  const ideal = 10;

  it('picks a place at fighting distance with a clear line of fire', () => {
    const open = field(at(0, 0));
    const spot = pickSpot({ from: at(25, 3), field: open, ideal });

    expect(spot).not.toBeNull();
    expect(spotHolds(spot as Vec3, open, 0)).toBe(true);
    // On its own side of the target: it does not run round for nothing.
    expect((spot as Vec3).x).toBeGreaterThan(5);
  });

  it('stays where it is when that is already a good place', () => {
    const from = at(ideal, 0);

    expect(pickSpot({ from, field: field(at(0, 0)), ideal })).toEqual(from);
  });

  it('moves out from behind a block to where it can shoot from', () => {
    // A wall between it and the target.
    const walled = field(at(0, 0), [box({ minX: 4, minZ: -3, maxX: 5, maxZ: 3 })]);
    const from = at(10, 0);

    expect(spotHolds(from, walled, 0)).toBe(false);

    const spot = pickSpot({ from, field: walled, ideal }) as Vec3;

    expect(spotHolds(spot, walled, 0)).toBe(true);
    expect(isWalkable(walled.grid, spot)).toBe(true);
  });

  it('has nowhere to go when the target cannot be shot at from anywhere', () => {
    // Walled in on every side.
    const sealed = field(at(0, 0), [
      box({ minX: -3, minZ: -3, maxX: 3, maxZ: -2 }),
      box({ minX: -3, minZ: 2, maxX: 3, maxZ: 3 }),
      box({ minX: -3, minZ: -3, maxX: -2, maxZ: 3 }),
      box({ minX: 2, minZ: -3, maxX: 3, maxZ: 3 }),
    ]);

    expect(pickSpot({ from: at(10, 0), field: sealed, ideal })).toBeNull();
  });

  it('gets away from a place it has to leave', () => {
    const from = at(ideal, 0);
    const spot = pickSpot({ from, field: field(at(0, 0)), ideal, avoid: from }) as Vec3;

    expect(flat(spot, from)).toBeGreaterThanOrEqual(TACTICS.shiftDistance);
    // A sidestep, not a trip across the map.
    expect(flat(spot, from)).toBeLessThan(6);
  });

  it('moves toward the distance it likes when it has to move anyway', () => {
    const open = field(at(0, 0));
    const from = at(9, 0);
    const far = pickSpot({ from, field: open, ideal: 11.5, avoid: from }) as Vec3;
    const close = pickSpot({ from, field: open, ideal: 6.5, avoid: from }) as Vec3;

    expect(flat(far, open.target)).toBeGreaterThan(9.5);
    expect(flat(close, open.target)).toBeLessThan(8.5);
  });

  it('keeps to the place it already chose rather than a neighbour that is as good', () => {
    const open = field(at(0, 0));
    const current = at(9.6, 1);
    const spot = pickSpot({ from: at(14, 1), field: open, ideal, current }) as Vec3;

    expect(flat(spot, current)).toBeLessThan(TACTICS.stickyWithin);
  });

  it('stands apart from an ally, and out of the line it shoots along', () => {
    const open = field(at(0, 0));
    const ally = { position: at(10, 0), spot: at(10, 0) };
    // Coming up right behind the ally.
    const spot = pickSpot({ from: at(16, 0), field: open, ideal, allies: [ally] }) as Vec3;

    expect(flat(spot, ally.position)).toBeGreaterThan(TACTICS.room);
    expect(distanceToLine(spot, ally.position, open.target)).toBeGreaterThan(TACTICS.laneWidth);
    expect(distanceToLine(ally.position, spot, open.target)).toBeGreaterThan(TACTICS.laneWidth);
  });

  it('spreads a group round its target', () => {
    const open = field(at(0, 0));
    const spots: Vec3[] = [];

    // Five arriving from the same side, each choosing after the ones before.
    for (let id = 0; id < 5; id++) {
      const allies = spots.map((spot) => ({ position: spot, spot }));
      spots.push(
        pickSpot({ from: at(20, id - 2), field: open, ideal, allies, phase: id * 2.4 }) as Vec3,
      );
    }

    const bearings = spots.map((spot) => Math.atan2(spot.x, spot.z)).sort((a, b) => a - b);

    for (let i = 1; i < bearings.length; i++) {
      expect(bearings[i] - bearings[i - 1]).toBeGreaterThan(0.3);
    }
    // And still from their own side: nobody ran right round the back.
    expect(bearings[bearings.length - 1] - bearings[0]).toBeLessThan(Math.PI * 1.2);
  });

  it('would rather stand behind a low block than in the open on the other side', () => {
    // A wall straight ahead leaves a place to shoot from on either side of it, as good as each
    // other, but for a crate to shoot over in front of one of them.
    const wall = box({ minX: 6, minZ: -1.5, maxX: 7, maxZ: 1.5 });
    const crate = (side: 1 | -1) =>
      box({
        minX: 8.8,
        minZ: side === 1 ? 2.2 : -3.2,
        maxX: 9.8,
        maxZ: side === 1 ? 3.2 : -2.2,
        height: 0.75,
      });

    for (const side of [1, -1] as const) {
      const covered = field(at(0, 0), [wall, crate(side)]);
      const spot = pickSpot({ from: at(14, 0), field: covered, ideal }) as Vec3;

      expect(Math.sign(spot.z), `crate on side ${side}`).toBe(side);
      expect(spotHolds(spot, covered, 0)).toBe(true);
    }
  });
});

describe('pickSpot, with somewhere to get out of sight', () => {
  const ideal = 10;

  it('sidesteps toward the pillar it can step behind, whichever side that is', () => {
    for (const side of [1, -1] as const) {
      // A pillar off to one side of a fighter that has to move.
      const pillar = box({ minX: 7, minZ: side * 4.5 - 1, maxX: 9, maxZ: side * 4.5 + 1 });
      const beside = field(at(0, 0), [pillar]);
      const from = at(10, 0);
      const spot = pickSpot({ from, field: beside, ideal, avoid: from }) as Vec3;
      const shelter = pickShelter({ from: spot, field: beside }) as Vec3;

      expect(Math.sign(spot.z), `pillar on side ${side}`).toBe(side);
      expect(spotHolds(spot, beside, 0)).toBe(true);
      // From there, out of sight is a step away.
      expect(flat(spot, shelter)).toBeLessThanOrEqual(TACTICS.cornerWithin);
    }
  });
});

describe('searchPoints', () => {
  const open = createNavGrid({ halfExtent: 30, blocks: [] }, { radius: 0.55, height: 1.5 });

  it('looks first where the target was heading, then to either side of that way', () => {
    const places = searchPoints({
      from: at(0, 0),
      heading: at(6, 0),
      grid: open,
      blocks: [],
      eyeHeight: EYE,
    });

    expect(places[0].x).toBeGreaterThan(4);
    expect(places[0].z).toBeCloseTo(0);
    // Nowhere behind the way they went, while there is ground ahead still to check.
    expect(places).toHaveLength(3);
    for (const place of places) {
      expect(place.x).toBeGreaterThan(0);
    }
  });

  it('gives places that can be walked to, apart from each other, and no more than asked for', () => {
    const wall = [box({ minX: 3, minZ: -4, maxX: 4, maxZ: 4 })];

    for (const blocks of [[], wall]) {
      const grid = createNavGrid({ halfExtent: 30, blocks }, { radius: 0.55, height: 1.5 });
      const places = searchPoints({
        from: at(0, 0),
        heading: null,
        grid,
        blocks,
        eyeHeight: EYE,
        count: 3,
      });

      expect(places).toHaveLength(3);
      for (const [i, place] of places.entries()) {
        expect(isWalkable(grid, place)).toBe(true);
        for (const other of places.slice(i + 1)) {
          expect(flat(place, other)).toBeGreaterThanOrEqual(TACTICS.searchApart);
        }
      }
    }
  });

  it('looks behind what the target could be hiding behind before the open ground', () => {
    const blocks = [box({ minX: 3, minZ: -4, maxX: 4, maxZ: 4 })];
    const grid = createNavGrid({ halfExtent: 30, blocks }, { radius: 0.55, height: 1.5 });
    const from = at(0, 0);
    const [first] = searchPoints({ from, heading: null, grid, blocks, eyeHeight: EYE });

    expect(clearLine({ ...from, y: EYE }, { ...first, y: EYE }, blocks)).toBe(false);
  });

  it('looks ahead no further than the target could have run in a straight line', () => {
    const blocks = [box({ minX: 4, minZ: -6, maxX: 5, maxZ: 6 })];
    const grid = createNavGrid({ halfExtent: 30, blocks }, { radius: 0.55, height: 1.5 });
    const [first] = searchPoints({
      from: at(0, 0),
      heading: at(6, 0),
      grid,
      blocks,
      eyeHeight: EYE,
    });

    // Up to the wall, not through it.
    expect(first.x).toBeGreaterThan(2);
    expect(first.x).toBeLessThan(4);
    expect(first.z).toBeCloseTo(0);
  });
});
