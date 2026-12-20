import { describe, expect, it } from 'vitest';
import {
  BLAST_LOOK,
  type BlastLook,
  type BlastLookParams,
  blastLook,
  facingAt,
  groundBelow,
} from '@/modules/game/lib/explosionLook';
import { EXPLOSION } from '@/modules/game/lib/explosions';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import { dot, length, sub } from '@/modules/game/lib/vec3';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** A grenade's blast of 6 m, gone off on the floor. */
const BLAST: BlastLookParams = { id: 7, age: 0, at: vec(2, 0.12, -3), radius: 6, ground: 0 };

const at = (age: number, params: Partial<BlastLookParams> = {}): BlastLook =>
  blastLook({ ...BLAST, ...params, age });

/** Every moment from `from` to `to` seconds, a frame apart. */
const moments = (from: number, to: number) =>
  Array.from({ length: Math.round((to - from) * 60) }, (_, n) => from + n / 60);

/** How much is drawn of it: flash, flames, sparks, smoke and shockwave, and its light. */
const parts = (look: BlastLook) => ({
  flash: look.flash ? 1 : 0,
  flames: look.flames.length,
  sparks: look.sparks.length,
  smoke: look.smoke.length,
  shockwave: look.shockwave ? 1 : 0,
  light: look.light,
});

