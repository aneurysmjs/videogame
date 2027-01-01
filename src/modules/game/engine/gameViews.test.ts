import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCrowd, type Crowd } from '@/modules/game/engine/crowd';
import { createFollowCamera, type FollowCamera } from '@/modules/game/engine/followCamera';
import { createGameViews, type GameViews } from '@/modules/game/engine/gameViews';
import { createLaserPort } from '@/modules/game/engine/laserPort';
import { createLightPool } from '@/modules/game/engine/lightPool';
import { createMouseLook } from '@/modules/game/engine/mouseLook';
import { createViewMeter, type ViewMeter } from '@/modules/game/engine/viewMeter';
import { createAssetStore } from '@/modules/game/infra/assetStore';
import { STEP } from '@/modules/game/lib/clock';
import type { Content, Loadout } from '@/modules/game/lib/content';
import {
  TEST_CONTENT,
  TEST_HER_FOUR,
  TEST_TUNING,
  TEST_FRAG_GRENADE,
} from '@/modules/game/lib/fixtures';
import { stepGame } from '@/modules/game/lib/game';
import type { WeaponKey } from '@/modules/game/lib/inventory';
import { frameOfGame, type MatchFrame } from '@/modules/game/lib/matchFrame';
import { LIGHTS_AS_EVER } from '@/modules/game/lib/quality';
import { SHOOTING } from '@/modules/game/lib/shooting';
import type { GameInput } from '@/modules/game/lib/step/input';
import { gameSetup, type GameSetup } from '@/modules/game/lib/step/setup';
import { createGameState, type GameState } from '@/modules/game/lib/step/state';

interface Playing {
  setup: GameSetup;
  scene: THREE.Scene;
  follow: FollowCamera;
  views: GameViews;
  /** The game's copies, shown after each frame's views as the game shows them. */
  crowd: Crowd;
  /** The frame right after the step that left a game so, `respawned` if she came back in it. */
  frameOf(now: GameState, respawned?: boolean): MatchFrame;
  /** The game as the last step left it. */
  state(): GameState;
  /** Draw a frame of a game. */
  show(now: GameState): void;
  /** Play `steps` steps with `keys` held, drawing a frame after each. */
  play(steps: number, keys?: Partial<GameInput>): void;
}

const made: (() => void)[] = [];

/** A game on the fixtures, drawn by every view with no model, no file and no WebGL. */
function playing(
  loadout: Loadout = TEST_HER_FOUR,
  meter: ViewMeter | null = null,
  content: Content = TEST_CONTENT,
): Playing {
  const setup = gameSetup({
    content,
    level: 'test-level',
    tuning: TEST_TUNING,
    seed: 3,
    loadout,
  });
  let state = createGameState(setup);
  const scene = new THREE.Scene();
  const target = document.createElement('div');
  const mouse = createMouseLook(target, { camera: TEST_CONTENT.camera.settings });
  const follow = createFollowCamera({
    lens: TEST_CONTENT.camera.settings,
    mouse,
    blocks: setup.level.blocks,
  });
  const crowd = createCrowd(scene);
  const views = createGameViews(scene, {
    setup,
    state,
    playerModel: null,
    enemyModels: {},
    weaponModels: {},
    store: createAssetStore({ fetchBytes: () => Promise.reject(new Error('No files here')) }),
    follow,
    lights: createLightPool(scene, LIGHTS_AS_EVER),
    crowd,
    meter,
  });
  const laser = createLaserPort(views);
  made.push(() => {
    views.dispose();
    crowd.dispose();
    mouse.dispose();
  });

  /** The frame right after the step that left `now`. */
  const frameOf = (now: GameState, respawned = false) =>
    frameOfGame({
      state: now,
      setup,
      respawned,
      alpha: 1,
      elapsed: STEP,
      real: STEP,
      owed: 0,
      step: 1,
    });

  /** A frame of `now`, drawn. */
  function show(now: GameState) {
    views.sync(frameOf(now), follow.camera);
    // As the game does once every view has drawn.
    crowd.show(follow.camera);
  }

  return {
    setup,
    scene,
    follow,
    views,
    crowd,
    frameOf,
    state: () => state,
    show,
    play(steps, keys = {}) {
      for (let n = 0; n < steps; n++) {
        const stepped = stepGame(state, {
          input: {
            intent: { forward: 0, strafe: 0, turn: 0, jump: false },
            cameraYaw: mouse.orbit().yaw,
            trigger: { held: false, pressed: false },
            aim: follow.aimRay(),
            ...keys,
          },
          dt: STEP,
          setup,
          ports: { laser },
        });
        state = stepped.state;
        show(state);
      }
    },
  };
}

