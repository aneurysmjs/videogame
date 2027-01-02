import * as THREE from 'three';
import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { createCrowd } from '@/modules/game/engine/crowd';
import { createFollowCamera } from '@/modules/game/engine/followCamera';
import { createMatchViews, type MatchViews, SEAT } from '@/modules/game/engine/matchViews';
import { createMouseLook } from '@/modules/game/engine/mouseLook';
import {
  createPhysicsWorld,
  loadPhysics,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import { createAssetStore } from '@/modules/game/infra/assetStore';
import { STEP } from '@/modules/game/lib/clock';
import { levelOf } from '@/modules/game/lib/content';
import { TEST_CONTENT, TEST_HER_FOUR, TEST_TUNING } from '@/modules/game/lib/fixtures';
import { stepMatch } from '@/modules/game/lib/match';
import { type FrameTimes, matchFrameOf } from '@/modules/game/lib/matchFrame';
import { momentAt } from '@/modules/game/lib/online/interpolation';
import {
  type RemotePlayer,
  remoteFrameOf,
  startRemoteMatch,
} from '@/modules/game/lib/onlineClient/remoteFrame';
import { TEST_LOADOUT, testSeat, testState } from '@/modules/game/lib/onlineClient/testStates';
import { createPlayerState } from '@/modules/game/lib/physics';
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

const TIMES: FrameTimes = { alpha: 1, elapsed: STEP, real: STEP, owed: 0, step: 1 };

let rapier: RapierModule;

beforeAll(async () => {
  rapier = await loadPhysics();
});

/** Each seat's character, of the seats somebody has been in. */
const roots = ({ seats }: Pick<MatchViews, 'seats'>) =>
  seats.flatMap((views) => (views ? [views.player.root] : []));

/** Her laser taken up, its trigger held. */
const BEAM: GameInput = { ...ROCKET, trigger: { held: true, pressed: false }, pick: 4 };

/** The fixtures' match, its second player with one gun alone. */
const OTHERS = createMatchSetup({
  content: TEST_CONTENT,
  level: 'test-level',
  tuning: TEST_TUNING,
  seed: 3,
  loadouts: [TEST_HER_FOUR, { ...TEST_HER_FOUR, weapons: TEST_HER_FOUR.weapons.slice(1, 2) }],
});

/** What holds everything of the player's in `seat`. */
function holderOf({ seats }: MatchViews, seat: number): THREE.Object3D {
  const holder = seats[seat]?.player.root.parent;
  if (!holder) {
    throw new Error(`Nobody has been in seat ${seat}.`);
  }

  return holder;
}

/** How many meshes of `object` are shown. */
function shown(object: THREE.Object3D): number {
  let count = 0;
  object.traverseVisible((each) => {
    count += each instanceof THREE.Mesh ? 1 : 0;
  });

  return count;
}

/** A match of two on the fixtures, seen from seat `you`, with no model, no file and no WebGL. */
function playing(you: number) {
  const setup = createMatchSetup({
    content: TEST_CONTENT,
    level: 'test-level',
    tuning: TEST_TUNING,
    seed: 3,
    loadouts: [TEST_HER_FOUR, TEST_HER_FOUR],
  });
  let match = createMatchState(setup, [null, { x: 2, y: 0, z: 6 }]);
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
      ...TIMES,
    });
  const views = createMatchViews(scene, {
    content: TEST_CONTENT,
    level,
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
    frameOf,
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
      const places = roots(views).map((root) => root.position);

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

    // Each seat's holder is left, with her alone in it.
    expect(scene.children.flatMap(({ name, children }) => (name === SEAT ? children : []))).toEqual(
      roots(views),
    );
    expect(scene.children.every(({ name }) => name === SEAT)).toBe(true);
  });

  it('makes a player’s views as she comes in, hides her as she leaves, and never makes them twice', () => {
    const { scene, follow, crowd } = playing(0);
    const match = startRemoteMatch({
      content: TEST_CONTENT,
      code: 'TESTAA',
      level: 'test-level',
      loadouts: [TEST_LOADOUT, TEST_LOADOUT],
    });
    const frameOf = (players: readonly (RemotePlayer | null)[]) =>
      remoteFrameOf(match, {
        ...TIMES,
        moment: momentAt(
          {
            states: [
              testState(
                1,
                [0, 1].map((seat) => players[seat] && testSeat(players[seat].player)),
              ),
            ],
          },
          1,
        ),
        players,
        you: 0,
        cut: false,
      });
    const at = (x: number, facing = 0): RemotePlayer => ({
      player: { ...createPlayerState({ x, y: 0, z: 0 }), facing },
      jumped: false,
      arrived: true,
    });
    const views = createMatchViews(scene, {
      content: TEST_CONTENT,
      level: levelOf(TEST_CONTENT, 'test-level'),
      frame: frameOf([]),
      playerModel: () => null,
      weaponModels: {},
      store: createAssetStore({ fetchBytes: () => Promise.reject(new Error('No files here')) }),
      follow,
      lights: null,
      crowd,
    });

    // Nobody yet: the camera looks at the spawn.
    views.sync(frameOf([]), follow.camera);
    expect(roots(views)).toEqual([]);
    const { x, z } = levelOf(TEST_CONTENT, 'test-level').spawn;
    expect(Math.hypot(follow.camera.position.x - x, follow.camera.position.z - z)).toBeLessThan(
      TEST_CONTENT.camera.settings.distance + 2,
    );

    views.sync(frameOf([at(1)]), follow.camera);
    views.sync(frameOf([at(1), at(4, 2)]), follow.camera);
    const [, other] = roots(views);
    const seated = () => views.seats[1]?.seated();
    expect(other.position.x).toBe(4);
    expect(other.rotation.y).toBeCloseTo(2);
    expect(seated()).toBe(true);

    views.sync(frameOf([at(1)]), follow.camera);
    expect(seated()).toBe(false);

    // Back, facing another way: turned there at once.
    views.sync(frameOf([at(1), at(5, -1)]), follow.camera);
    expect(roots(views)[1]).toBe(other);
    expect(seated()).toBe(true);
    expect(other.rotation.y).toBeCloseTo(-1);
    views.dispose();
  });

  it('hides all of a player who leaves: her beam and her drones too, not her character alone', () => {
    const { scene, views, follow, crowd, match, play, frameOf } = playing(0);
    play(60, [[], [BEAM]]);
    expect(match().seats[1].beam).not.toBeNull();
    const hers = holderOf(views, 1);
    expect(shown(hers)).toBeGreaterThan(0);

    const { seats, ...frame } = frameOf();
    views.sync({ ...frame, seats: [seats[0], null] }, follow.camera);
    crowd.show(follow.camera);

    expect(shown(hers)).toBe(0);
    expect(shown(holderOf(views, 0))).toBeGreaterThan(0);
    expect(scene.children).toContain(hers);
    views.dispose();
  });

  it('makes the views again for another player in the seat with other weapons, and lets go of the last', () => {
    const { scene, views, follow, frameOf } = playing(0);
    views.sync(frameOf(), follow.camera);
    const [you, last] = roots(views);
    const before = scene.children.length;
    const other = matchFrameOf({
      ...TIMES,
      match: createMatchState(OTHERS),
      setup: OTHERS,
      you: 0,
      respawned: false,
    });
    const { seats, ...frame } = frameOf();
    const [, hers] = seats;
    if (!hers) {
      throw new Error('Nobody is in seat 1.');
    }

    // The same weapons in another setup: the same views.
    const same = { ...hers, setup: { ...hers.setup } };
    views.sync({ ...frame, seats: [seats[0], same] }, follow.camera);
    expect(roots(views)).toEqual([you, last]);

    views.sync({ ...frame, seats: [seats[0], other.seats[1]] }, follow.camera);
    const [still, next] = roots(views);
    expect(still).toBe(you);
    expect(next).not.toBe(last);
    expect(next.parent?.parent).toBe(scene);
    expect(last.parent?.parent ?? null).toBeNull();
    expect(scene.children).toHaveLength(before);
    views.dispose();
  });
});
