import { describe, expect, it } from 'vitest';
import { STEP } from '@/modules/game/lib/clock';
import type { Enemy } from '@/modules/game/lib/enemies';
import { TEST_C4, TEST_LEVEL, TEST_PLANT } from '@/modules/game/lib/fixtures';
import { TEST_CONTENT, TEST_TUNING } from '@/modules/game/lib/fixtures';
import { at, block, type Block, type Level, type Vec3 } from '@/modules/game/lib/level';
import {
  leftPlanted,
  NO_PLANTED,
  PLANT,
  plantedBetween,
  plantedBy,
  type PlantedCharge,
  type PlantedCharges,
  plantPhase,
  plantSpot,
  type PlantSpotParams,
  type PlantTuning,
  type MovePlantedParams,
  movePlanted,
  burstPlanted,
  type BurstPointParams,
  stepPlanting,
} from '@/modules/game/lib/planted';
import type { Trigger } from '@/modules/game/lib/shooting';
import { gameSetup } from '@/modules/game/lib/step/setup';
import { createGameState } from '@/modules/game/lib/step/state';
import { add, length, sub, unit } from '@/modules/game/lib/vec3';

const PRESS: Trigger = { held: true, pressed: true, released: false };
const HOLD: Trigger = { held: true, pressed: false, released: false };
const LET_GO: Trigger = { held: false, pressed: false, released: true };
const TAKEN: Trigger = { held: false, pressed: false, released: false };
const NOTHING = { held: null, letGo: false };

const HERS = 0;
const ID = TEST_C4.id;

/** An enemy as a game makes one, put where the test wants it. */
const [MADE] = createGameState(
  gameSetup({
    content: TEST_CONTENT,
    level: TEST_CONTENT.levels[0].id,
    tuning: TEST_TUNING,
    seed: 1,
  }),
).enemies;
const enemyAt = (position: Vec3, more: Partial<Enemy> = {}): Enemy => ({
  ...MADE,
  position,
  facing: 0,
  ...more,
});

const standing = (x: number, z: number, more: Partial<Parameters<typeof block>[0]> = {}): Block =>
  block({ x, z, width: 4, depth: 1, height: 3, color: '#888888', ...more });
const levelOf = (...blocks: Block[]): Level => ({ ...TEST_LEVEL, halfExtent: 20, blocks });

/** Where the crosshair's ray meets things, going from the camera at `origin` through `through`. */
const spot = (through: Vec3, more: Partial<PlantSpotParams> = {}, origin: Vec3 = EYE) =>
  plantSpot({
    aim: { origin, direction: unit(sub(through, origin))!, near: 0 },
    feet: at(0, 0),
    reach: 3,
    level: levelOf(),
    enemies: [],
    ...more,
  });
const EYE: Vec3 = { x: 0, y: PLANT.eyes, z: 0 };

describe('stepPlanting', () => {
  const step = (before: number | null, trigger: Trigger, able = true) =>
    stepPlanting(before, { trigger, able, dt: STEP });

  it('holds from a press, and plants as it is let go of', () => {
    expect(step(null, PRESS)).toEqual({ held: 0, letGo: false });
    expect(step(1, HOLD)).toEqual({ held: 1 + STEP, letGo: false });
    expect(step(1, LET_GO)).toEqual({ held: null, letGo: true });
    // Pressed and let go of within a step.
    expect(step(null, { held: false, pressed: true, released: true }).letGo).toBe(true);
  });

  it('is called off by the button taken away, and by a weapon that may not fire', () => {
    expect(step(1, TAKEN)).toEqual(NOTHING);
    for (const trigger of [PRESS, HOLD, LET_GO]) {
      expect(step(1, trigger, false)).toEqual(NOTHING);
    }
  });

  it('begins none from a trigger held through a wait, nor from one let go of', () => {
    expect(step(null, HOLD)).toEqual(NOTHING);
    expect(step(null, LET_GO)).toEqual(NOTHING);
  });
});

