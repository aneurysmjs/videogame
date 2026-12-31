import { describe, expect, it } from 'vitest';
import type { Touch } from '@/modules/game/lib/bodies';
import type { Target } from '@/modules/game/lib/enemies';
import {
  type BlastTuning,
  blastShare,
  EXPLOSION,
  type Explosion,
} from '@/modules/game/lib/explosions';
import {
  TEST_C4,
  TEST_GRENADE_LAUNCHER,
  TEST_GRENADES,
  TEST_PLANT,
} from '@/modules/game/lib/fixtures';
import type { Grenade } from '@/modules/game/lib/grenades';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import { PLANT, type PlantedCharge } from '@/modules/game/lib/planted';
import { length, sub, UNTURNED, ZERO } from '@/modules/game/lib/vec3';
import {
  blastSegments,
  type DebugSegment,
  debugSegments,
  grenadesAt,
  markContacts,
  NO_PHYSICS_DEBUG,
  PHYSICS_DEBUG,
  plantedSegments,
  radiusAtShare,
  trackPaths,
} from '@/modules/studio/lib/physicsDebug';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

const WEAPON = TEST_GRENADE_LAUNCHER.id;
const GRAVITY = 25;

/** A grenade of the test launcher's at `position`, going at `velocity`. */
function grenadeAt(id: number, position: Vec3, velocity: Vec3 = ZERO): Grenade {
  return {
    id,
    weapon: WEAPON,
    by: 0,
    phase: 'active',
    position,
    velocity,
    orientation: UNTURNED,
    spin: ZERO,
    fuse: TEST_GRENADES.fuse,
    asleep: false,
    steady: false,
  };
}

/** A barricade a metre high across the way at x 1 to 1.6. */
const BARRICADE: Box = { min: vec(1, 0, -3), max: vec(1.6, 1, 3) };

/** Someone standing on the floor at (x, 0, 0): 80 cm across, 1.8 m tall. */
function standingAt(id: number, x: number): Target {
  return { id, min: vec(x - 0.4, 0, -0.4), max: vec(x + 0.4, 1.8, 0.4) };
}

/** A grenade's blast on the floor 3 m short of the barricade, among those given. */
function blastAmong(among: readonly Target[], age = 0): Explosion {
  return {
    id: 1,
    at: vec(-3, 0.1, 0),
    radius: TEST_GRENADES.blastRadius,
    weapon: WEAPON,
    age,
    among,
  };
}

const inksOf = (segments: readonly DebugSegment[]) => segments.map(({ ink }) => ink);
const countOf = (segments: readonly DebugSegment[], ink: DebugSegment['ink']) =>
  segments.filter((segment) => segment.ink === ink).length;

describe('trackPaths', () => {
  it('adds a point each time a grenade has gone far enough, and none for less', () => {
    const one = trackPaths([], { grenades: [grenadeAt(1, vec(0, 1, 0))], dt: 0.1 });
    const short = trackPaths(one, {
      grenades: [grenadeAt(1, vec(PHYSICS_DEBUG.pathSpacing / 2, 1, 0))],
      dt: 0.1,
    });
    const far = trackPaths(short, { grenades: [grenadeAt(1, vec(0.5, 1, 0))], dt: 0.1 });

    expect(one).toEqual([{ id: 1, points: [vec(0, 1, 0)], gone: null }]);
    // The same path, not a copy: nothing to draw again.
    expect(short[0]).toBe(one[0]);
    expect(far[0].points).toEqual([vec(0, 1, 0), vec(0.5, 1, 0)]);
  });

  it('keeps the newest points only', () => {
    let paths = trackPaths([], { grenades: [grenadeAt(1, vec(0, 1, 0))], dt: 0 });
    for (let k = 1; k <= PHYSICS_DEBUG.pathPoints + 10; k += 1) {
      paths = trackPaths(paths, { grenades: [grenadeAt(1, vec(k, 1, 0))], dt: 0 });
    }

    expect(paths[0].points).toHaveLength(PHYSICS_DEBUG.pathPoints);
    expect(paths[0].points.at(-1)).toEqual(vec(PHYSICS_DEBUG.pathPoints + 10, 1, 0));
  });

  it('keeps a gone grenade’s path a while, then lets it go', () => {
    const flying = trackPaths([], { grenades: [grenadeAt(1, vec(0, 1, 0))], dt: 0 });

    const gone = trackPaths(flying, { grenades: [], dt: 0.5 });
    const later = trackPaths(gone, { grenades: [], dt: PHYSICS_DEBUG.path / 2 });
    const past = trackPaths(later, { grenades: [], dt: PHYSICS_DEBUG.path });

    expect(gone).toEqual([{ id: 1, points: [vec(0, 1, 0)], gone: 0 }]);
    expect(later[0].gone).toBe(PHYSICS_DEBUG.path / 2);
    expect(past).toEqual([]);
  });
});

