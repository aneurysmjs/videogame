import * as THREE from 'three';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { createGrenadeView, type GrenadeView } from '@/modules/game/engine/grenades';
import { createPhysicsWorld, loadPhysics } from '@/modules/game/engine/physicsWorld';
import type { BodiesStep } from '@/modules/game/lib/bodies';
import { STEP } from '@/modules/game/lib/clock';
import { defaultTuning } from '@/modules/game/lib/content';
import {
  TEST_CONTENT,
  TEST_GRENADE_LAUNCHER,
  TEST_GRENADES,
  TEST_HER_FOUR,
  TEST_LEVEL_DEFINITION,
  TEST_RIFLE,
} from '@/modules/game/lib/fixtures';
import { stepGame } from '@/modules/game/lib/game';
import type { Grenade, Grenades } from '@/modules/game/lib/grenades';
import { playerId } from '@/modules/game/lib/seats';
import type { GameInput } from '@/modules/game/lib/step/input';
import type { BySeat } from '@/modules/game/lib/step/matchState';
import { type GameSetup, gameSetup } from '@/modules/game/lib/step/setup';
import { createGameState } from '@/modules/game/lib/step/state';
import { createBoxLaserPort } from '@/modules/game/lib/testLaserPort';
import { facingAlong, sub, unit, UNTURNED, ZERO } from '@/modules/game/lib/vec3';

/** A grenade of the test launcher's, in the world, at `x` along the floor, 1 m up. */
const grenade = (id: number, x: number): Grenade => ({
  id,
  weapon: TEST_GRENADE_LAUNCHER.id,
  by: playerId(0),
  phase: 'active',
  position: { x, y: 1, z: 0 },
  velocity: { x: 10, y: 0, z: 0 },
  orientation: UNTURNED,
  spin: ZERO,
  fuse: TEST_GRENADES.fuse,
  asleep: false,
  steady: false,
});

/** One seat's grenades, as the view takes them: by seat. */
const flying = (...grenades: Grenade[]): BySeat<Grenades> => [{ flying: grenades, nextId: 9 }];

/** How fast grenade 1 flies, metres a second, and for how many frames of a hundredth. */
interface FlyParams {
  speed?: number;
  frames?: number;
}

/** The camera the trail is seen from. */
const CAMERA = new THREE.PerspectiveCamera();