describe('plantSpot', () => {
  it('is on the face of a wall that looks at her', () => {
    const met = spot({ x: 0.5, y: 1.2, z: -2 }, { level: levelOf(standing(0, -2.5)) })!;

    expect(met.at.z).toBeCloseTo(-2, 9);
    expect(met).toMatchObject({
      normal: { x: 0, y: 0, z: 1 },
      on: { kind: 'level' },
      within: true,
    });
  });

  it('is on the floor, facing up', () => {
    expect(spot(at(0, -1.5))).toMatchObject({
      normal: { x: 0, y: 1, z: 0 },
      on: { kind: 'level' },
      within: true,
    });
  });

  it('is on the underside of a block that floats, facing down', () => {
    // Shaped like the yard's ledge: 4 m by 3, half a metre thick, 1.6 m up, just under her eyes. The
    // camera looks up at it from low behind her.
    const ledge = standing(0, -2.5, { width: 4, depth: 3, height: 0.5, baseY: 1.6 });
    const met = spot({ x: 0, y: 1.6, z: -2 }, { level: levelOf(ledge) }, { x: 0, y: 0.5, z: 2 })!;

    expect(met.at.y).toBeCloseTo(1.6, 9);
    expect(met).toMatchObject({ normal: { x: 0, y: -1, z: 0 }, within: true });
  });

  it('is on an enemy, kept as a place on it as it faces', () => {
    const enemy = enemyAt(at(0, -2), { facing: Math.PI / 2 });
    const met = spot({ x: 0, y: 1.2, z: -2 }, { enemies: [enemy] })!;

    expect(met.within).toBe(true);
    expect(met.normal).toEqual({ x: 0, y: 0, z: 1 });
    // It faces +x: what looks at +z is its right side as it stands facing +z, -x.
    expect(met.on).toMatchObject({ kind: 'enemy', enemy: enemy.id });
    const { offset, normal } = met.on as Extract<typeof met.on, { kind: 'enemy' }>;
    expect(normal.x).toBeCloseTo(-1, 9);
    expect(offset.x).toBeCloseTo(-length(sub({ ...met.at, y: 0 }, enemy.position)), 9);
    // One that is down is not there.
    expect(
      spot({ x: 0, y: 1.2, z: -2 }, { enemies: [{ ...enemy, downFor: 0 }] }),
    ).not.toMatchObject({ on: { kind: 'enemy' } });
  });

  it('is out of reach past her reach, and to the metre within it', () => {
    const wall = levelOf(standing(0, -3.5));
    expect(spot({ x: 0, y: PLANT.eyes, z: -3 }, { level: wall, reach: 3.01 })!.within).toBe(true);
    expect(spot({ x: 0, y: PLANT.eyes, z: -3 }, { level: wall, reach: 2.99 })!.within).toBe(false);
  });

  it('is out of her sight behind a block the camera sees over', () => {
    // The camera, high behind her, looks over a wall between her and the floor past it.
    const wall = levelOf(standing(0, -1, { height: 2, depth: 0.2 }));
    const met = spot(at(0, -2), { level: wall }, { x: 0, y: 9, z: 1 })!;

    expect(met.normal).toEqual({ x: 0, y: 1, z: 0 });
    expect(met.within).toBe(false);
  });

  it('is nowhere on open sky, and outside the level is not hers to plant on', () => {
    expect(spot({ x: 0, y: 9, z: -1 })).toBeNull();
    const edge = spot(at(0, -1.5), { level: { ...levelOf(), halfExtent: 1 } });
    expect(edge === null || !edge.within).toBe(true);
  });

  it('is past what stands between the camera and her', () => {
    const behind = standing(0, 3);
    const wall = standing(0, -2.5);
    const met = plantSpot({
      aim: { origin: { x: 0, y: 1.6, z: 5 }, direction: { x: 0, y: 0, z: -1 }, near: 5 },
      feet: at(0, 0),
      reach: 3,
      level: levelOf(behind, wall),
      enemies: [],
    });

    expect(met!.at.z).toBeCloseTo(-2, 9);
  });
});

describe('plantPhase', () => {
  it('is placing, then attached, then armed for good', () => {
    const phases = [0, 0.19, 0.2, 0.49, 0.5, 100].map((age) =>
      plantPhase(age, { place: 0.2, arm: 0.3 }),
    );

    expect(phases).toEqual(['placing', 'placing', 'attached', 'attached', 'armed', 'armed']);
  });

  it('is armed at once with no time to wait', () => {
    expect(plantPhase(0, { place: 0, arm: 0 })).toBe('armed');
  });
});

