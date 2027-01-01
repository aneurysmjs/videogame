import { describe, expect, it } from 'vitest';
import { STEP } from '@/modules/game/lib/clock';
import { type Content, defaultTuning } from '@/modules/game/lib/content';
import {
  TEST_CONTENT,
  TEST_HANDLING,
  TEST_HANDLING_GUN,
  TEST_LEVEL_DEFINITION,
} from '@/modules/game/lib/fixtures';
import { stepGame } from '@/modules/game/lib/game';
import { chance } from '@/modules/game/lib/hash';
import { block } from '@/modules/game/lib/level';
import { EMPTY_SHOTS } from '@/modules/game/lib/shooting';
import type { GameInput } from '@/modules/game/lib/step/input';
import { inGunOrder } from '@/modules/game/lib/step/parts/weapon';
import { gameSetup } from '@/modules/game/lib/step/setup';
import { createGameState } from '@/modules/game/lib/step/state';
import { createBoxLaserPort } from '@/modules/game/lib/testLaserPort';

/** Her part of a step: what the record of the step (`recorded.test.ts`) does not show. */

describe('what a shot is rolled from', () => {
  // Her gun kicks sideways by its roll alone, never recovering, and its shots fly into a wall.
  const gun = {
    ...TEST_HANDLING_GUN,
    fire: { ...TEST_HANDLING_GUN.fire, rate: 900 },
    handling: { ...TEST_HANDLING, recovery: 0 },
  };
  const { spawn } = TEST_LEVEL_DEFINITION;
  /** The wall `away` metres ahead of her: how far decides in which steps her shots land. */
  const facing = (away: number) => {
    const wall = { x: spawn.x, z: spawn.z - away, width: 12, height: 6, depth: 1 };
    const content: Content = {
      ...TEST_CONTENT,
      weapons: [...TEST_CONTENT.weapons, gun],
      characters: [{ ...TEST_CONTENT.characters[0], arsenal: [gun.id] }],
      levels: [
        {
          ...TEST_LEVEL_DEFINITION,
          blocks: [block({ ...wall, color: '#888888' })],
          enemies: [],
        },
      ],
    };

    return gameSetup({
      content,
      level: TEST_LEVEL_DEFINITION.id,
      tuning: defaultTuning(content),
      seed: 5,
      loadout: { character: TEST_CONTENT.characters[0].id, weapons: [gun.id], drones: [] },
    });
  };
  const firing = (n: number): GameInput => ({
    intent: { forward: 0, strafe: 0, turn: 0, jump: false },
    cameraYaw: 0,
    trigger: { held: true, pressed: n === 0 },
    aim: {
      origin: { ...spawn, y: 1.5, z: spawn.z + 3 },
      direction: { x: 0, y: 0, z: -1 },
      near: 3,
    },
  });

  it('is how many there had been as the step began, also in a step where one lands', () => {
    let together = 0;
    for (const away of [3, 4, 5, 6, 7]) {
      const setup = facing(away);
      let state = createGameState(setup);
      for (let n = 0; n < 60; n++) {
        const was = state;
        ({ state } = stepGame(was, {
          input: firing(n),
          dt: STEP,
          setup,
          ports: { laser: createBoxLaserPort() },
        }));
        const kicked = state.weapons[gun.id]?.handling?.right ?? 0;
        const before = was.weapons[gun.id]?.handling?.right ?? 0;
        if (kicked === before) {
          continue;
        }
        const from = was.shots[gun.id];
        const roll = 2 * chance([setup.world.seed, from.nextId, 0]) - 1;
        expect(kicked).toBeCloseTo(before + gun.handling.horizontal * roll, 12);
        // It landed one and fired one: two ids gone.
        together += Number(state.shots[gun.id].nextId === from.nextId + 2);
      }
    }

    expect(together).toBeGreaterThan(0);
  });
});

describe('inGunOrder', () => {
  const hit = (gun: string, target: number) => ({ gun, target, damage: 1 });
  const shots = { first: EMPTY_SHOTS, second: EMPTY_SHOTS };
  const flown = { shots, hits: [hit('first', 1), hit('second', 2)] };

  it('puts what a gun hit as it fired straight after what its shots in flight hit', () => {
    const fired = [hit('first', 3), hit('first', 4)];

    expect(inGunOrder(flown, fired).map(({ target }) => target)).toEqual([1, 3, 4, 2]);
    expect(inGunOrder(flown, [])).toBe(flown.hits);
  });
});
