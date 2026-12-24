import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cloneBody,
  createAnimator,
  createCharacterView,
  disposeObject,
  fitModel,
  loadModel,
  reverseClip,
  setCharacterOpacity,
  showOpacity,
} from '@/modules/game/engine/character';
import { type AssetStore, createAssetStore } from '@/modules/game/infra/assetStore';
import { GAIT } from '@/modules/game/lib/character';
import { TEST_TUNING, TEST_WIELDERS } from '@/modules/game/lib/fixtures';
import { createPlayerState, MOVEMENT } from '@/modules/game/lib/physics';
import { muzzleFor } from '@/modules/game/lib/shooting';
import { WEAPON } from '@/modules/game/lib/weapon';

const CHARACTER = TEST_TUNING.characters['test-player'];

interface SkinnedModelParams {
  height: number;
  lift: number;
}

/** A one-bone skinned box, `height` tall, standing `lift` above its origin and off to one side. */
function skinnedModel({ height, lift }: SkinnedModelParams): THREE.Group {
  const geometry = new THREE.BoxGeometry(height / 4, height, height / 8);
  geometry.translate(3, lift + height / 2, -2);
  const count = geometry.attributes.position.count;
  geometry.setAttribute(
    'skinIndex',
    new THREE.Uint16BufferAttribute(
      Array.from({ length: count * 4 }, () => 0),
      4,
    ),
  );
  geometry.setAttribute(
    'skinWeight',
    new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4),
  );

  const hips = new THREE.Bone();
  hips.name = 'Hips';
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
  mesh.add(hips);
  mesh.bind(new THREE.Skeleton([hips]));

  const scene = new THREE.Group();
  scene.add(mesh);
  return scene;
}

const clip = (name: string) => new THREE.AnimationClip(name, 1.1, []);

/**
 * The files stand in: each test says what is at which address, anything else is not found. A
 * file's bytes are its address, and the loader parses them back into what was served there.
 */
const served = vi.hoisted(() => ({
  files: new Map<string, { scene: object; animations: object[] }>(),
  asked: [] as string[],
}));

vi.mock('three/addons/loaders/GLTFLoader.js', () => ({
  GLTFLoader: vi.fn<() => object>(function () {
    return {
      parseAsync(bytes: ArrayBuffer) {
        const file = served.files.get(new TextDecoder().decode(bytes));
        return file ? Promise.resolve(file) : Promise.reject(new Error('Not a model'));
      },
    };
  }),
}));

/** A store whose fetch is the files above. */
function fakeStore(): AssetStore {
  return createAssetStore({
    fetchBytes: (url) => {
      served.asked.push(url);
      return served.files.has(url)
        ? Promise.resolve(new TextEncoder().encode(url).buffer)
        : Promise.reject(new Error(`Not found: ${url}`));
    },
  });
}

describe('loadModel', () => {
  const serve = (url: string, animations: THREE.AnimationClip[]) => {
    const scene = skinnedModel({ height: 2, lift: 0 });
    served.files.set(url, { scene, animations });

    return scene;
  };

  afterEach(() => {
    served.files.clear();
    served.asked.length = 0;
    vi.restoreAllMocks();
  });

  it('loads the model, and the animations in files of their own that the game plays', async () => {
    const scene = serve('/model.glb', [clip('Walking')]);
    serve('/run.glb', [clip('Armature|Running|baselayer')]);
    serve('/aim-run.glb', [clip('Armature|Run_and_Shoot|baselayer')]);
    serve('/dance.glb', [clip('Hip_Hop_Dance')]);
    const animations = { run: '/run.glb', 'aim-run': '/aim-run.glb', dance: '/dance.glb' };

    const loaded = await loadModel({ url: '/model.glb', animations }, { store: fakeStore() });

    expect(loaded.scene).toBe(scene);
    expect(loaded.animations.map(({ name }) => name)).toEqual(['Walking']);
    // Each clip is called what its file is: that is what says which part it plays.
    expect(Object.entries(loaded.files).map(([file, { name }]) => [file, name])).toEqual([
      ['run', 'run'],
      ['aim-run', 'aim-run'],
    ]);
    // A file the game plays nothing by is not even fetched.
    expect(served.asked).not.toContain('/dance.glb');

    const fitted = fitModel(loaded);
    expect(fitted.run).toBe(loaded.files.run);
    expect(fitted.aimed.run).toBe(loaded.files['aim-run']);
  });

  it("loads every file when asked for everything, as the editor's preview does", async () => {
    serve('/model.glb', []);
    serve('/dance.glb', [clip('Hip_Hop_Dance')]);

    const loaded = await loadModel(
      { url: '/model.glb', animations: { dance: '/dance.glb' } },
      { store: fakeStore(), everything: true },
    );

    expect(Object.keys(loaded.files)).toEqual(['dance']);
  });

  it('does without a file that is missing or has no animation in it, and says so', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    serve('/model.glb', [clip('Walking')]);
    serve('/empty.glb', []);
    serve('/death.glb', [clip('Dead')]);
    const animations = { run: '/gone.glb', idle: '/empty.glb', death: '/death.glb' };

    const loaded = await loadModel({ url: '/model.glb', animations }, { store: fakeStore() });

    expect(Object.keys(loaded.files)).toEqual(['death']);
    expect(said.mock.calls.map(([message]) => String(message)).join(' ')).toMatch(
      /"run".*did not load.*"idle".*no animation/s,
    );
  });

  it('throws away the mesh that came with an animation: only its clip is wanted', async () => {
    serve('/model.glb', []);
    const extra = serve('/run.glb', [clip('Running')]);
    const mesh = extra.children[0] as THREE.SkinnedMesh;
    const thrown = vi.spyOn(mesh.geometry, 'dispose');

    await loadModel({ url: '/model.glb', animations: { run: '/run.glb' } }, { store: fakeStore() });

    expect(thrown).toHaveBeenCalled();
  });

  it('fails when the model itself does not load', async () => {
    await expect(
      loadModel({ url: '/gone.glb', animations: {} }, { store: fakeStore() }),
    ).rejects.toThrow('Not found');
  });
});