const charge = (id: number, more: Partial<PlantedCharge> = {}): PlantedCharge => ({
  id,
  weapon: ID,
  by: HERS,
  on: { kind: 'level' },
  position: at(0, -2),
  normal: { x: 0, y: 1, z: 0 },
  phase: 'armed',
  age: 5,
  ...more,
});
const having = (...flying: PlantedCharge[]): PlantedCharges => ({ flying, nextId: 9 });
interface StepParams extends MovePlantedParams, BurstPointParams {
  /** Whose armed charges are set off, and who is down; `null`: nobody. */
  detonate: number | null;
  down: number | null;
}
/** A step of the charges, as the game takes it: they go on, then whose are set off burst. */
const step = (planted: PlantedCharges, more: Partial<StepParams> = {}) => {
  const params: StepParams = {
    plants: { [ID]: TEST_PLANT },
    enemies: [],
    blocks: [],
    detonate: null,
    down: null,
    dt: STEP,
    ...more,
  };
  const { detonate, down } = params;
  const moved = movePlanted(planted, params);
  const by = down ?? detonate;

  return by === null
    ? { state: moved, bursts: [] }
    : burstPlanted(moved, { ...params, by, armedOnly: down === null });
};
const withPlant = (more: Partial<PlantTuning>) => ({
  plants: { [ID]: { ...TEST_PLANT, ...more } },
});

describe('movePlanted and burstPlanted', () => {
  it('gives back the very same charges when there are none', () => {
    expect(step(NO_PLANTED).state).toBe(NO_PLANTED);
  });

  it('is armed after its times, to the step', () => {
    let planted = having(charge(1, { phase: 'placing', age: 0 }));
    const phases: string[] = [];
    for (let n = 0; n < 40; n++) {
      planted = step(planted).state;
      phases.push(planted.flying[0].phase);
    }

    // 0.2 s are 12 steps, and 0.3 more 18.
    expect(phases.indexOf('attached')).toBe(11);
    expect(phases.indexOf('armed')).toBe(29);
  });

  it('bursts every armed charge of whoever sets them off, just off its surface, and no other', () => {
    const planted = having(
      charge(1),
      charge(2, { phase: 'attached', age: 0.3 }),
      charge(3, { by: 4 }),
      charge(4, { position: { x: 1, y: 2, z: 0 }, normal: { x: 1, y: 0, z: 0 } }),
    );
    const { state, bursts } = step(planted, { detonate: HERS });

    expect(
      bursts.map(({ id, at: where, weapon, by, struck }) => [id, where, weapon, by, struck]),
    ).toEqual([
      [1, { x: 0, y: PLANT.proud, z: -2 }, ID, HERS, null],
      [4, { x: 1 + PLANT.proud, y: 2, z: 0 }, ID, HERS, null],
    ]);
    expect(state.flying.map(({ id }) => id)).toEqual([2, 3]);
    expect(step(state, { detonate: HERS }).bursts).toEqual([]);
  });

  it('bursts every one of whoever is down, armed or not, and no other', () => {
    const planted = having(
      charge(1),
      charge(2, { phase: 'placing', age: 0 }),
      charge(3, { by: 4 }),
    );
    const { state, bursts } = step(planted, { down: HERS });

    expect(bursts.map(({ id }) => id)).toEqual([1, 2]);
    expect(state.flying.map(({ id }) => id)).toEqual([3]);
  });

  it('is gone as it expires, with no burst, even as it is set off', () => {
    const planted = having(charge(1, { age: 6 - STEP }));
    const { state, bursts } = step(planted, { ...withPlant({ expires: 6 }), detonate: HERS });

    expect([state.flying, bursts]).toEqual([[], []]);
    expect(step(planted, withPlant({ expires: 6.1 })).state.flying).toHaveLength(1);
    expect(step(planted, withPlant({ expires: null })).state.flying).toHaveLength(1);
  });

  it('is gone with its weapon', () => {
    expect(step(having(charge(1)), { plants: {} }).state.flying).toEqual([]);
  });

  it('stays where it was put on an enemy that walks and turns', () => {
    const enemy = enemyAt(at(0, -2));
    const met = spot({ x: 0.1, y: 1.2, z: -2 }, { enemies: [enemy] })!;
    let planted = having(charge(1, { on: met.on, position: met.at, normal: met.normal }));
    // How it lies to the enemy: over its feet, and turned from the way it faces.
    const lies = ({ position, normal }: PlantedCharge, on: Enemy) => {
      const off = sub(position, on.position);

      return [
        Math.hypot(off.x, off.z),
        off.y,
        Math.sin(Math.atan2(off.x, off.z) - on.facing),
        Math.sin(Math.atan2(normal.x, normal.z) - on.facing),
      ];
    };
    const first = lies(planted.flying[0], enemy);

    for (let n = 1; n <= 200; n++) {
      const moved = { ...enemy, position: at(n * 0.02, -2 + n * 0.01), facing: n * 0.05 };
      planted = step(planted, { enemies: [moved] }).state;
      lies(planted.flying[0], moved).forEach((each, k) => expect(each).toBeCloseTo(first[k], 9));
    }
  });

  it('is gone with its enemy, with no burst: down, or no longer there', () => {
    const on = { kind: 'enemy', enemy: MADE.id, offset: at(0, 0.4), normal: at(0, 1) } as const;
    const planted = having(charge(1, { on }));

    for (const enemies of [[], [enemyAt(at(0, 0), { downFor: 0 })]]) {
      const { state, bursts } = step(planted, { enemies, detonate: HERS });
      expect([state.flying, bursts]).toEqual([[], []]);
    }
  });

  it('bursts at its enemy’s middle where the enemy has turned it into a wall', () => {
    const on = {
      kind: 'enemy',
      enemy: MADE.id,
      offset: { x: 0, y: 1, z: 0.4 },
      normal: at(0, 1),
    } as const;
    const wall = standing(0, 0.8, { depth: 1 });
    const [open] = step(having(charge(1, { on })), {
      enemies: [enemyAt(at(0, 0))],
      detonate: HERS,
    }).bursts;
    const [walled] = step(having(charge(1, { on })), {
      enemies: [enemyAt(at(0, 0))],
      blocks: [wall],
      detonate: HERS,
    }).bursts;

    expect(open.at.z).toBeCloseTo(0.4 + PLANT.proud, 9);
    expect(walled.at).toEqual({ x: 0, y: 1, z: 0 });
  });
});

