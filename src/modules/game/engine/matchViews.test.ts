import * as THREE from 'three';
import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { createCrowd } from '@/modules/game/engine/crowd';
import { createFollowCamera } from '@/modules/game/engine/followCamera';
import { createMatchViews } from '@/modules/game/engine/matchViews';
import { createMouseLook } from '@/modules/game/engine/mouseLook';
import {
  createPhysicsWorld,
  loadPhysics,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import { createAssetStore } from '@/modules/game/infra/assetStore';
import { STEP } from '@/modules/game/lib/clock';
import { TEST_CONTENT, TEST_HER_FOUR, TEST_TUNING } from '@/modules/game/lib/fixtures';
import { stepMatch } from '@/modules/game/lib/match';
import { matchFrameOf } from '@/modules/game/lib/matchFrame';
import type { GameInput } from '@/modules/game/lib/step/input';
import { createMatchSetup } from '@/modules/game/lib/step/matchSetup';
import { createMatchState } from '@/modules/game/lib/step/matchState';
import { createBoxLaserPort } from '@/modules/game/lib/testLaserPort';

/** Her launcher, fired into the air as fast as it goes. */
const ROCKET: GameInput = {
  intent: { forward: 0, strafe: 0, turn: 0, jump: false },
  cameraYaw: Math.PI,
  trigger: { held: true, pressed: true },
  aim: { origin: { x: 0, y: 1.5, z: 3 }, direction: { x: 0, y: 0.8, z: -0.6 }, near: 3 },
  pick: 2,
};

let rapier: RapierModule;

beforeAll(async () => {
  rapier = await loadPhysics();
});

/** A match of two on the fixtures, seen from seat `you`, with no model, no file and no WebGL. */
function playing(you: number) {
  const setup = createMatchSetup({
    content: TEST_CONTENT,
    level: 'test-level',
    tuning: TEST_TUNING,
    seed: 3,
    loadouts: [TEST_HER_FOUR, TEST_HER_FOUR],
  });
  let match = createMatchState(setup);
  const { level } = setup.shared;
  const scene = new THREE.Scene();
  const settings = TEST_CONTENT.camera.settings;
  const mouse = createMouseLook(document.createElement('div'), { camera: settings });
  const follow = createFollowCamera({ lens: settings, mouse, blocks: level.blocks });
  const crowd = createCrowd(scene);
  const frameOf = () =>
    matchFrameOf({
      match,
      setup,
      you,
      respawned: false,
      alpha: 1,
      elapsed: STEP,
      real: STEP,
      owed: 0,
      step: 1,
    });
  const views = createMatchViews(scene, {
    frame: frameOf(),
    playerModel: () => null,
    weaponModels: {},
    store: createAssetStore({ fetchBytes: () => Promise.reject(new Error('No files here')) }),
    follow,
    lights: null,
    crowd,
  });
  const ports = {
    laser: createBoxLaserPort(),
    bodies: setup.seats.map(() => createPhysicsWorld(rapier, { level })),
  };
  onTestFinished(() => {
    ports.bodies.forEach((world) => world.dispose());
    mouse.dispose();
  });

  return {
    scene,
    follow,
    views,
    crowd,
    match: () => match,
    play(steps: number, inputs: readonly (readonly GameInput[])[]) {
      for (let n = 0; n < steps; n++) {
        ({ match } = stepMatch(match, { inputs, dt: STEP, setup, ports }));
        views.sync(frameOf(), follow.camera);
        crowd.show(follow.camera);
      }
    },
  };
}

describe('createMatchViews', () => {
  it('draws each player where she is, and puts the camera behind the one whose page it is', () => {
    for (const you of [0, 1]) {
      const { views, follow, match } = playing(you);
      const places = views.seats.map(({ player }) => player.root.position);

      match().seats.forEach(({ player }, seat) => {
        expect(places[seat].x).toBe(player.position.x);
        expect(places[seat].z).toBe(player.position.z);
      });
      const away = places.map((place) => follow.camera.position.distanceTo(place));
      expect(away[you]).toBeLessThan(away[1 - you]);
      views.dispose();
    }
  });

  it('draws both their rockets where both have the same id, each once', () => {
    const { views, scene, match, play } = playing(1);
    play(40, [[ROCKET], [ROCKET]]);

    const rockets = match().shared.rockets.flatMap(({ flying }) => flying);
    expect(rockets.map(({ id }) => id)).toEqual([1, 1]);
    for (const { position } of rockets) {
      const there = scene.children.filter(
        (child) => child.position.distanceTo(new THREE.Vector3().copy(position)) < 1e-6,
      );
      expect(there).toHaveLength(1);
    }
    views.dispose();
  });

  it('draws each one’s drones with the same shapes', () => {
    const { views, crowd, match, play } = playing(0);

    play(2, [[], []]);

    const flying = match().seats.reduce((sum, { drones }) => sum + drones.length, 0);
    const shells = crowd.all().get('drone-shells')?.count() ?? 0;
    // More than one player has: both squads, but for a drone in front of the camera, which fades.
    expect(flying).toBe(8);
    expect(shells).toBeGreaterThan(4);
    expect(shells).toBeLessThanOrEqual(flying);
    views.dispose();
  });

  it('leaves only the players’ models in the scene once released, which the stage takes away', () => {
    const { views, scene, crowd, play } = playing(0);
    play(40, [[ROCKET], [ROCKET]]);

    views.dispose();
    crowd.dispose();

    expect(new Set(scene.children)).toEqual(new Set(views.seats.map(({ player }) => player.root)));
  });
});
