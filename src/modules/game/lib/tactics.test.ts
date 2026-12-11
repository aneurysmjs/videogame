import { describe, expect, it } from 'vitest';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import { createNavGrid, isWalkable, lineWalkable } from '@/modules/game/lib/navigation';
import { clearLine } from '@/modules/game/lib/ray';
import {
  type Battlefield,
  distanceToLine,
  isHidden,
  leadAim,
  pickBound,
  pickShelter,
  pickSpot,
  searchPoints,
  spotHolds,
  TACTICS,
  wayInShadow,
} from '@/modules/game/lib/tactics';

const EYE = 1.2;
const CHEST = 1.1;
const NEAR = 6;
const FAR = 12;

function at(x: number, z: number): Vec3 {
  return { x, y: 0, z };
}

interface BoxParams {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  height?: number;
}

function box({ minX, minZ, maxX, maxZ, height = 3 }: BoxParams): Box {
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

describe('pickBound', () => {
  // The target at the middle; a wall between it and a fighter coming from the east, whose
  // place to shoot from is past the wall's end.
  const wall = box({ minX: 14, minZ: -2.5, maxX: 15, maxZ: 2.5 });
  const walled = field(at(0, 0), [wall]);
  const from = at(24, 1);
  const goal = at(9, 4);

  it('makes for the far side of a wall on its way: out of sight, and nearer its goal', () => {
    const bound = pickBound({ from, goal, field: walled }) as Vec3;

    expect(isHidden(bound, walled)).toBe(true);
    expect(isWalkable(walled.grid, bound)).toBe(true);
    // Against the wall, on the side away from the target, toward the end it will come round.
    expect(bound.x).toBeGreaterThan(15);
    expect(bound.x).toBeLessThan(16.5);
    expect(bound.z).toBeGreaterThan(0);
    expect(flat(from, goal) - flat(bound, goal)).toBeGreaterThan(TACTICS.boundGain);
  });

  it('has nowhere to make for in the open, or behind something low', () => {
    const low = field(at(0, 0), [box({ minX: 14, minZ: -2.5, maxX: 15, maxZ: 2.5, height: 1 })]);

    expect(pickBound({ from, goal, field: field(at(0, 0)) })).toBeNull();
    expect(pickBound({ from, goal, field: low })).toBeNull();
  });

  it('has nowhere to make for when the ground behind the wall cannot be stood on', () => {
    // Coming past the end of the wall. Something low fills the wall's shadow: out of sight
    // there, but nowhere to stand, and the ground beside it is in plain view.
    const start = at(24, 5);
    const rubble = box({ minX: 15, minZ: -3.5, maxX: 23, maxZ: 3.5, height: 1 });

    expect(pickBound({ from: start, goal, field: walled })).not.toBeNull();
    expect(pickBound({ from: start, goal, field: field(at(0, 0), [wall, rubble]) })).toBeNull();
  });

  it('leaves out a place that gets it hardly any nearer: it is behind that wall already', () => {
    expect(pickBound({ from: at(15.9, 0), goal, field: walled })).toBeNull();
  });

  it('leaves out a wall further off than it runs in one go', () => {
    const bound = pickBound({ from: at(25.5, 1), goal, field: walled }) as Vec3;

    expect(flat(at(25.5, 1), bound)).toBeLessThanOrEqual(TACTICS.bound);
    expect(pickBound({ from: at(27, 1), goal, field: walled })).toBeNull();
  });

  it('makes for the wall on its way, not the nearest one', () => {
    // Another wall, nearer the fighter but off to the side of where it is going.
    const aside = box({ minX: 14, minZ: 6, maxX: 15, maxZ: 11 });
    const two = field(at(0, 0), [wall, aside]);
    const start = at(22, 6);
    const bound = pickBound({ from: start, goal: at(9, -3), field: two }) as Vec3;
    const other = pickBound({ from: start, goal: at(9, 9), field: two }) as Vec3;

    // Going to the south side it passes behind the first wall, further off as that is...
    expect(bound.z).toBeLessThan(3);
    // ...and going to the north side, behind the other.
    expect(other.z).toBeGreaterThan(6);
    expect(flat(start, other)).toBeLessThan(flat(start, bound));
  });

  it('counts the walk round what is in the way: the wall straight ahead is not the short way', () => {
    // A barricade across the way to the wall ahead: nothing to hide behind, and a walk round.
    // The way to another wall, a little further, is clear.
    const barricade = box({ minX: 12, minZ: -4, maxX: 13, maxZ: 4, height: 1 });
    const ahead = box({ minX: 8, minZ: -2.5, maxX: 9, maxZ: 2.5 });
    const clear = box({ minX: 8, minZ: 6, maxX: 9, maxZ: 11 });
    const start = at(17, 3);
    const blocked = field(at(0, 0), [barricade, ahead, clear]);
    const open = field(at(0, 0), [ahead, clear]);
    const bound = pickBound({ from: start, goal: at(4, 6), field: blocked }) as Vec3;

    expect(bound.z).toBeGreaterThan(6);
    expect(lineWalkable(blocked.grid, start, bound)).toBe(true);
    // Without the barricade, the wall ahead is the short way.
    expect((pickBound({ from: start, goal: at(4, 6), field: open }) as Vec3).z).toBeLessThan(3);
  });

  it('makes for another place when an ally is already at that one', () => {
    const first = pickBound({ from, goal, field: walled }) as Vec3;
    const second = pickBound({
      from,
      goal,
      field: walled,
      allies: [{ position: first, spot: null }],
    }) as Vec3;

    expect(isHidden(second, walled)).toBe(true);
    expect(flat(first, second)).toBeGreaterThan(1.5);
  });
});

describe('wayInShadow', () => {
  // A place hidden behind a wall: everything behind it on the line from the target is hidden
  // by the same wall.
  const wall = box({ minX: 14, minZ: -2.5, maxX: 15, maxZ: 2.5 });
  const walled = field(at(0, 0), [wall]);
  const place = at(15.9, 1);

  it('heads across to the shadow behind the place, ahead of where it is, not at the place', () => {
    const from = at(24, 5);
    const toward = wayInShadow(from, place, walled);

    // A point out of sight, further from the target than the place and nearer it than the
    // fighter is.
    expect(isHidden(toward, walled)).toBe(true);
    expect(toward.x).toBeGreaterThan(place.x + 1);
    expect(toward.x).toBeLessThan(from.x - 1);
    // On the line from the target through the place.
    expect(distanceToLine(toward, at(0, 0), at(place.x * 2, place.z * 2))).toBeLessThan(0.01);
  });

  it('comes up along the shadow once it is in it, and goes straight to the place at the end', () => {
    const inShadow = at(22.26, 1.4);
    const toward = wayInShadow(inShadow, place, walled);

    expect(distanceToLine(toward, at(0, 0), inShadow)).toBeLessThan(0.05);
    expect(flat(toward, place)).toBeLessThan(flat(inShadow, place));
    expect(wayInShadow(at(17, 1.5), place, walled)).toEqual(place);
  });

  it('goes straight to a place it is beside or in front of: there is no shadow to come through', () => {
    expect(wayInShadow(at(15.9, 6), place, walled)).toEqual(place);
    expect(wayInShadow(at(12, 4), place, walled)).toEqual(place);
  });

  it('goes straight to the place when the shadow behind it cannot be walked in', () => {
    const behind = box({ minX: 18, minZ: -3, maxX: 23, maxZ: 5 });
    const blocked = field(at(0, 0), [wall, behind]);

    expect(wayInShadow(at(24, 6), place, blocked)).toEqual(place);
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