describe('fitModel', () => {
  it('stands the model on its origin, centred over it, and measures it', () => {
    // Exported in centimetres, the way a rig often is.
    const scene = skinnedModel({ height: 170, lift: 20 });
    const fitted = fitModel({ scene, animations: [] });

    fitted.body.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(fitted.body);

    expect(fitted.height).toBeCloseTo(170);
    expect(box.min.y).toBeCloseTo(0);
    expect((box.min.x + box.max.x) / 2).toBeCloseTo(0);
    expect((box.min.z + box.max.z) / 2).toBeCloseTo(0);
  });

  it('makes every part cast a shadow and able to fade, and never culls the skinned mesh', () => {
    const fitted = fitModel({ scene: skinnedModel({ height: 2, lift: 0 }), animations: [] });
    const mesh = fitted.scene.children[0] as THREE.SkinnedMesh;

    expect(mesh.castShadow).toBe(true);
    expect((mesh.material as THREE.Material).transparent).toBe(true);
    expect(mesh.frustumCulled).toBe(false);
  });

  it("casts the skinned mesh's shadow with a depth material of its own, released with it", () => {
    const fitted = fitModel({ scene: skinnedModel({ height: 2, lift: 0 }), animations: [] });
    const mesh = fitted.scene.children[0] as THREE.SkinnedMesh;
    const depth = mesh.customDepthMaterial;
    const released = vi.fn<() => void>();
    depth?.addEventListener('dispose', released);

    expect(depth).toBeInstanceOf(THREE.MeshDepthMaterial);
    disposeObject(fitted.scene);
    expect(released).toHaveBeenCalledTimes(1);
  });

  it('picks the walk and the idle clips out by name', () => {
    const walking = clip('Armature|Walking|baselayer');
    const idle = clip('Idle');
    const fitted = fitModel({
      scene: skinnedModel({ height: 2, lift: 0 }),
      animations: [idle, clip('Wave'), walking],
    });

    expect(fitted.walk).toBe(walking);
    expect(fitted.idle).toBe(idle);
  });

  it('picks each part out of a Meshy "All Added" file, by its plainest name', () => {
    const names = [
      'Running',
      'Walking',
      'Dead',
      'Fall_Dead_from_Abdominal_Injury',
      'Groovy_Walk',
      'Hip_Hop_Dance_3',
      'Idle',
      'Regular_Jump',
      'Walk_Backward',
      'Walking_Woman',
    ];
    const fitted = fitModel({
      scene: skinnedModel({ height: 2, lift: 0 }),
      animations: names.map(clip),
    });

    expect({
      walk: fitted.walk?.name,
      run: fitted.run?.name,
      back: fitted.back?.name,
      idle: fitted.idle?.name,
      jump: fitted.jump?.clip.name,
      death: fitted.death?.name,
    }).toEqual({
      walk: 'Walking',
      run: 'Running',
      back: 'Walk_Backward',
      idle: 'Idle',
      jump: 'Regular_Jump',
      death: 'Dead',
    });
  });

  it('keeps the clips made with the weapon up for when it is, on the spot like the others', () => {
    // As Meshy's "Run_and_Shoot" comes: the hips go forward over the clip, bobbing.
    const shooting = new THREE.AnimationClip('Run_and_Shoot', 1, [
      new THREE.VectorKeyframeTrack(
        'Hips.position',
        [0, 0.5, 1],
        [0, 90, 0, 0, 80, 60, 0, 90, 120],
      ),
    ]);
    const names = [
      'Running',
      'Walking',
      'Idle_11',
      'Regular_Jump',
      'Walk_Backward_While_Shooting_inplace',
      'Walking_Woman',
    ];
    const fitted = fitModel({
      scene: skinnedModel({ height: 2, lift: 0 }),
      animations: [...names.map(clip), shooting],
    });

    expect({
      walk: fitted.walk?.name,
      run: fitted.run?.name,
      back: fitted.back?.name,
      idle: fitted.idle?.name,
      jump: fitted.jump?.clip.name,
      death: fitted.death?.name,
    }).toEqual({
      walk: 'Walking',
      run: 'Running',
      back: 'Walk_Backward_While_Shooting_inplace',
      idle: 'Idle_11',
      jump: 'Regular_Jump',
      death: undefined,
    });
    expect(fitted.aimed.run?.name).toBe('Run_and_Shoot');
    expect(fitted.aimed).toMatchObject({ idle: null, walk: null, back: null });
    // It runs on the spot, keeping its bob.
    expect(Array.from(fitted.aimed.run?.tracks[0].values ?? [])).toEqual([
      0, 90, 0, 0, 80, 0, 0, 90, 0,
    ]);
  });

  it("gives a part the clip in a file of its own over the model's, by the file's name", () => {
    const fitted = fitModel({
      scene: skinnedModel({ height: 2, lift: 0 }),
      animations: ['Running', 'Walking', 'Run_and_Shoot', 'Dead'].map(clip),
      files: {
        run: clip('run'),
        'aim-back': clip('aim-back'),
        death: clip('death'),
        dance: clip('dance'),
      },
    });

    expect({
      walk: fitted.walk?.name,
      run: fitted.run?.name,
      back: fitted.back?.name,
      death: fitted.death?.name,
    }).toEqual({ walk: 'Walking', run: 'run', back: 'aim-back', death: 'death' });
    // The model's own run made shooting still plays while the weapon is up; her only walk
    // backward, made for that, plays either way.
    expect(fitted.aimed.run?.name).toBe('Run_and_Shoot');
    expect(fitted.aimed.back).toBeNull();
  });

  it('plays the clips a definition names, over what the names would make of them', () => {
    const fitted = fitModel({
      scene: skinnedModel({ height: 2, lift: 0 }),
      animations: ['Running', 'Walking', 'Walking_Woman', 'Idle'].map(clip),
      clips: { walk: 'Walking_Woman', idle: 'Idle' },
      files: { idle: clip('idle') },
    });

    // `Running` is not named, so it has no run (the animator walks for it). A file still wins.
    expect({
      walk: fitted.walk?.name,
      run: fitted.run?.name,
      idle: fitted.idle?.name,
    }).toEqual({ walk: 'Walking_Woman', run: undefined, idle: 'idle' });
  });

  it('walks with the run when there is no walk', () => {
    const running = clip('Running');
    const fitted = fitModel({ scene: skinnedModel({ height: 2, lift: 0 }), animations: [running] });

    expect(fitted.walk).toBe(running);
  });

  it('takes the first clip that is not an idle as the walk when none is named like one', () => {
    const only = clip('Armature|clip0|baselayer');
    const fitted = fitModel({ scene: skinnedModel({ height: 2, lift: 0 }), animations: [only] });

    expect(fitted.walk).toBe(only);
    expect(fitted.idle).toBeNull();
  });

  it('finds the jump, when it leaves the ground and lands, and keeps its hips from rising', () => {
    const times = [0, 0.25, 0.5, 0.8, 1.1, 1.3, 1.9];
    const heights = [90, 64, 90, 140, 87, 64, 90];
    const hips = new THREE.VectorKeyframeTrack(
      'Hips.position',
      times,
      heights.flatMap((y) => [0, y, 0]),
    );
    const jump = new THREE.AnimationClip('jump', 1.9, [hips]);
    const walking = clip('Walking');

    const fitted = fitModel({
      scene: skinnedModel({ height: 2, lift: 0 }),
      animations: [jump, walking],
    });
    const lifted = fitted.jump?.clip.tracks[0].values ?? [];

    expect(fitted.walk).toBe(walking);
    // Clip times are stored as 32-bit floats.
    expect(fitted.jump?.phases).toEqual({
      takeoff: 0.5,
      landing: expect.closeTo(1.1),
      duration: expect.closeTo(1.9),
    });
    // Never above standing (the physics lifts her), but the crouches stay.
    expect(Array.from({ length: times.length }, (_, index) => lifted[index * 3 + 1])).toEqual([
      90, 64, 90, 90, 87, 64, 90,
    ]);
    // The clip it was given is left as it was: it is shared between games.
    expect(hips.values[3 * 3 + 1]).toBe(140);
  });

  it('plays the walk backward when there is no walk backward, as the enemy model has none', () => {
    const names = ['Running', 'Walking', 'Fall_Dead_from_Abdominal_Injury', 'Hit_Reaction', 'Idle'];
    const fitted = fitModel({
      scene: skinnedModel({ height: 2, lift: 0 }),
      animations: names.map(clip),
    });

    expect(fitted.walk?.name).toBe('Walking');
    expect(fitted.back?.name).toBe('Walking (backward)');
    expect(fitted.death?.name).toBe('Fall_Dead_from_Abdominal_Injury');
  });

  it('keeps a walk backward that travels on the spot, so it never jumps back at its loop', () => {
    // As Meshy's "Walk_Backward" comes: the hips go a metre back over the clip, swaying.
    const times = [0, 0.25, 0.5, 0.75, 1];
    const travelling = new THREE.VectorKeyframeTrack(
      'Hips.position',
      times,
      [0, 90, 4, 2, 88, -21, 0, 90, -46, -2, 88, -71, 0, 90, -96],
    );
    const turning = new THREE.QuaternionKeyframeTrack(
      'Hips.quaternion',
      [0, 1],
      [0, 0, 0, 1, 0, 0, 0, 1],
    );
    const backward = new THREE.AnimationClip('Walk_Backward', 1, [travelling, turning]);

    const fitted = fitModel({
      scene: skinnedModel({ height: 2, lift: 0 }),
      animations: [clip('Walking'), backward],
    });
    const [hips, turn] = fitted.back?.tracks ?? [];
    const place = (key: number) => Array.from(hips.values.slice(key * 3, key * 3 + 3));

    expect(fitted.back?.name).toBe('Walk_Backward');
    // It ends where it began, and in between only sways: side to side, down and up.
    expect(place(4)).toEqual(place(0));
    expect(times.map((_, key) => place(key))).toEqual([
      [0, 90, 4],
      [2, 88, 4],
      [0, 90, 4],
      [-2, 88, 4],
      [0, 90, 4],
    ]);
    // Everything else in it is as it was, and so is the clip it was given: it is shared.
    expect(turn).toBe(turning);
    expect(travelling.values[14]).toBe(-96);
  });

  it('keeps every clip that loops on the spot, and a walk played backward with it', () => {
    const across = (name: string) =>
      new THREE.AnimationClip(name, 1, [
        new THREE.VectorKeyframeTrack('Hips.position', [0, 0.5, 1], [0, 0, 0, 3, 0, 50, 0, 0, 100]),
      ]);

    const fitted = fitModel({
      scene: skinnedModel({ height: 2, lift: 0 }),
      animations: [across('Walking'), across('Running'), across('Idle'), across('Dead')],
    });
    const ends = (found: THREE.AnimationClip | null) => found?.tracks[0].values.at(-1);

    expect(ends(fitted.walk)).toBe(0);
    expect(ends(fitted.run)).toBe(0);
    expect(ends(fitted.idle)).toBe(0);
    expect(fitted.back?.name).toBe('Walking (backward)');
    expect(Array.from(fitted.back?.tracks[0].values ?? [])).toEqual([0, 0, 0, 3, 0, 0, 0, 0, 0]);
    // Falling dead is played once, and ends where she fell.
    expect(ends(fitted.death)).toBe(100);
  });

  it('measures how far it reaches out, as a share of its height', () => {
    // A box a quarter as wide as it is tall: it reaches an eighth of its height either side.
    const fitted = fitModel({ scene: skinnedModel({ height: 2, lift: 0 }), animations: [] });

    expect(fitted.reach).toBeCloseTo(1 / 8);
  });

  it('finds no arms in a model that has none: it will carry its weapon like the capsule', () => {
    expect(
      fitModel({ scene: skinnedModel({ height: 2, lift: 0 }), animations: [] }).arms,
    ).toBeNull();
  });

  it('copes with a model that has no clips at all', () => {
    const fitted = fitModel({ scene: skinnedModel({ height: 2, lift: 0 }), animations: [] });

    expect(fitted.walk).toBeNull();
    expect(fitted.idle).toBeNull();
  });
});

