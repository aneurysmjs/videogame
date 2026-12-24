import { describe, expect, it } from 'vitest';
import { type Content, defaultTuning } from '@/modules/game/lib/content';
import { droneKindsOf } from '@/modules/game/lib/droneKinds';
import {
  TEST_CONTENT,
  TEST_DRONE,
  TEST_DRONE_GUN,
  TEST_INTERCEPTOR,
  TEST_INTERCEPTOR_CONTENT,
} from '@/modules/game/lib/fixtures';
import type { Tuning } from '@/modules/game/lib/tuning';

const TUNING = defaultTuning(TEST_CONTENT);

describe('droneKindsOf', () => {
  it('takes each type of drone as its file says it flies, aims, stops, lifts and fires, tuned as the tuning says', () => {
    const tuned = { ...TUNING.drones[TEST_DRONE.id], range: 20 };
    const { movement, targeting, interceptors, abilities } = TEST_DRONE;

    expect(
      droneKindsOf({
        content: TEST_CONTENT,
        tuning: { ...TUNING, drones: { [TEST_DRONE.id]: tuned } },
      }),
    ).toEqual({
      [TEST_DRONE.id]: {
        id: TEST_DRONE.id,
        tuning: tuned,
        movement,
        targeting,
        interceptors,
        abilities,
        weapon: { tuning: TEST_DRONE_GUN.tuning, fire: TEST_DRONE_GUN.fire },
      },
    });
  });

  it('takes a type’s interceptors from its file, a slot each, and its ammo from the tuning', () => {
    const kinds = droneKindsOf({
      content: TEST_INTERCEPTOR_CONTENT,
      tuning: {
        ...TUNING,
        drones: { [TEST_INTERCEPTOR.id]: { ...TEST_INTERCEPTOR.tuning, bulletAmmo: 9 } },
      },
    });

    expect(kinds[TEST_INTERCEPTOR.id].interceptors).toEqual([
      { kind: 'bullets' },
      { kind: 'projectiles' },
    ]);
    expect(kinds[TEST_INTERCEPTOR.id].tuning.bulletAmmo).toBe(9);
    expect(kinds[TEST_INTERCEPTOR.id].weapon).toBeNull();
    expect(kinds[TEST_DRONE.id].interceptors).toEqual([]);
  });

  it('gives a type the tuning has nothing for its own settings, as the roster does', () => {
    const kinds = droneKindsOf({ content: TEST_CONTENT, tuning: { ...TUNING, drones: {} } });

    expect(kinds[TEST_DRONE.id].tuning).toBe(TEST_DRONE.tuning);
  });

  it('arms each type with the weapon its file names, as the tuning has that weapon now', () => {
    const tuning: Tuning = {
      ...TUNING,
      weapons: { ...TUNING.weapons, [TEST_DRONE_GUN.id]: { speed: 40, damage: 15 } },
      fires: { ...TUNING.fires, [TEST_DRONE_GUN.id]: { rate: 60 } },
    };

    expect(droneKindsOf({ content: TEST_CONTENT, tuning })[TEST_DRONE.id].weapon).toEqual({
      tuning: { speed: 40, damage: 15 },
      fire: { mode: 'automatic', rate: 60 },
    });
  });

  it('gives a type that carries no weapon none', () => {
    const unarmed: Content = { ...TEST_CONTENT, drones: [{ ...TEST_DRONE, weapons: [] }] };

    expect(droneKindsOf({ content: unarmed, tuning: TUNING })[TEST_DRONE.id].weapon).toBeNull();
  });
});