describe('leftPlanted', () => {
  const on = { kind: 'enemy', enemy: MADE.id, offset: at(0, 0.4), normal: at(0, 1) } as const;
  const planted = having(charge(1), charge(2, { on }), charge(3, { by: 4 }));

  it('keeps the very same charges while nobody they need is down', () => {
    expect(leftPlanted(planted, [enemyAt(at(0, 0))])).toBe(planted);
  });

  it('loses those on an enemy down', () => {
    const ids = ({ flying }: PlantedCharges) => flying.map(({ id }) => id);
    const down = enemyAt(at(0, 0), { downFor: 0 });

    expect(ids(leftPlanted(planted, [down]))).toEqual([1, 3]);
  });
});

describe('plantedBy', () => {
  it('counts each one’s own', () => {
    const planted = having(charge(1), charge(2, { by: 4 }), charge(3));

    expect([plantedBy(planted, HERS), plantedBy(planted, 4), plantedBy(NO_PLANTED, 4)]).toEqual([
      2, 1, 0,
    ]);
  });
});

describe('plantedBetween', () => {
  it('draws one on an enemy between the two steps, and a new one, or one on the level, where it is', () => {
    const on = { kind: 'enemy', enemy: MADE.id, offset: at(0, 0.4), normal: at(0, 1) } as const;
    const before = [charge(1, { on, position: at(0, 0), normal: at(1, 0) }), charge(2)];
    const now = [
      charge(1, { on, position: at(1, 0), normal: at(0, 1) }),
      charge(2),
      charge(3, { on }),
    ];
    const [moved, still, fresh] = plantedBetween({ now, before, alpha: 0.5 });

    expect(moved.position).toEqual(at(0.5, 0));
    expect(length(moved.normal)).toBeCloseTo(1, 9);
    expect(moved.normal.x).toBeCloseTo(Math.SQRT1_2, 9);
    expect(still).toBe(now[1]);
    expect(fresh).toBe(now[2]);
    expect(add(still.position, still.normal)).toBeDefined();
  });
});