/** The player's weapon in the test content, as she carries it: how she holds it, what it looks like. */
const HERS = TEST_WIELDERS.player;

describe('createCharacterView', () => {
  it('draws the capsule and its weapon without a model, and syncs and disposes without one', () => {
    const view = createCharacterView(null, HERS, fakeStore());

    expect(view.root.children).toHaveLength(2);
    view.sync({
      player: createPlayerState({ x: 0, y: 0, z: 0 }),
      alive: true,
      frameTime: 1 / 60,
      tuning: CHARACTER,
    });
    view.dispose();
  });

  it('aims its weapon at what is shot at: the muzzle drawn is the one the shot leaves', () => {
    const view = createCharacterView(null, HERS, fakeStore());
    const player = createPlayerState({ x: 4, y: 0, z: -2 });
    const target = { x: 9, y: 0.4, z: 6 };
    // Where the game has her: not yet turned all the way to the shot.
    view.root.position.set(4, 0, -2);
    view.root.rotation.y = 0.1;
    const frame = { player, alive: true, frameTime: 0.1, tuning: CHARACTER };

    for (let i = 0; i < 40; i++) {
      view.sync({ ...frame, aim: target });
    }
    const drawn = view.muzzle();
    const rules = muzzleFor(player.position, target, HERS.hold);
    expect(drawn.x).toBeCloseTo(rules.x, 3);
    expect(drawn.y).toBeCloseTo(rules.y, 3);
    expect(drawn.z).toBeCloseTo(rules.z, 3);

    // It stays up for a moment after the last shot, then comes down.
    view.sync({ ...frame, frameTime: WEAPON.aimHold / 2 });
    expect(view.muzzle().y).toBeCloseTo(rules.y, 2);
    for (let i = 0; i < 40; i++) {
      view.sync(frame);
    }
    expect(view.muzzle().y).toBeLessThan(rules.y - 0.2);
    expect(() => view.fire()).not.toThrow();
    view.dispose();
  });

  it('takes up another weapon: the muzzle drawn is the new one the shot leaves', () => {
    const view = createCharacterView(null, HERS, fakeStore());
    const player = createPlayerState({ x: 0, y: 0, z: 0 });
    const target = { x: 2, y: 1, z: 12 };
    const frame = { player, alive: true, frameTime: 0.1, tuning: CHARACTER };
    const aimAt = () => {
      for (let i = 0; i < 40; i++) {
        view.sync({ ...frame, aim: target });
      }
    };
    const near = (rules: { x: number; y: number; z: number }) =>
      Math.hypot(view.muzzle().x - rules.x, view.muzzle().y - rules.y, view.muzzle().z - rules.z);
    const launcher = TEST_WIELDERS.launcher;

    aimAt();
    expect(near(muzzleFor(player.position, target, HERS.hold))).toBeLessThan(0.001);
    view.wield(launcher);
    aimAt();
    expect(near(muzzleFor(player.position, target, launcher.hold))).toBeLessThan(0.001);
    expect(near(muzzleFor(player.position, target, HERS.hold))).toBeGreaterThan(0.1);
    view.wield(HERS);
    aimAt();
    expect(near(muzzleFor(player.position, target, HERS.hold))).toBeLessThan(0.001);
    view.dispose();
  });

  it('fetches the model of every weapon she carries as she is made, each once, and no other', async () => {
    // None of them is served: each is drawn from its look, and says so.
    const said = vi.spyOn(console, 'warn').mockImplementation(() => {});
    served.asked = [];
    const view = createCharacterView(
      null,
      { ...HERS, weaponModel: '/gun.glb', carriedModels: ['/gun.glb', null, '/laser.glb'] },
      fakeStore(),
    );

    await vi.waitFor(() => expect(served.asked).toEqual(['/gun.glb', '/laser.glb']));
    view.wield({ ...TEST_WIELDERS.laser, weaponModel: '/laser.glb' });
    view.wield({ ...HERS, weaponModel: '/gun.glb' });
    await Promise.resolve();
    expect(served.asked).toEqual(['/gun.glb', '/laser.glb']);
    view.dispose();
    said.mockRestore();
  });

  it('lowers the weapon at once when she goes down', () => {
    const view = createCharacterView(null, HERS, fakeStore());
    const frame = {
      player: createPlayerState({ x: 0, y: 0, z: 0 }),
      frameTime: 0.1,
      tuning: CHARACTER,
    };
    const target = { x: 0, y: 1.3, z: 10 };
    for (let i = 0; i < 40; i++) {
      view.sync({ ...frame, alive: true, aim: target });
    }
    const aimed = view.muzzle().y;

    for (let i = 0; i < 40; i++) {
      view.sync({ ...frame, alive: false });
    }
    expect(view.muzzle().y).toBeLessThan(aimed - 0.2);
    view.dispose();
  });
});