describe('markContacts', () => {
  const touch = (at: Vec3): Touch => ({
    id: 1,
    touched: { kind: 'level' },
    at,
    normal: vec(0, -1, 0),
    speed: 8,
  });

  it('marks each touch, ages the marks on game time and lets them go', () => {
    const first = markContacts([], { touches: [touch(vec(1, 0, 0))], dt: 0.2 });
    const second = markContacts(first, { touches: [touch(vec(2, 0, 0))], dt: 0.5 });
    const past = markContacts(second, { touches: [], dt: PHYSICS_DEBUG.contact - 0.2 });

    expect(first).toEqual([{ at: vec(1, 0, 0), normal: vec(0, -1, 0), age: 0 }]);
    expect(second.map(({ at, age }) => ({ x: at.x, age }))).toEqual([
      { x: 1, age: 0.5 },
      { x: 2, age: 0 },
    ]);
    // Paused, no time passes: they wait.
    expect(markContacts(second, { touches: [], dt: 0 })).toEqual(second);
    expect(past.map(({ at }) => at.x)).toEqual([2]);
  });
});

describe('grenadesAt', () => {
  it('draws each between its last two steps, and a new one where it is', () => {
    const before = [grenadeAt(1, vec(0, 1, 0))];
    const now = [grenadeAt(1, vec(1, 2, 0)), grenadeAt(2, vec(5, 1, 0))];

    const drawn = grenadesAt({ now, before, alpha: 0.25 });

    expect(drawn.map(({ position }) => position)).toEqual([vec(0.25, 1.25, 0), vec(5, 1, 0)]);
  });
});

describe('radiusAtShare', () => {
  it('is where the blast still takes that share of its damage', () => {
    const halfAtEdge = { ...TEST_GRENADES, edgeDamage: 0.5 };

    const rings = [TEST_GRENADES, halfAtEdge].flatMap((blast) =>
      PHYSICS_DEBUG.falloff.flatMap((share) => {
        const ring = radiusAtShare(share, blast);

        return ring === null ? [] : [{ share, at: blastShare(ring, blast) }];
      }),
    );

    // Three rings with nothing left at the edge, one (¾) with half of it left there.
    expect(rings).toHaveLength(4);
    for (const { share, at } of rings) {
      expect(at).toBeCloseTo(share, 9);
    }
    expect(radiusAtShare(0.25, TEST_GRENADES)).toBeCloseTo(TEST_GRENADES.blastRadius * 0.75, 9);
    // Half of it is left at the edge: it never falls to a quarter, nor to a half.
    expect(radiusAtShare(0.25, halfAtEdge)).toBeNull();
    expect(radiusAtShare(0.5, halfAtEdge)).toBeNull();
  });
});

describe('radiusAtShare with an inner radius and a curve', () => {
  it('is still where the blast takes that share', () => {
    for (const falloff of ['linear', 'quadratic'] as const) {
      const blast = { ...TEST_GRENADES, innerRadius: 2, falloff };

      for (const share of PHYSICS_DEBUG.falloff) {
        expect(blastShare(radiusAtShare(share, blast)!, blast)).toBeCloseTo(share, 9);
      }
    }
  });

  it('is nowhere when its inner radius goes out to its radius: it never falls', () => {
    const blast = { ...TEST_GRENADES, innerRadius: TEST_GRENADES.blastRadius };

    expect(radiusAtShare(0.5, blast)).toBeNull();
  });
});

describe('blastSegments', () => {
  it('draws the lines the blast saw someone along: blocked by a barricade, clear over it', () => {
    const segments = blastSegments({
      explosion: blastAmong([standingAt(7, 2.5)]),
      blast: TEST_GRENADES,
      blocks: [BARRICADE],
    });
    const sight = segments.filter(({ ink }) => ink === 'clear' || ink === 'blocked');

    // Legs and middle behind it, the head over it: as `exposureOf` counts them.
    expect(inksOf(sight)).toEqual(['blocked', 'blocked', 'clear']);
    expect(sight.every(({ from }) => length(sub(from, vec(-3, 0.1, 0))) === 0)).toBe(true);
  });

  it('draws its centre, its reach and its damage falling off', () => {
    const segments = blastSegments({
      explosion: blastAmong([]),
      blast: TEST_GRENADES,
      blocks: [],
    });

    expect(countOf(segments, 'centre')).toBe(3);
    // Three circles round it, as far as it reaches.
    expect(countOf(segments, 'reach')).toBe(3 * PHYSICS_DEBUG.circle);
    const reach = segments.filter(({ ink }) => ink === 'reach');
    expect(reach.every(({ from }) => Math.abs(length(sub(from, vec(-3, 0.1, 0))) - 6) < 1e-9)).toBe(
      true,
    );
    expect(countOf(segments, 'falloff')).toBe(PHYSICS_DEBUG.falloff.length * PHYSICS_DEBUG.circle);
  });

  it('draws no line to someone out of its reach, and fades as it ages', () => {
    const far = standingAt(7, 20);

    const fresh = blastSegments({ explosion: blastAmong([far]), blast: TEST_GRENADES, blocks: [] });
    const old = blastSegments({
      explosion: blastAmong([far], EXPLOSION.shown / 2),
      blast: TEST_GRENADES,
      blocks: [],
    });

    expect(countOf(fresh, 'clear') + countOf(fresh, 'blocked')).toBe(0);
    expect(fresh[0].strength).toBe(1);
    expect(old[0].strength).toBeCloseTo(0.5, 9);
  });

  it('draws a ring at its inner radius, where it has one', () => {
    const ringOf = (blast: BlastTuning) =>
      blastSegments({ explosion: blastAmong([]), blast, blocks: [] }).filter(
        ({ ink }) => ink === 'inner',
      );

    expect(ringOf(TEST_GRENADES)).toEqual([]);
    expect(ringOf({ ...TEST_GRENADES, innerRadius: 0 })).toEqual([]);
    const ring = ringOf({ ...TEST_GRENADES, innerRadius: 1.5 });
    const { at: centre } = blastAmong([]);
    expect(ring).toHaveLength(PHYSICS_DEBUG.circle);
    for (const { from } of ring) {
      expect(Math.hypot(from.x - centre.x, from.z - centre.z)).toBeCloseTo(1.5, 9);
      expect(from.y).toBe(centre.y);
    }
  });

  it('draws only its centre and reach for a weapon with no blast of its own', () => {
    const segments = blastSegments({ explosion: blastAmong([]), blast: null, blocks: [] });

    expect(new Set(inksOf(segments))).toEqual(new Set(['centre', 'reach']));
  });
});

