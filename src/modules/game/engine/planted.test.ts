import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createCrowd } from '@/modules/game/engine/crowd';
import { INTERFACE_LAYER } from '@/modules/game/engine/layers';
import {
  createPlantedView,
  createPlantSpotView,
  type PlantedSyncParams,
} from '@/modules/game/engine/planted';
import { drawnCopies } from '@/modules/game/engine/testCopies';
import { createEnemies } from '@/modules/game/lib/enemies';
import { TEST_C4, TEST_CONTENT, TEST_GUN, TEST_TUNING } from '@/modules/game/lib/fixtures';
import { at } from '@/modules/game/lib/level';
import type { PlantedCharge, PlantedCharges } from '@/modules/game/lib/planted';
import type { Targeting } from '@/modules/game/lib/salvo';
import { gameSetup } from '@/modules/game/lib/step/setup';

const camera = new THREE.PerspectiveCamera();

const charge = (more: Partial<PlantedCharge> = {}): PlantedCharge => ({
  id: 1,
  weapon: TEST_C4.id,
  by: 0,
  on: { kind: 'level' },
  position: { x: 1, y: 1.5, z: -2 },
  normal: { x: 0, y: 0, z: 1 },
  phase: 'armed',
  age: 3,
  ...more,
});
const having = (...flying: PlantedCharge[]): PlantedCharges => ({ flying, nextId: 9 });

/** The view, and what a frame draws of it: the slabs, then the lamps. */
function view() {
  const scene = new THREE.Scene();
  const crowd = createCrowd(scene);
  const planted = createPlantedView(crowd, { weapons: [TEST_GUN, TEST_C4], glows: false });
  const draw = (
    now: PlantedCharges,
    { before = now, enemies = [], alpha = 1, ahead = 0 }: Partial<PlantedSyncParams> = {},
  ) => {
    planted.sync({ planted: now, before, enemies, alpha, ahead });
    crowd.show(camera);
    const named = (name: string) =>
      drawnCopies(
        crowd.copies(name, () => {
          throw new Error(`${name} is made with the view`);
        }),
      );

    return { slabs: named('charges'), lamps: named('charge-lamps') };
  };

  return { scene, crowd, draw };
}

describe('createPlantedView', () => {
  it('draws a slab lying on its surface, as large as its weapon’s shot, and a lamp, in its colours', () => {
    const { draw } = view();
    const { slabs, lamps } = draw(having(charge(), charge({ id: 2, normal: at(1, 0) })));

    expect(slabs).toHaveLength(2);
    expect(lamps).toHaveLength(2);
    expect(slabs[0].position).toMatchObject({ x: 1, y: 1.5, z: -2 });
    expect(slabs[0].scale.x).toBeCloseTo(TEST_C4.shot.width);
    expect(slabs[0].scale.y).toBeCloseTo(TEST_C4.shot.length);
    expect(slabs[0].hex).toBe(TEST_C4.look.body);
    expect(lamps[0].hex).toBe(TEST_C4.look.accent);
    // Its face looks as its surface does.
    const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(slabs[1].quaternion);
    expect(facing.x).toBeCloseTo(1);
  });

  it('blinks while it is placed and while it arms, and holds steady once armed', () => {
    const { draw } = view();
    const colours = (phase: PlantedCharge['phase']) =>
      new Set(
        Array.from({ length: 60 }, (_, n) => {
          const { lamps } = draw(having(charge({ phase, age: n / 60 })), { ahead: 0.001 });

          return lamps[0].hex;
        }),
      );

    expect(colours('placing').size).toBe(2);
    expect(colours('attached').size).toBe(2);
    expect([...colours('armed')]).toEqual([TEST_C4.look.accent]);
  });

  it('draws one on an enemy between the last two steps, and none once it is gone', () => {
    const { draw } = view();
    const on = { kind: 'enemy', enemy: 1, offset: at(0, 0), normal: at(0, 1) } as const;
    const before = having(charge({ on, position: at(0, 0) }));
    const { slabs } = draw(having(charge({ on, position: at(1, 0) })), { before, alpha: 0.25 });

    expect(slabs[0].position.x).toBeCloseTo(0.25);
    expect(draw(having()).slabs).toEqual([]);
  });

  it('draws one on an enemy on its body, not on the wider box the rules hit', () => {
    const { draw } = view();
    const [enemy] = createEnemies(
      gameSetup({ content: TEST_CONTENT, level: 'test-level', tuning: TEST_TUNING, seed: 1 }).world,
    );
    const on = { kind: 'enemy', enemy: enemy.id, offset: at(0, 0.45), normal: at(0, 1) } as const;
    const { x, z } = enemy.position;
    const planted = having(charge({ on, position: { x, y: 1, z: z + 0.45 } }));
    const { slabs } = draw(planted, { enemies: [enemy] });

    expect(slabs[0].position.z - z).toBeCloseTo(0.2);
    expect(slabs[0].position.y).toBeCloseTo(1);
  });

  it('throws no light, and makes no shape for a game with nothing to plant', () => {
    const { scene, draw } = view();
    draw(having(charge()));
    let lights = 0;
    scene.traverse((object) => {
      lights += Number(object instanceof THREE.Light);
    });
    expect(lights).toBe(0);

    const bare = new THREE.Scene();
    const crowd = createCrowd(bare);
    createPlantedView(crowd, { weapons: [TEST_GUN], glows: false }).sync({
      planted: having(charge()),
      before: having(),
      enemies: [],
      alpha: 1,
      ahead: 0,
    });
    crowd.show(camera);
    let meshes = 0;
    bare.traverse((object) => {
      meshes += Number(object instanceof THREE.Mesh);
    });
    expect(meshes).toBe(0);
  });
});