describe('reverseClip', () => {
  it('plays every track from its end back to its start', () => {
    const forward = new THREE.AnimationClip('Walking', 1, [
      new THREE.VectorKeyframeTrack('Hips.position', [0, 0.25, 1], [0, 0, 0, 1, 2, 3, 4, 5, 6]),
    ]);
    const backward = reverseClip(forward);
    const [track] = backward.tracks;

    expect(backward.name).toBe('Walking (backward)');
    expect(backward.duration).toBe(1);
    expect(Array.from(track.times)).toEqual([0, 0.75, 1]);
    expect(Array.from(track.values)).toEqual([4, 5, 6, 1, 2, 3, 0, 0, 0]);
    // The clip it was given is left as it was.
    expect(Array.from(forward.tracks[0].times)).toEqual([0, 0.25, 1]);
  });
});

/** A clip that lifts the hips from 0 to 1 and back over a second, and the model it plays on. */
function liftingModel() {
  const lift = new THREE.AnimationClip('Walking', 1, [
    new THREE.VectorKeyframeTrack('Hips.position', [0, 0.5, 1], [0, 0, 0, 0, 1, 0, 0, 0, 0]),
  ]);
  return fitModel({ scene: skinnedModel({ height: 2, lift: 0 }), animations: [lift] });
}