describe('debugSegments', () => {
  const params = {
    explosions: [],
    blocks: [],
    gravityOf: () => GRAVITY,
    blastOf: () => TEST_GRENADES,
  };

  it('draws a moving grenade’s velocity as an arrow as long as it goes in a tenth of a second', () => {
    const segments = debugSegments({
      ...params,
      debug: NO_PHYSICS_DEBUG,
      grenades: [grenadeAt(1, vec(0, 2, 0), vec(10, 0, 0))],
    });
    const [shaft] = segments.filter(({ ink }) => ink === 'velocity');

    expect(countOf(segments, 'velocity')).toBe(3);
    expect(shaft.to.x - shaft.from.x).toBeCloseTo(10 * PHYSICS_DEBUG.arrow, 9);
    expect(countOf(segments, 'ahead')).toBeGreaterThan(0);
  });

  it('draws neither for a grenade at rest', () => {
    const segments = debugSegments({
      ...params,
      debug: NO_PHYSICS_DEBUG,
      grenades: [
        { ...grenadeAt(1, vec(0, 0.12, 0), vec(2, 0, 0)), asleep: true },
        grenadeAt(2, vec(3, 0.12, 0), vec(0.1, 0, 0)),
      ],
    });

    expect(segments).toEqual([]);
  });

  it('draws the paths flown, fading once their grenade is gone, and each contact', () => {
    const debug = {
      paths: [
        { id: 1, points: [vec(0, 1, 0), vec(1, 1, 0), vec(2, 1, 0)], gone: PHYSICS_DEBUG.path / 2 },
      ],
      contacts: [{ at: vec(2, 0, 0), normal: vec(0, -1, 0), age: 0 }],
    };

    const segments = debugSegments({ ...params, debug, grenades: [] });
    const paths = segments.filter(({ ink }) => ink === 'path');
    const [normal] = segments.filter(({ ink }) => ink === 'normal');

    expect(paths.map(({ to }) => to.x)).toEqual([1, 2]);
    expect(paths[0].strength).toBeCloseTo(0.5, 9);
    expect(countOf(segments, 'contact')).toBe(3);
    // Out of the floor it touched, up.
    expect(normal.to.y).toBeGreaterThan(normal.from.y);
  });
});

describe('plantedSegments', () => {
  const charge: PlantedCharge = {
    id: 1,
    weapon: TEST_C4.id,
    by: 0,
    on: { kind: 'level' },
    position: vec(2, 1, 0),
    normal: vec(1, 0, 0),
    phase: 'armed',
    age: 3,
  };

  it('draws the rings its blast would have, from where it would burst, faint until it is armed', () => {
    const armed = plantedSegments({ charge, blast: TEST_PLANT });

    for (const ink of ['centre', 'reach', 'inner', 'falloff'] as const) {
      expect(countOf(armed, ink)).toBeGreaterThan(0);
    }
    const reach = armed.filter(({ ink }) => ink === 'reach');
    for (const { from } of reach) {
      expect(length(sub(from, vec(2 + PLANT.proud, 1, 0)))).toBeCloseTo(TEST_PLANT.blastRadius, 6);
    }
    const [waiting] = plantedSegments({
      charge: { ...charge, phase: 'placing' },
      blast: TEST_PLANT,
    });
    expect(waiting.strength).toBeLessThan(armed[0].strength);
    expect(plantedSegments({ charge, blast: null })).toEqual([]);
  });

  it('is part of what the view draws', () => {
    const drawn = debugSegments({
      debug: NO_PHYSICS_DEBUG,
      grenades: [],
      explosions: [],
      planted: [charge],
      blocks: [],
      gravityOf: () => GRAVITY,
      blastOf: () => TEST_PLANT,
    });

    expect(drawn).toEqual(plantedSegments({ charge, blast: TEST_PLANT }));
  });
});