describe('blastLook', () => {
  it('is the same blast every time for the same id and age, and another for another id', () => {
    expect(at(0.3)).toEqual(at(0.3));
    expect(at(0.3, { id: 8 }).flames).not.toEqual(at(0.3).flames);
  });

  it('goes off in a white flash, its fire, sparks, shockwave and its brightest light', () => {
    const start = at(0);

    expect(start.flash?.heat).toBe(1);
    expect(start.flash?.opacity).toBe(1);
    expect(start.flames).toHaveLength(BLAST_LOOK.flames.count);
    expect(start.sparks).toHaveLength(BLAST_LOOK.sparks.count);
    // As solid as it is near the ground: it went off 12 cm over the floor.
    expect(start.shockwave?.opacity).toBeCloseTo(start.onGround, 9);
    expect(start.onGround).toBeCloseTo(1 - 0.12 / 6, 9);
    expect(start.light).toBe(1);
    // Its smoke comes from the fire, a moment after.
    expect(start.smoke).toEqual([]);
    expect(at(0.5).smoke.length).toBeGreaterThan(0);
  });

  it('has all but its smoke over by the spec’s second, and its smoke by when it is let go', () => {
    const fireDone = parts(at(BLAST_LOOK.fire));

    expect(fireDone).toEqual({
      ...fireDone,
      flash: 0,
      flames: 0,
      sparks: 0,
      shockwave: 0,
      light: 0,
    });
    expect(fireDone.smoke).toBeGreaterThan(0);
    expect(parts(at(EXPLOSION.shown))).toEqual({
      flash: 0,
      flames: 0,
      sparks: 0,
      smoke: 0,
      shockwave: 0,
      light: 0,
    });
  });

  it('cools its flames from white and fades them, and dims its light all the way', () => {
    for (const [early, late] of [
      [0.05, 0.3],
      [0.3, 0.45],
    ]) {
      const heat = (look: BlastLook) => Math.max(...look.flames.map((flame) => flame.heat));
      expect(heat(at(late))).toBeLessThan(heat(at(early)));
      expect(at(late).light).toBeLessThan(at(early).light);
    }
  });

  it('keeps its fire within its reach of where it burst, and rising', () => {
    const reach = BLAST.radius * BLAST_LOOK.fireball;

    for (const age of moments(0, BLAST_LOOK.fire)) {
      for (const flame of at(age).flames) {
        const out = sub(flame.at, BLAST.at);
        expect(Math.hypot(out.x, out.z)).toBeLessThanOrEqual(reach + 1e-9);
        expect(out.y).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('runs its shockwave out over the ground to the blast’s radius', () => {
    const rings = moments(0, BLAST_LOOK.shockwave.lasts).map((age) => at(age).shockwave!);
    const radii = rings.map(({ radius }) => radius);

    expect(radii[0]).toBeLessThan(BLAST.radius / 2);
    expect(radii.at(-1)).toBeGreaterThan(BLAST.radius * 0.97);
    expect(Math.max(...radii)).toBeLessThanOrEqual(BLAST.radius);
    expect(radii).toEqual([...radii].sort((a, b) => a - b));
    expect(rings.every(({ at: middle }) => middle.y === BLAST.ground + BLAST_LOOK.lift)).toBe(true);
  });

  it('lays nothing on the ground for a blast as high over it as its radius', () => {
    const high = at(0.05, { at: vec(0, 6.5, 0), ground: 0.5 });

    expect(high.shockwave).toBeNull();
    expect(high.onGround).toBe(0);
    expect(at(0.05).onGround).toBeGreaterThan(0.95);
  });

  it('flings its sparks out and down, never below the ground', () => {
    for (const age of moments(0, BLAST_LOOK.fire)) {
      for (const spark of at(age, { ground: 0.1 }).sparks) {
        expect(spark.at.y).toBeGreaterThanOrEqual(0.1);
      }
    }
    // Some rise, then fall: each streaks behind it the way it came.
    const early = at(0.05).sparks;
    expect(early.some(({ streak }) => streak.y < 0)).toBe(true);
    expect(early.every(({ streak }) => length(streak) > 0)).toBe(true);
  });

  it('spreads its smoke up and out, swelling and thinning as it lingers', () => {
    const puffs = (age: number) => at(age).smoke;
    const highest = (age: number) => Math.max(...puffs(age).map((puff) => puff.at.y));
    const biggest = (age: number) => Math.max(...puffs(age).map((puff) => puff.size));
    const solidest = (age: number) => Math.max(...puffs(age).map((puff) => puff.opacity));

    expect(highest(2)).toBeGreaterThan(highest(0.6));
    expect(biggest(1.5)).toBeGreaterThan(biggest(0.4));
    expect(solidest(2.2)).toBeLessThan(solidest(0.6));
    expect(solidest(0.6)).toBeLessThanOrEqual(BLAST_LOOK.smoke.opacity);
  });
});

describe('a blast against a wall', () => {
  /** A wall whose face looks along +z, at z = 0, from x −4 to 4 and 3 m high. */
  const WALL: Box = { min: vec(-4, 0, -0.6), max: vec(4, 3, 0) };
  const FACE = vec(0, 0, 1);

  it('opens up off the floor, out from a wall’s face, out of a corner, up in the air', () => {
    expect(facingAt(vec(9, 0.1, 9), [WALL])).toEqual(vec(0, 1, 0));
    expect(facingAt(vec(0, 1.8, 0.15), [WALL])).toEqual(FACE);
    const corner = facingAt(vec(0, 0.2, 0.2), [WALL]);
    expect(corner.y).toBeCloseTo(Math.SQRT1_2, 9);
    expect(corner.z).toBeCloseTo(Math.SQRT1_2, 9);
    expect(facingAt(vec(0, 1.8, 2), [WALL])).toEqual(vec(0, 1, 0));
  });

  it('throws its fire, sparks and smoke out from the wall, none of them into it', () => {
    const burst = vec(0, 1.8, 0.15);
    const off = (point: Vec3) => dot(sub(point, burst), FACE);
    for (const age of [0.05, 0.2, 0.5, 1.2]) {
      const look = at(age, { at: burst, radius: 3.5, ground: 0, facing: FACE });
      for (const puff of [...look.flames, ...look.smoke, ...look.sparks]) {
        expect(off(puff.at)).toBeGreaterThanOrEqual(0);
      }
      expect(look.flames.length + look.smoke.length).toBeGreaterThan(0);
    }
    // Opened up, it is the blast on the floor it always was.
    expect(at(0.3, { facing: vec(0, 1, 0) })).toEqual(at(0.3));
  });
});

describe('groundBelow', () => {
  const block: Box = { min: vec(-1, 0, -1), max: vec(1, 1, 1) };

  it('is the top of the block it is over, the floor beside it or under it', () => {
    expect(groundBelow(vec(0, 1.1, 0), [block])).toBe(1);
    expect(groundBelow(vec(3, 1.1, 0), [block])).toBe(0);
    // On its side, below its top: the floor under it.
    expect(groundBelow(vec(0, 0.5, 0), [block])).toBe(0);
    expect(groundBelow(vec(0, 0.2, 0), [])).toBe(0);
  });
});