/** The meshes the grenades are drawn with: three a launcher, a copy a grenade in each. */
const partsIn = (scene: THREE.Scene) =>
  scene.children.filter(
    (child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh,
  );

/** How big the light of the first grenade drawn is: 1 lit, less between blinks. */
function lightOf(scene: THREE.Scene): number {
  const light = partsIn(scene).find(({ name }) => name === 'grenade lights');
  const matrix = new THREE.Matrix4();
  light?.getMatrixAt(0, matrix);

  return new THREE.Vector3().setFromMatrixScale(matrix).x;
}

const view = () => {
  const scene = new THREE.Scene();

  return {
    scene,
    grenades: createGrenadeView(scene, { weapons: [TEST_RIFLE, TEST_GRENADE_LAUNCHER] }),
  };
};

describe('createGrenadeView', () => {
  it('draws a grenade between where the step began and where it ended', () => {
    const { scene, grenades } = view();
    const turned = { ...grenade(1, 2), orientation: facingAlong({ x: 1, y: 0, z: 0 }) };
    grenades.sync({
      grenades: flying(turned),
      before: flying(grenade(1, 1)),
      alpha: 0.25,
      elapsed: 0,
      camera: CAMERA,
    });
    const drawn = grenades.at(1)!;
    const [shells] = partsIn(scene);
    const placed = new THREE.Matrix4();
    shells.getMatrixAt(0, placed);

    expect(drawn.position.x).toBeCloseTo(1.25, 6);
    expect(drawn.position.y).toBeCloseTo(1, 6);
    // A quarter of the way round from unturned to facing +x: a quarter of 90° about y.
    expect(2 * Math.acos(drawn.orientation.w)).toBeCloseTo(Math.PI / 8, 6);
    // Its copy of the shell is drawn there.
    expect(new THREE.Vector3().setFromMatrixPosition(placed).x).toBeCloseTo(1.25, 6);
    grenades.dispose();
  });

  it('draws one just thrown where it is, and lets go of one gone', () => {
    const { scene, grenades } = view();
    grenades.sync({
      grenades: flying(grenade(1, 3), grenade(2, 5)),
      before: flying(),
      alpha: 0.5,
      elapsed: 0,
      camera: CAMERA,
    });

    expect(grenades.drawn()).toBe(2);
    expect([grenades.at(1)?.position.x, grenades.at(2)?.position.x]).toEqual([3, 5]);
    expect(partsIn(scene).map(({ count }) => count)).toEqual([2, 2, 2]);

    grenades.sync({
      grenades: flying(grenade(2, 6)),
      before: flying(grenade(2, 5)),
      alpha: 1,
      elapsed: 0,
      camera: CAMERA,
    });

    expect(grenades.drawn()).toBe(1);
    expect(grenades.at(1)).toBeNull();
    expect(partsIn(scene).map(({ count }) => count)).toEqual([1, 1, 1]);
    grenades.dispose();
  });

  it('blinks its light quicker as its fuse runs out', () => {
    const { scene, grenades } = view();

    /** How many times the light of a grenade with `fuse` to go blinks in a second. */
    function blinks(fuse: number): number {
      let count = 0;
      let lit = true;
      for (let n = 0; n < 600; n++) {
        grenades.sync({
          grenades: flying({ ...grenade(1, 0), fuse }),
          before: flying(),
          alpha: 1,
          elapsed: 1 / 600,
          camera: CAMERA,
        });
        const on = lightOf(scene) === 1;
        if (on && !lit) {
          count += 1;
        }
        lit = on;
      }

      return count;
    }

    expect(blinks(0.1)).toBeGreaterThan(blinks(TEST_GRENADES.fuse) + 3);
    grenades.dispose();
  });

  it('draws nothing for a weapon that fires no grenades, nor one there is not', () => {
    const { scene, grenades } = view();
    grenades.sync({
      grenades: flying(
        { ...grenade(1, 0), weapon: TEST_RIFLE.id },
        { ...grenade(2, 0), weapon: 'nope' },
      ),
      before: flying(),
      alpha: 1,
      elapsed: 0,
      camera: CAMERA,
    });

    expect(grenades.drawn()).toBe(0);
    expect(partsIn(scene)).toEqual([]);
    grenades.dispose();
  });

  it('draws any number of a launcher’s grenades as copies of the same three meshes', () => {
    const { scene, grenades } = view();
    const many = (count: number) =>
      flying(...Array.from({ length: count }, (_, n) => grenade(n + 1, n)));
    const show = (shown: BySeat<Grenades>) =>
      grenades.sync({ grenades: shown, before: flying(), alpha: 1, elapsed: 0, camera: CAMERA });

    show(many(1));
    const meshes = scene.children.length;
    const [firstShells] = partsIn(scene);
    const letGo = vi.fn<() => void>();
    firstShells.addEventListener('dispose', letGo);
    show(many(40));

    // Made again with room for all forty, the first let go of: still three meshes, one casting
    // its shadow, each drawing forty copies, each where its grenade is.
    expect(scene.children).toHaveLength(meshes);
    expect(letGo).toHaveBeenCalledOnce();
    expect(partsIn(scene).map(({ count }) => count)).toEqual([40, 40, 40]);
    expect(partsIn(scene).map(({ castShadow }) => castShadow)).toEqual([true, false, false]);
    expect(grenades.at(40)?.position.x).toBe(39);

    // None left: none drawn, and no draw call.
    show(flying());
    expect(partsIn(scene).map(({ count, visible }) => [count, visible])).toEqual([
      [0, false],
      [0, false],
      [0, false],
    ]);
    grenades.dispose();
  });

  /** Fly grenade 1 along x at `speed`, `frames` frames of a hundredth of a second. */
  function fly(grenades: GrenadeView, { speed = 10, frames = 40 }: FlyParams = {}) {
    const frame = 1 / 100;
    for (let n = 0; n < frames; n++) {
      const moving = (x: number) => ({ ...grenade(1, x), velocity: { x: speed, y: 0, z: 0 } });
      grenades.sync({
        grenades: flying(moving((n + 1) * speed * frame)),
        before: flying(moving(n * speed * frame)),
        alpha: 1,
        elapsed: frame,
        camera: CAMERA,
      });
    }
  }

  it('leaves a trail of puffs in flight, one every so far, drawn in one mesh', () => {
    const { scene, grenades } = view();
    const meshes = () =>
      scene.children.filter(
        (child) => child instanceof THREE.Mesh && !(child instanceof THREE.InstancedMesh),
      );

    // 4 m at 10 m/s: some ten puffs, a few faded already.
    fly(grenades);

    expect(grenades.puffs()).toBeGreaterThan(6);
    expect(grenades.puffs()).toBeLessThanOrEqual(10);
    expect(meshes()).toHaveLength(1);
    grenades.dispose();
  });

  it('leaves none rolling slowly, nor while the game is paused', () => {
    const { grenades } = view();
    fly(grenades, { speed: 2, frames: 100 });
    expect(grenades.puffs()).toBe(0);

    fly(grenades);
    const puffs = grenades.puffs();
    grenades.sync({
      grenades: flying({ ...grenade(1, 9), velocity: { x: 10, y: 0, z: 0 } }),
      before: flying({ ...grenade(1, 4), velocity: { x: 10, y: 0, z: 0 } }),
      alpha: 0,
      elapsed: 0,
      camera: CAMERA,
    });
    expect(grenades.puffs()).toBe(puffs);
    grenades.dispose();
  });

  it('takes its trail with it when it goes', () => {
    const { grenades } = view();
    fly(grenades);
    expect(grenades.puffs()).toBeGreaterThan(0);

    for (let n = 0; n < 20; n++) {
      grenades.sync({
        grenades: flying(),
        before: flying(),
        alpha: 1,
        elapsed: 0.01,
        camera: CAMERA,
      });
    }

    expect(grenades.puffs()).toBe(0);
    grenades.dispose();
  });

  it('draws every grenade where the physics engine’s world has it, step after step', async () => {
    // The step on a real world, her grenade launcher held on a spot 6 m in front of her, a
    // grenade every tenth of a second: the view is given each step's state, as `createGame`
    // gives it.
    const tuning = defaultTuning(TEST_CONTENT);
    const id = TEST_GRENADE_LAUNCHER.id;
    const setup: GameSetup = gameSetup({
      content: TEST_CONTENT,
      level: TEST_LEVEL_DEFINITION.id,
      tuning: {
        ...tuning,
        fires: { ...tuning.fires, [id]: { rate: 600 } },
        magazines: { [id]: { rounds: 30, reload: 0.2 } },
      },
      seed: 1,
      mode: 'frozen',
      untouchable: true,
      // Her grenade launcher is on her key 3, in a game of her four, with no drones.
      loadout: { ...TEST_HER_FOUR, drones: [] },
    });
    const world = createPhysicsWorld(await loadPhysics(), { level: setup.level });
    onTestFinished(() => world.dispose());
    let told: BodiesStep | null = null;
    world.watch((step) => {
      told = step;
    });
    const { scene, grenades } = view();
    let state = createGameState(setup);
    const feet = state.player.position;
    const eye = { x: feet.x, y: feet.y + 2, z: feet.z + 3 };
    const spot = { x: feet.x, y: 0, z: feet.z - 6 };
    const fire: GameInput = {
      intent: { forward: 0, strafe: 0, turn: 0, jump: false },
      cameraYaw: Math.PI,
      trigger: { held: true, pressed: true },
      aim: { origin: eye, direction: unit(sub(spot, eye))!, near: 3 },
      pick: 3,
    };
    let most = 0;

    for (let n = 0; n < Math.round(2 / STEP); n++) {
      told = null;
      state = stepGame(state, {
        input:
          n < Math.round(1 / STEP) ? fire : { ...fire, trigger: { held: false, pressed: false } },
        dt: STEP,
        setup,
        ports: { laser: createBoxLaserPort(), bodies: world },
      }).state;
      const { flying } = state.grenades;
      // The world as the step left it, the bodies burst in it taken out since.
      const inWorld = new Map(
        (told as BodiesStep | null)?.bodies.map((body) => [body.id, body.position]) ?? [],
      );

      grenades.sync({
        grenades: [state.grenades],
        before: [state.before.grenades],
        alpha: 1,
        elapsed: STEP,
        camera: CAMERA,
      });
      most = Math.max(most, flying.length);

      expect(grenades.drawn()).toBe(flying.length);
      expect(world.bodyCount()).toBe(flying.length);
      for (const grenade of flying) {
        const drawn = grenades.at(grenade.id)!.position;
        const there = inWorld.get(grenade.id)!;
        expect([drawn.x, drawn.y, drawn.z]).toEqual([
          expect.closeTo(there.x, 9),
          expect.closeTo(there.y, 9),
          expect.closeTo(there.z, 9),
        ]);
      }

      // At the start of the frame's way between steps, each is where the world had it a step ago.
      grenades.sync({
        grenades: [state.grenades],
        before: [state.before.grenades],
        alpha: 0,
        elapsed: 0,
        camera: CAMERA,
      });
      for (const grenade of state.before.grenades.flying.filter(({ id: each }) =>
        flying.some((now) => now.id === each),
      )) {
        expect(grenades.at(grenade.id)!.position.x).toBeCloseTo(grenade.position.x, 9);
      }
    }

    expect(most).toBeGreaterThanOrEqual(3);
    expect(state.grenades.flying).toEqual([]);
    expect(partsIn(scene).map(({ count }) => count)).toEqual([0, 0, 0]);
    grenades.dispose();
  });

  it('casts its shells’ shadows with one depth material of their own, released with the view', () => {
    const { scene, grenades } = view();
    const many = (count: number) =>
      flying(...Array.from({ length: count }, (_, n) => grenade(n + 1, n)));
    const show = (shown: BySeat<Grenades>) =>
      grenades.sync({ grenades: shown, before: flying(), alpha: 1, elapsed: 0, camera: CAMERA });

    show(many(1));
    const depth = partsIn(scene)[0].customDepthMaterial;
    const released = vi.fn<() => void>();
    depth?.addEventListener('dispose', released);
    // Made again with more room: the new shells cast theirs with the same one.
    show(many(40));

    expect(depth).toBeInstanceOf(THREE.MeshDepthMaterial);
    expect(partsIn(scene).map((part) => part.customDepthMaterial)).toEqual([
      depth,
      undefined,
      undefined,
    ]);
    expect(released).not.toHaveBeenCalled();

    grenades.dispose();
    expect(released).toHaveBeenCalledOnce();
  });

  it('tells two seats’ grenades of the same id apart, each with a trail of its own', () => {
    const { scene, grenades } = view();
    const [none] = flying();
    const at = (x: number) => flying(grenade(1, x))[0];
    const frame = (now: BySeat<Grenades>, before: BySeat<Grenades>, elapsed = 0.01) =>
      grenades.sync({ grenades: now, before, alpha: 0.5, elapsed, camera: CAMERA });

    frame([at(0), at(50)], [at(0), at(50)]);
    frame([at(2), at(54)], [at(0), at(50)]);

    expect(grenades.drawn()).toBe(2);
    expect(partsIn(scene).map(({ count }) => count)).toEqual([2, 2, 2]);
    // Each between where it was itself and where it is.
    expect([grenades.at(1)?.position.x, grenades.at(1, 1)?.position.x]).toEqual([1, 52]);
    const puffs = grenades.puffs();
    expect(puffs).toBeGreaterThan(0);

    // The first goes, and its trail with it: the other's stays.
    frame([none, at(54)], [none, at(50)]);
    frame([none, at(54)], [none, at(50)], 0.5);
    expect(grenades.at(1)).toBeNull();
    expect(grenades.at(1, 1)?.position.x).toBe(52);
    expect(grenades.puffs()).toBeGreaterThan(0);
    expect(grenades.puffs()).toBeLessThan(puffs);
    grenades.dispose();
  });

  it('draws a seat’s grenades while nobody in a seat before hers has fired one', () => {
    const { scene, grenades } = view();
    const [none] = flying();
    const show = (shown: BySeat<Grenades>) =>
      grenades.sync({ grenades: shown, before: shown, alpha: 1, elapsed: 0.01, camera: CAMERA });

    show([none, flying(grenade(1, 50))[0]]);
    expect(grenades.at(1, 1)?.position.x).toBe(50);
    expect(grenades.drawn()).toBe(1);

    show([none, none]);
    expect(grenades.drawn()).toBe(0);

    grenades.dispose();
    expect(scene.children).toEqual([]);
  });

  it('leaves nothing in the scene once disposed', () => {
    const { scene, grenades } = view();
    grenades.sync({
      grenades: flying(grenade(1, 0)),
      before: flying(),
      alpha: 1,
      elapsed: 0,
      camera: CAMERA,
    });

    grenades.dispose();

    expect(scene.children).toEqual([]);
    expect(grenades.drawn()).toBe(0);
  });
});