/** How many objects hang under `scene`, however deep. */
function countIn(scene: THREE.Scene): number {
  let count = 0;
  scene.traverse(() => {
    count += 1;
  });

  return count;
}

describe('createGameViews', () => {
  afterEach(() => {
    for (const release of made.splice(0)) {
      release();
    }
  });

  it('draws her where the game starts her, facing as it has her, the camera cut behind her', () => {
    const { views, follow, state, scene } = playing();
    const { position, facing } = state().player;

    expect(views.player.root.parent?.parent).toBe(scene);
    expect(views.player.root.position.x).toBe(position.x);
    expect(views.player.root.position.y).toBe(position.y);
    expect(views.player.root.position.z).toBe(position.z);
    expect(views.player.root.rotation.y).toBe(facing);
    // The camera is somewhere behind and above her, not where it was made.
    expect(follow.camera.position.distanceTo(views.player.root.position)).toBeGreaterThan(1);
    expect(follow.camera.position.y).toBeGreaterThan(position.y);
    expect(views.player.wielding()).toBe(1);
  });

  it('draws her between the last two steps as she walks, and the camera with her', () => {
    const { views, follow, state, play } = playing();
    const from = follow.camera.position.clone();

    play(60, { intent: { forward: 1, strafe: 0, turn: 0, jump: false } });
    const { position } = state().player;

    expect(position.x !== from.x || position.z !== from.z).toBe(true);
    expect(views.player.root.position.x).toBeCloseTo(position.x);
    expect(views.player.root.position.z).toBeCloseTo(position.z);
    expect(follow.camera.position.distanceTo(from)).toBeGreaterThan(0.5);
  });

  it('draws the weapon she takes up, once the switch has it in her hands', () => {
    const { views, state, play } = playing();

    play(30, { pick: 2 });
    expect(state().armed).toBe(2);
    expect(views.player.wielding()).toBe(2);

    for (const key of [3, 4, 1] satisfies WeaponKey[]) {
      play(30, { pick: key });
      expect(views.player.wielding()).toBe(key);
    }
  });

  it('draws a fight with each of her weapons, frame after frame, and the pieces the rules hold', () => {
    const { views, scene, state, play } = playing();
    const empty = countIn(scene);
    const firing = { trigger: { held: true, pressed: true } };

    // Her gun, her launcher, her grenade launcher, then her laser held on whatever is ahead.
    for (const key of [1, 2, 3, 4] satisfies WeaponKey[]) {
      play(10, { pick: key });
      play(50, firing);
    }

    expect(state().enemies.length).toBeGreaterThan(0);
    expect(countIn(scene)).toBeGreaterThan(empty);
    // Pieces are drawn when the rules hold some, and only then.
    expect(views.fragments.triangles() > 0).toBe(state().fragments.bodies.length > 0);
    expect(Number.isFinite(views.player.muzzle().x)).toBe(true);
  });

  it('draws her drones, her shots and their impacts as copies of the game’s shapes', () => {
    const { crowd, state, play } = playing();
    const count = (name: string) => crowd.all().get(name)?.count();

    // Made with the views, before a frame is drawn: there for the first, which makes their
    // programs.
    expect([...crowd.all().keys()].sort()).toEqual(
      ['bars', 'drone-bands', 'drone-eyes', 'drone-shells', 'impacts'].sort(),
    );

    // A drone's first frame is drawn by its own meshes; from the second it is three copies,
    // unless it flies between the camera and her, and fades.
    play(2);
    const drones = state().drones.length;
    const [shells, eyes, bands] = ['drone-shells', 'drone-eyes', 'drone-bands'].map(count);
    expect(shells).toBeGreaterThan(0);
    expect(shells).toBeLessThanOrEqual(drones);
    expect([eyes, bands]).toEqual([shells, shells]);

    // Her gun, held: what the rules have in flight is what the bars draw, no more.
    let most = 0;
    for (let frame = 0; frame < 40; frame++) {
      play(1, { trigger: { held: true, pressed: frame === 0 } });
      const flying = Object.values(state().shots).reduce(
        (sum, shots) => sum + shots.projectiles.length,
        0,
      );
      const bolts = Object.values(state().bolts).reduce(
        (sum, flight) => sum + flight.projectiles.length,
        0,
      );
      const theirs = Object.values(state().droneShots).reduce(
        (sum, flight) => sum + flight.projectiles.length,
        0,
      );
      expect(count('bars')).toBe(flying + bolts + theirs);
      most = Math.max(most, flying);
    }
    expect(most).toBeGreaterThan(0);
  });

  it('draws the shrapnel of a burst as streaks, a copy of the bar a piece, for a moment', () => {
    const content = { ...TEST_CONTENT, weapons: [...TEST_CONTENT.weapons, TEST_FRAG_GRENADE] };
    const { crowd, state, show } = playing(undefined, null, content);
    const bars = () => crowd.all().get('bars')?.count();
    const bursting = (age: number, weapon = TEST_FRAG_GRENADE.id): GameState => ({
      ...state(),
      explosions: {
        nextId: 2,
        going: [
          {
            id: 1,
            at: { x: 0, y: 1, z: 0 },
            radius: 5,
            weapon,
            age,
            among: [],
            shrapnel: [
              { x: 9, y: 1, z: 0 },
              { x: 0, y: 1, z: 9 },
              { x: 0, y: 9, z: 0 },
            ],
          },
        ],
      },
    });

    show(bursting(0.02));
    expect(bars()).toBe(3);
    show(bursting(SHOOTING.tracerLifetime));
    expect(bars()).toBe(0);
  });

  it('makes ready for the pieces of its enemies as they come in, before any cut', () => {
    const { scene, state, play } = playing();
    /** What the pieces' view draws to make their programs: of no size, so never culled. */
    const specks = () =>
      scene.children.filter(
        (child): child is THREE.Mesh =>
          child instanceof THREE.Mesh && !child.frustumCulled && Array.isArray(child.material),
      );

    play(1);

    expect(state().enemies.length).toBeGreaterThan(0);
    expect(state().fragments.bodies).toHaveLength(0);
    const first = specks();
    expect(first.length).toBeGreaterThan(0);
    // Each ends in the one material every cut face is drawn with.
    expect(new Set(first.map((speck) => [speck.material].flat().at(-1))).size).toBe(1);

    // Drawn once, they are gone by the next frame, and the same enemies ask for no more.
    for (const speck of first) {
      speck.onAfterRender(null!, scene, null!, speck.geometry, null!, null!);
    }
    play(2);
    expect(specks()).toHaveLength(0);
  });

  it('draws a game with other weapons and no drones: her own two', () => {
    const [her] = TEST_CONTENT.characters;
    const { views, play } = playing({ character: her.id, ...her.loadout, drones: [] });

    expect(() => play(30, { trigger: { held: true, pressed: true } })).not.toThrow();
    expect(views.player.wielding()).toBe(1);
  });

  it('times each kind of view by its name where a benchmark asks, and reads no clock where none does', () => {
    let clock = 0;
    // Each reading of the clock is a millisecond after the last: a view takes one, to the meter.
    const now = vi.fn<() => number>(() => clock++);
    const meter = createViewMeter(now);
    const timed = playing(TEST_HER_FOUR, meter);

    timed.play(1);
    const times = meter.take();

    expect(Object.keys(times)).toEqual([
      'player',
      'enemies',
      'drones',
      'shots',
      'tracers',
      'rockets',
      'grenades',
      'targeting',
      'planted',
      'plantSpot',
      'explosions',
      'backblasts',
      'pieces',
      'beam',
      'heat',
      'chargeLaser',
    ]);
    expect(times.player).toBeCloseTo(0.001, 9);
    // One kind, several views: each of her guns' shots, the enemies' and the drones' add up.
    expect(times.shots).toBeGreaterThan(0.0029);
    expect(times.shots * 1000).toBeCloseTo(Math.round(times.shots * 1000), 6);
    // Taken: the next frame's times are its own.
    expect(meter.take()).toEqual({});

    const read = now.mock.calls.length;
    playing().play(1);
    expect(now).toHaveBeenCalledTimes(read);
  });

  it('syncs its views in the order they are drawn: her first, what leaves her muzzle after', () => {
    const { views, state, follow, frameOf } = playing();
    const before = views.player.muzzle();

    // Moved a long way in one step, and cut to: her muzzle is where she is by the end of the sync.
    const player = { ...state().player, position: { x: 20, y: 0, z: 20 } };
    const moved = {
      ...state(),
      player,
      before: { ...state().before, player: player.position },
    };
    views.sync(frameOf(moved, true), follow.camera);

    expect(views.player.muzzle().x).toBeGreaterThan(before.x + 10);
  });
});