describe('createPlantSpotView', () => {
  const aimed = (may: boolean, more: Partial<Targeting> = {}): Targeting => ({
    weapon: TEST_C4.id,
    center: at(2, -3),
    radius: 0,
    charge: 0,
    lob: null,
    spot: { normal: { x: 0, y: 1, z: 0 }, may },
    ...more,
  });
  const colourOf = ({ material }: THREE.Mesh) =>
    (material as THREE.MeshBasicMaterial).color.clone();

  it('lies on the surface, green where she may plant and red, of another shape, where not', () => {
    const scene = new THREE.Scene();
    const spot = createPlantSpotView(scene);
    spot.sync({ targeting: aimed(true), before: null, alpha: 1 });
    const [green, shape] = [colourOf(spot.mesh), spot.mesh.geometry];

    expect(spot.mesh.visible).toBe(true);
    expect(green.g).toBeGreaterThan(green.r);
    expect(spot.mesh.position.x).toBeCloseTo(2);
    expect(spot.mesh.position.y).toBeGreaterThan(0);
    expect(spot.mesh.position.y).toBeLessThan(0.05);
    expect(new THREE.Vector3(0, 0, 1).applyQuaternion(spot.mesh.quaternion).y).toBeCloseTo(1);

    spot.sync({ targeting: aimed(false), before: null, alpha: 1 });
    const red = colourOf(spot.mesh);
    expect(red.r).toBeGreaterThan(red.g);
    expect(spot.mesh.geometry).not.toBe(shape);
    spot.dispose();
    expect(scene.children).toEqual([]);
  });

  it('is interface, and shown only while she is about to plant', () => {
    const spot = createPlantSpotView(new THREE.Scene());
    expect(spot.mesh.layers.mask).toBe(1 << INTERFACE_LAYER);
    spot.sync({ targeting: null, before: null, alpha: 1 });
    expect(spot.mesh.visible).toBe(false);
    // A salvo's circle is not a spot.
    spot.sync({ targeting: { ...aimed(true), spot: undefined }, before: null, alpha: 1 });
    expect(spot.mesh.visible).toBe(false);
  });

  it('glides over one surface, and jumps to another', () => {
    const spot = createPlantSpotView(new THREE.Scene());
    const before = aimed(true, { center: at(0, -3) });
    spot.sync({ targeting: aimed(true), before, alpha: 0.5 });
    expect(spot.mesh.position.x).toBeCloseTo(1);

    const wall = aimed(true, {
      center: at(0, -3),
      spot: { normal: { x: 0, y: 0, z: 1 }, may: true },
    });
    spot.sync({ targeting: aimed(true), before: wall, alpha: 0.5 });
    expect(spot.mesh.position.x).toBeCloseTo(2);
  });
});
