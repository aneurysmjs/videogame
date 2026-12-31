import { describe, expect, it } from 'vitest';
import type { Burst } from '@/modules/game/lib/explosions';
import {
  endFlight,
  type Fate,
  type InFlight,
  launchProjectile,
  type ProjectileInFlight,
  withoutProjectile,
} from '@/modules/game/lib/inFlight';
import type { Vec3 } from '@/modules/game/lib/level';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

const NONE: InFlight<ProjectileInFlight> = { flying: [], nextId: 1 };

/** A projectile of weapon `w` by 7, at x `x`, given its id. */
const at =
  (x: number) =>
  (id: number): ProjectileInFlight => ({
    id,
    weapon: 'w',
    by: 7,
    position: vec(x, 1, 0),
    velocity: vec(10, 0, 0),
  });

/** Three in flight: 1 at x 0, 2 at x 1, 3 at x 2. */
const THREE = [at(0), at(1), at(2)].reduce(launchProjectile, NONE);

const burstAt = (x: number): Burst => ({
  id: 1,
  at: vec(x, 1, 0),
  weapon: 'w',
  by: 7,
  struck: null,
});

/** Its fate: it bursts where it is. */
const bursting = ({ id, position }: ProjectileInFlight): Fate<ProjectileInFlight> => ({
  kind: 'bursts',
  id,
  burst: burstAt(position.x),
});

describe('launchProjectile', () => {
  it('makes each with the next id, in the order they were made', () => {
    expect(THREE.flying.map(({ id, position }) => [id, position.x])).toEqual([
      [1, 0],
      [2, 1],
      [3, 2],
    ]);
    expect(THREE.nextId).toBe(4);
  });

  it('makes none, and spends no id, when the shot goes nowhere', () => {
    expect(launchProjectile(THREE, () => null)).toBe(THREE);
  });
});

describe('withoutProjectile', () => {
  it('takes one out, and nothing else changes', () => {
    const cut = withoutProjectile(THREE, 2);

    expect(cut.flying.map(({ id }) => id)).toEqual([1, 3]);
    expect(cut.nextId).toBe(4);
  });
});

describe('endFlight', () => {
  it('keeps those that fly on, bursts or loses the rest once, in their order', () => {
    const [one, two, three] = THREE.flying;
    const moved = { ...three, position: vec(2.2, 1, 0) };
    const fates: Fate<ProjectileInFlight>[] = [
      { kind: 'bursts', id: one.id, burst: burstAt(0) },
      { kind: 'gone', id: two.id },
      { kind: 'flies', projectile: moved },
    ];
    const ended = endFlight(THREE, fates);

    expect(ended.state.flying).toEqual([moved]);
    expect(ended.state.nextId).toBe(4);
    expect(ended.bursts).toEqual([burstAt(0)]);
    expect(ended.ended).toEqual([1, 2]);
  });

  it('never bursts one twice: what ended is no longer in flight', () => {
    const first = endFlight(THREE, THREE.flying.map(bursting));
    const again = endFlight(first.state, first.state.flying.map(bursting));

    expect(first.bursts).toHaveLength(3);
    expect(again.bursts).toEqual([]);
    expect(again.ended).toEqual([]);
  });
});