function hipsOf(body: THREE.Object3D): THREE.Bone {
  const hips = body.getObjectByName('Hips');
  if (!(hips instanceof THREE.Bone)) {
    throw new Error('no hips');
  }
  return hips;
}

describe('cloneBody', () => {
  it('gives a copy its own bones and materials, and shares the geometry', () => {
    const model = liftingModel();
    const copy = cloneBody(model);
    const original = model.scene.children[0] as THREE.SkinnedMesh;
    const mesh = copy.getObjectByProperty('type', 'SkinnedMesh') as THREE.SkinnedMesh;

    expect(mesh.geometry).toBe(original.geometry);
    expect(mesh.material).not.toBe(original.material);
    expect(mesh.skeleton.bones[0]).toBe(hipsOf(copy));
    expect(hipsOf(copy)).not.toBe(hipsOf(model.body));
  });

  it("casts a copy's shadow with the model's depth material: one program for them all", () => {
    const model = liftingModel();
    const original = model.scene.children[0] as THREE.SkinnedMesh;
    const first = cloneBody(model).getObjectByProperty('type', 'SkinnedMesh') as THREE.SkinnedMesh;
    const second = cloneBody(model).getObjectByProperty('type', 'SkinnedMesh') as THREE.SkinnedMesh;

    expect(original.customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
    expect(first.customDepthMaterial).toBe(original.customDepthMaterial);
    expect(second.customDepthMaterial).toBe(original.customDepthMaterial);
  });
});

/** The renderer has drawn `mesh`: what it calls on every mesh once it has. */
function drawn(mesh: THREE.Mesh) {
  (mesh.onAfterRender as () => void)();
}

describe('showOpacity', () => {
  /** A fitted model's mesh and its material, double-sided as the models' are. */
  const doubleSided = () => {
    const fitted = fitModel({ scene: skinnedModel({ height: 2, lift: 0 }), animations: [] });
    const mesh = fitted.scene.children[0] as THREE.SkinnedMesh;
    const material = mesh.material as THREE.Material;
    material.side = THREE.DoubleSide;

    return { fitted, mesh, material };
  };

  it('draws a solid body in two passes until it has been drawn once, in one from then on', () => {
    const { mesh, material } = doubleSided();

    showOpacity(material, 1);
    expect(material.forceSinglePass).toBe(false);

    drawn(mesh);
    showOpacity(material, 1);

    expect(material.forceSinglePass).toBe(true);
    expect(material.opacity).toBe(1);
    expect(material.depthWrite).toBe(true);
    expect(material.transparent).toBe(true);
  });

  it('draws a faded body in two passes, and leaves what is behind it in the depth buffer', () => {
    const { mesh, material } = doubleSided();
    drawn(mesh);
    showOpacity(material, 1);

    showOpacity(material, 0.4);

    expect(material.forceSinglePass).toBe(false);
    expect(material.opacity).toBe(0.4);
    expect(material.depthWrite).toBe(false);

    showOpacity(material, 1);
    expect(material.forceSinglePass).toBe(true);
  });

  it('asks for the program of both sides once, as it changes, and not every frame', () => {
    const { mesh, material } = doubleSided();
    drawn(mesh);
    const before = material.version;

    showOpacity(material, 1);
    const solid = material.version;
    showOpacity(material, 1);
    showOpacity(material, 1);

    expect(solid).toBe(before + 1);
    expect(material.version).toBe(solid);

    showOpacity(material, 0.5);
    showOpacity(material, 0.4);
    expect(material.version).toBe(solid + 1);
  });

  it('notes the first draw once, then leaves the mesh as three.js has it', () => {
    const { mesh } = doubleSided();

    drawn(mesh);

    expect(mesh.onAfterRender).toBe(THREE.Object3D.prototype.onAfterRender);
  });

  it('notes the draw of each copy on its own: one not drawn yet is still drawn in two passes', () => {
    const { fitted, mesh } = doubleSided();
    const copy = cloneBody(fitted).getObjectByProperty('type', 'SkinnedMesh') as THREE.SkinnedMesh;
    const material = copy.material as THREE.Material;
    drawn(mesh);

    showOpacity(material, 1);
    expect(material.forceSinglePass).toBe(false);

    drawn(copy);
    showOpacity(material, 1);
    expect(material.forceSinglePass).toBe(true);
  });

  it('fades every part of a character, and hides one that would not be seen', () => {
    const { fitted, mesh, material } = doubleSided();
    drawn(mesh);

    setCharacterOpacity(fitted.body, 1);
    expect(material.forceSinglePass).toBe(true);
    expect(fitted.body.visible).toBe(true);

    setCharacterOpacity(fitted.body, 0.005);
    expect(material.forceSinglePass).toBe(false);
    expect(material.opacity).toBe(0.005);
    expect(fitted.body.visible).toBe(false);
  });
});

describe('createAnimator', () => {
  const walking = { velocity: { x: 0, y: 0, z: 1.4 }, facing: 0, grounded: true };

  it('plays the clips on the body it is given, each copy on its own', () => {
    const model = liftingModel();
    const first = cloneBody(model);
    const second = cloneBody(model);
    const animator = createAnimator(model, first);

    animator.sync({ motion: walking, alive: true, frameTime: 0.5, tuning: CHARACTER });

    expect(hipsOf(first).position.y).toBeGreaterThan(0.1);
    expect(hipsOf(second).position.y).toBe(0);
    expect(hipsOf(model.body).position.y).toBe(0);
    expect(animator.hasDeath()).toBe(false);
    animator.dispose();
  });

  it('runs as the clip made with the weapon up has it while it is up, and plainly otherwise', () => {
    /** A clip that holds the hips at `x` to one side. */
    const held = (name: string, x: number) =>
      new THREE.AnimationClip(name, 1, [
        new THREE.VectorKeyframeTrack('Hips.position', [0, 1], [x, 0, 0, x, 0, 0]),
      ]);
    const model = fitModel({
      scene: skinnedModel({ height: 2, lift: 0 }),
      animations: [
        clip('Idle'),
        clip('Walking'),
        held('Running', 0.3),
        held('Run_and_Shoot', -0.2),
      ],
    });
    const animator = createAnimator(model, model.scene);
    const running = { velocity: { x: 0, y: 0, z: 6 }, facing: 0, grounded: true };
    const hips = hipsOf(model.body);
    const run = (aiming: boolean) => {
      for (let frame = 0; frame < 60; frame++) {
        animator.sync({
          motion: running,
          alive: true,
          frameTime: 1 / 60,
          tuning: CHARACTER,
          aiming,
        });
      }
      return hips.position.x;
    };

    expect(run(false)).toBeCloseTo(0.3, 2);
    // The weapon comes up: she blends into the run made for it, and back out of it after.
    expect(run(true)).toBeCloseTo(-0.2, 2);
    expect(run(false)).toBeCloseTo(0.3, 2);
    animator.dispose();
  });

  it('is wholly in the clip showing once a blend is over: one blended out is mixed no more', () => {
    /** A clip that holds the hips at `x` to one side. */
    const held = (name: string, x: number) =>
      new THREE.AnimationClip(name, 1, [
        new THREE.VectorKeyframeTrack('Hips.position', [0, 1], [x, 0, 0, x, 0, 0]),
      ]);
    const model = fitModel({
      scene: skinnedModel({ height: 2, lift: 0 }),
      animations: [held('Idle', 0.25), clip('Walking'), held('Running', 0.5)],
    });
    const animator = createAnimator(model, model.scene);
    const hips = hipsOf(model.body);
    const play = (z: number, frames: number) => {
      for (let frame = 0; frame < frames; frame++) {
        animator.sync({
          motion: { velocity: { x: 0, y: 0, z }, facing: 0, grounded: true },
          alive: true,
          frameTime: 1 / 60,
          tuning: CHARACTER,
        });
      }
      return hips.position.x;
    };

    // Mid-blend it is between the two; three seconds on it is in the one showing, to the bit. A
    // weight eased alone only nears 0, and its clip is worked out in full for as long as it has any.
    expect(play(6, 180)).toBe(0.5);
    const blending = play(0, 6);
    expect(blending).toBeGreaterThan(0.25);
    expect(blending).toBeLessThan(0.5);
    expect(play(0, 180)).toBe(0.25);
    animator.dispose();
  });

  it('stands on its drones while they lift it, and catches up with the jump once they let go', () => {
    const times = [0, 0.25, 0.5, 0.8, 1.1, 1.3, 1.9];
    const heights = [90, 64, 90, 140, 87, 64, 90];
    // The hips' x is the clip's own time, so where in the jump it is shown can be read off them.
    const jump = new THREE.AnimationClip('jump', 1.9, [
      new THREE.VectorKeyframeTrack(
        'Hips.position',
        times,
        times.flatMap((time, key) => [time, heights[key], 0]),
      ),
    ]);
    const model = fitModel({
      scene: skinnedModel({ height: 2, lift: 0 }),
      animations: [jump, clip('Walking')],
    });
    const animator = createAnimator(model, model.scene);
    const hips = hipsOf(model.body);
    const { takeoff = 0, landing = 0 } = model.jump?.phases ?? {};
    /** The clip's time `air` of the way through the jump. */
    const at = (air: number) => takeoff + (landing - takeoff) * air;
    /** Where in the clip it is shown, after `frames` frames going up at `y` m/s. */
    const shown = (y: number, lifted: boolean, frames = 1) => {
      for (let frame = 0; frame < frames; frame++) {
        animator.sync({
          motion: { velocity: { x: 0, y, z: 0 }, facing: 0, grounded: false },
          alive: true,
          frameTime: 1 / 60,
          tuning: CHARACTER,
          lifted,
        });
      }
      return hips.position.x;
    };
    const half = MOVEMENT.airJumpSpeed / 2;

    // Halfway up a jump of its own: as far through the clip as the jump is.
    expect(shown(half, false, 120)).toBeCloseTo(at((1 - half / MOVEMENT.jumpSpeed) / 2), 2);
    // The same moment on its drones: near the takeoff, legs under it, and so to the top.
    expect(shown(half, true)).toBeCloseTo(at(GAIT.liftAir / 2), 2);
    expect(shown(0.001, true)).toBeCloseTo(at(GAIT.liftAir), 2);

    // Let go at the top: not in the jump's pose at once, but in it a moment later.
    const letGo = shown(0, false);
    expect(letGo).toBeGreaterThan(at(GAIT.liftAir) - 1e-6);
    expect(letGo).toBeLessThan(at(0.3));
    expect(shown(0, false, 60)).toBeCloseTo(at(0.5), 2);
    animator.dispose();
  });

  it('backs up without the body ever jumping from the end of the clip to its start', () => {
    // A walk backward that carries the hips a metre back over each loop, as Meshy's does.
    const backward = new THREE.AnimationClip('Walk_Backward', 1, [
      new THREE.VectorKeyframeTrack(
        'Hips.position',
        [0, 0.5, 1],
        [0, 0, 0, 0.02, 0, -0.5, 0, 0, -1],
      ),
    ]);
    const model = fitModel({
      scene: skinnedModel({ height: 2, lift: 0 }),
      animations: [clip('Walking'), backward],
    });
    const animator = createAnimator(model, model.scene);
    const backingUp = { velocity: { x: 0, y: 0, z: -3.6 }, facing: 0, grounded: true };
    const hips = hipsOf(model.body);
    const places: number[] = [];
    const sway: number[] = [];

    // Four seconds of it: a dozen loops at her pace.
    for (let frame = 0; frame < 240; frame++) {
      animator.sync({
        motion: backingUp,
        alive: true,
        frameTime: 1 / 60,
        tuning: CHARACTER,
      });
      places.push(hips.position.z);
      sway.push(hips.position.x);
    }
    const steps = places.slice(1).map((place, index) => Math.abs(place - places[index]));

    // The clip is playing (the hips sway to the side), and she stays where the game has her.
    expect(Math.max(...sway)).toBeGreaterThan(0.015);
    expect(Math.max(...places.map((place) => Math.abs(place)))).toBeLessThan(0.01);
    expect(Math.max(...steps)).toBeLessThan(0.01);
    animator.dispose();
  });
});
