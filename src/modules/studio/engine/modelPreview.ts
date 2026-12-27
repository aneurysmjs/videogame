import * as THREE from 'three';
import { DragControls } from 'three/addons/controls/DragControls.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  type Animator,
  createAnimator,
  disposeObject,
  type FittedModel,
  fitModel,
  type GaitTuning,
  type LoadedFiles,
  loadModel,
} from '@/modules/game/engine/character';
import { type Armament, closeHands, createArmament } from '@/modules/game/engine/hold';
import { classicSurroundings, createLights, createPicture } from '@/modules/game/engine/look';
import { createWeaponShapes } from '@/modules/game/engine/weapon';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import type { CharacterModel } from '@/modules/game/infra/characterModels';
import { DEFAULT_LOOK } from '@/modules/game/infra/look';
import type { ClipMap } from '@/modules/game/lib/character';
import { type Clock, START_CLOCK, STEP, tick } from '@/modules/game/lib/clock';
import type { Colliders, Vec3 } from '@/modules/game/lib/level';
import type { Look } from '@/modules/game/lib/look';
import {
  createPlayerState,
  type MoveInput,
  PLAYER_SIZE,
  type PlayerState,
  stepPlayer,
} from '@/modules/game/lib/physics';
import {
  type Hold,
  POINT_MARKS,
  type Stance,
  type WeaponDesign,
  type WeaponPoints,
} from '@/modules/game/lib/weapon';
import { loadLook } from '@/modules/studio/infra/look.storage';
import { PORTRAIT_HEIGHT, PORTRAIT_WIDTH, portraitView } from '@/modules/studio/lib/portrait';

/** Seconds one animation takes to blend into the next. */
const BLEND = 0.25;
/** How fast she turns by herself until someone turns her (OrbitControls' units: ~30 s a turn at 2). */
const AUTO_TURN = 1.5;

/** The room a model is shown in: its canvas, a camera turned by dragging, and a frame loop. */
interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  timer: THREE.Timer;
  /** Draw `frame` every frame while the canvas is on screen. */
  run(frame: () => void): void;
  /**
   * Draw the scene once as `view` sees it, on the canvas made `width` by `height` pixels for it,
   * and give that as an image: the canvas is put back to its size before anything shows it.
   */
  picture(params: PictureParams): Promise<Blob | null>;
  dispose(): void;
}

/** What `Stage.picture` draws, and how it is encoded (`HTMLCanvasElement.toBlob`). */
interface PictureParams {
  view: THREE.Camera;
  width: number;
  height: number;
  type: string;
  quality: number;
}

interface StageParams {
  /** Where the camera starts, and the point it turns about. */
  eye: Vec3;
  target: Vec3;
  /** The look it is drawn with: the game's. */
  look: Look;
}

/**
 * The look a preview is drawn with unless it is given one: the one the admin is trying in the
 * editor (this browser's draft), or without one the project's. So a model here is lit as the
 * admin's game lights it.
 */
function gameLook(): Look {
  return loadLook() ?? DEFAULT_LOOK;
}

/**
 * A canvas of its own in `container`, lit as the game is (its two lights, where they stand, and
 * `look`: the curve, the exposure, the surroundings, the lights' strengths, `engine/look.ts`),
 * with a camera to turn by dragging (no zoom or pan: the wheel would take over the page's
 * scrolling). It draws only while it is on screen, and `dispose()` releases all of it, the GL
 * context included.
 */
function createStage(container: HTMLElement, { eye, target, look }: StageParams): Stage {
  // Transparent, so the page's own background shows behind the model.
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.domElement.style.display = 'block';
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  const lights = createLights();
  scene.add(lights.sky, lights.sun);
  const picture = createPicture({
    renderer,
    scene,
    lights,
    surroundings: classicSurroundings(renderer),
  });
  picture.set(look);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(eye.x, eye.y, eye.z);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(target.x, target.y, target.z);
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.enableDamping = true;
  // From a little below the eyes to nearly overhead: never under the floor.
  controls.minPolarAngle = 0.2;
  controls.maxPolarAngle = Math.PI / 2 + 0.05;
  controls.update();

  function resize() {
    const { clientWidth: width, clientHeight: height } = container;

    if (width === 0 || height === 0) {
      return;
    }

    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  resize();

  const timer = new THREE.Timer();
  timer.connect(document);
  let frame = () => {};
  const draw = (timestamp: number) => {
    timer.update(timestamp);
    frame();
    controls.update();
    renderer.render(scene, camera);
  };

  // Scrolled out of view, or its panel closed: nothing to draw.
  const visibility = new IntersectionObserver(([entry]) => {
    renderer.setAnimationLoop(entry?.isIntersecting ? draw : null);
  });
  visibility.observe(container);

  return {
    renderer,
    scene,
    camera,
    controls,
    timer,

    run(next) {
      frame = next;
    },

    picture({ view, width, height, type, quality }) {
      const ratio = renderer.getPixelRatio();
      const size = renderer.getSize(new THREE.Vector2());
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      renderer.render(scene, view);
      // The canvas is copied as it is now, and encoded after.
      const picture = new Promise<Blob | null>((done) => {
        renderer.domElement.toBlob(done, type, quality);
      });
      renderer.setPixelRatio(ratio);
      renderer.setSize(size.x, size.y, false);

      return picture;
    },

    dispose() {
      renderer.setAnimationLoop(null);
      visibility.disconnect();
      resizeObserver.disconnect();
      controls.dispose();
      timer.dispose();
      picture.dispose();
      disposeObject(scene);
      renderer.dispose();
      // Release the GL context now: a browser allows only a few, and the game holds one too.
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}

/** A soft dark patch under the feet, so the model stands on something. */
function createGroundPatch(): THREE.Mesh {
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(0.7, 48),
    new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.25 }),
  );
  ground.rotation.x = -Math.PI / 2;

  return ground;
}

/** A look at the player's model, on its own canvas, outside the game. */
export interface ModelPreview {
  /** Blend into the clip of that name (one of those `onLoad` gave). */
  play(clip: string): void;
  /** Turn the model as the editor's "Turn the model" does in the game, in degrees. */
  setTurn(degrees: number): void;
  dispose(): void;
}

/** A model loaded for the preview: the names of all its clips, and the one playing. */
export interface ModelPreviewLoaded {
  clips: string[];
  playing: string | null;
}

export interface CreateModelPreviewParams {
  model: CharacterModel;
  /** Where its files come from: the page's store, so what the game has is not fetched again. */
  store: AssetStore;
  turn?: number;
  /** The look it is drawn with: the admin's game's (`gameLook`) unless given. */
  look?: Look;
  onLoad?: (loaded: ModelPreviewLoaded) => void;
  onError?: (error: unknown) => void;
}

/**
 * Show `model` in `container`, turning slowly, to be turned by dragging, and playing its idle (or
 * its first clip). `onLoad` gets the names of all its clips (its own, and those in files of
 * their own: any file, by its name) and the one playing, once it has loaded; `onError` is told
 * if it doesn't. Its files come from `store`, so what the game already has is not fetched again.
 * A WebGL context of its own, separate from the game's: browser only, throws without WebGL, and
 * `dispose()` releases all of it. It draws only while it is on screen.
 */
export function createModelPreview(
  container: HTMLElement,
  { model, store, turn = 0, look = gameLook(), onLoad, onError }: CreateModelPreviewParams,
): ModelPreview {
  const middle = PLAYER_SIZE.height / 2;
  // In front of her (+z is where she faces), a little above her middle.
  const stage = createStage(container, {
    eye: { x: 0, y: middle + 0.4, z: 4.6 },
    target: { x: 0, y: middle, z: 0 },
    look,
  });
  const { scene, controls, timer } = stage;
  scene.add(createGroundPatch());
  controls.autoRotate = true;
  controls.autoRotateSpeed = AUTO_TURN;
  // Once someone takes hold of her, she stays where they leave her.
  const stopTurning = () => {
    controls.autoRotate = false;
  };
  controls.addEventListener('start', stopTurning);

  let body: THREE.Group | null = null;
  /** What the clips animate: the mixer's root. */
  let animated: THREE.Object3D | null = null;
  let mixer: THREE.AnimationMixer | null = null;
  const actions = new Map<string, THREE.AnimationAction>();
  let playing: THREE.AnimationAction | null = null;
  let turnDegrees = turn;
  let disposed = false;

  const play = (name: string) => {
    const next = actions.get(name);
    if (!next || next === playing) {
      return;
    }

    next.reset().setEffectiveWeight(1).fadeIn(BLEND).play();
    playing?.fadeOut(BLEND);
    playing = next;
  };

  // With every animation file it has, played by the game or not.
  /** Lets go of its files in the store. */
  let release = () => {};
  loadModel(model, { store, everything: true }).then(
    (gltf) => {
      if (disposed) {
        disposeObject(gltf.scene);
        gltf.release();
        return;
      }

      release = gltf.release;
      const fitted = fitModel(gltf);
      body = fitted.body;
      body.scale.setScalar(PLAYER_SIZE.height / fitted.height);
      body.rotation.y = THREE.MathUtils.degToRad(turnDegrees);
      scene.add(body);

      // Every clip as it was made (the game's jump is changed to suit its physics; not here).
      animated = fitted.scene;
      mixer = new THREE.AnimationMixer(animated);
      // The model's own clips, then those in files of their own (each called by its file's name).
      const clips = [...gltf.animations, ...Object.values(gltf.files)];
      for (const clip of clips) {
        actions.set(clip.name, mixer.clipAction(clip));
      }
      const first = fitted.idle?.name ?? clips[0]?.name ?? null;
      if (first) {
        play(first);
      }

      onLoad?.({ clips: [...actions.keys()], playing: first });
    },
    (error: unknown) => {
      if (!disposed) {
        onError?.(error);
      }
    },
  );

  stage.run(() => {
    mixer?.update(Math.min(timer.getDelta(), 0.1));
  });

  return {
    play,

    setTurn(degrees) {
      turnDegrees = degrees;
      if (body) {
        body.rotation.y = THREE.MathUtils.degToRad(degrees);
      }
    },

    dispose() {
      disposed = true;
      release();
      controls.removeEventListener('start', stopTurning);
      mixer?.stopAllAction();
      if (animated) {
        mixer?.uncacheRoot(animated);
      }
      stage.dispose();
    },
  };
}

/**
 * How a character looks and moves, as the workbench fits it: its height and turn, and its
 * strides (the walk backward's too: an enemy's is its walk's, as the enemies' view has it).
 */
export interface FitLook extends GaitTuning {
  height: number;
  turn: number;
}

/** What is being fitted: a character's definition as the workbench has it now. */
export interface PreviewFit {
  hold: Hold;
  design: WeaponDesign;
  /** Its weapon's model's url; none: drawn from `design`. */
  weaponModel?: string | null;
  /** Which of the model's clips plays what (the definition's `clips`); none: guessed. */
  clips?: ClipMap;
  look: FitLook;
}

/** What the fitted character is shown doing. */
export type FitMotion = 'stand' | 'walk' | 'run' | 'back' | 'jump' | 'down';

/** The character as the game draws it, to fit: see `createFitPreview`. */
export interface FitPreview {
  /** Show the definition as it is now: a new hold or look at once, new clips once reloaded. */
  setFit(fit: PreviewFit): void;
  setMotion(motion: FitMotion): void;
  /** Carry the weapon so, or aim it at the target (`aimed`). */
  setStance(stance: Stance): void;
  /** Put the target back in front of the character. */
  resetTarget(): void;
  /**
   * His portrait for the loadout screen, his whole body, as a WebP `PORTRAIT_WIDTH` by
   * `PORTRAIT_HEIGHT` pixels on a clear background (`portraitView`): standing at the start of his
   * standing clip, `fit`'s weapon lowered, the floor, the target and the marks left out. The same character gives the same
   * picture each time, whatever the preview is showing. `null` before the model is in, or when the
   * browser could not make it (Safari makes a PNG when asked for a WebP: check what it is).
   */
  portrait(fit: PreviewFit): Promise<Blob | null>;
  dispose(): void;
}

export interface CreateFitPreviewParams {
  model: CharacterModel;
  store: AssetStore;
  fit: PreviewFit;
  motion?: FitMotion;
  stance?: Stance;
  /** The look it is drawn with: the admin's game's (`gameLook`) unless given. */
  look?: Look;
  /** Told once the model is in, and again after each reload (new clips). */
  onLoad?: () => void;
  onError?: (error: unknown) => void;
}

/**
 * How fast it goes for each way of moving, as a share of the speed it starts running at: the
 * walk and the walk backward under it, the run over it. How fast does not matter to the fit:
 * the clips keep pace with the floor at any speed, when the strides are right.
 */
const FIT_PACE: Record<'walk' | 'run' | 'back', number> = { walk: 0.6, run: 1.5, back: 0.6 };
/** Seconds it stands between two jumps, so the landing shows. */
const JUMP_REST = 0.6;
/** The floor it moves over: open, as far as it goes (it is drawn on the spot, the floor moving). */
const OPEN_FLOOR: Colliders = { halfExtent: 1e6, blocks: [] };
/** The floor's lines: half a metre apart, so a foot that skates is seen to. */
const FLOOR_CELL = 0.5;
/** Where the target starts: in front, at chest height, a little to the character's right. */
const TARGET_START = new THREE.Vector3(-0.15, 1.35, 1.8);
/** How finely a portrait is encoded, 0 to 1: about 15 to 25 KB for his whole body. */
const PORTRAIT_QUALITY = 0.85;
/** Standing still on the floor, facing +z: how a portrait is posed. */
const STANDING: PlayerState = { ...createPlayerState({ x: 0, y: 0, z: 0 }), facing: 0 };

/**
 * A character as the game draws it, weapon in hand, to fit its definition by eye: its model
 * fitted (`fitModel`, with the definition's clips), its hands closed (`closeHands`), its clips
 * played as it moves (`createAnimator`) and its weapon held as its hold says (`createArmament`),
 * every frame after the clips, as in the game. It moves with the game's own physics
 * (`stepPlayer`, at the game's fixed step) and is drawn on the spot, the floor going by under it
 * instead, so a stride that is wrong shows as a foot skating over the lines. A target to drag
 * shows the arms reaching for whatever the weapon is aimed at.
 *
 * Nothing here is a rule of the game: it only puts together what the game draws with.
 * Browser only, throws without WebGL; `dispose()` releases all of it.
 */
export function createFitPreview(
  container: HTMLElement,
  {
    model,
    store,
    fit: initialFit,
    motion: initialMotion = 'stand',
    stance: initialStance = 'aimed',
    look = gameLook(),
    onLoad,
    onError,
  }: CreateFitPreviewParams,
): FitPreview {
  // From her right, where her weapon is, a little in front: her and the target both in view.
  const stage = createStage(container, {
    eye: { x: -5.2, y: 1.8, z: 2.4 },
    target: { x: 0, y: 1, z: 0.9 },
    look,
  });
  const { scene, camera, controls, renderer, timer } = stage;
  const ground = createGroundPatch();
  scene.add(ground);
  const floor = new THREE.GridHelper(8, 8 / FLOOR_CELL, '#7d8791', '#a9b2ba');
  scene.add(floor);

  /** The character's feet, facing +z: where the game's root would be. */
  const root = new THREE.Group();
  scene.add(root);

  const target = new THREE.Mesh(
    new THREE.SphereGeometry(0.07, 24, 16),
    new THREE.MeshBasicMaterial({ color: '#ff3b6b' }),
  );
  target.position.copy(TARGET_START);
  scene.add(target);
  // From the muzzle to the target: where a shot would go.
  const aimLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineBasicMaterial({ color: '#ff3b6b', transparent: true, opacity: 0.6 }),
  );
  scene.add(aimLine);

  // The weapon's three points, marked in their colours: seen through the hands and the body.
  const markGeometry = new THREE.SphereGeometry(0.018, 16, 12);
  const markOf = (point: keyof WeaponPoints) => {
    const mark = new THREE.Mesh(
      markGeometry,
      new THREE.MeshBasicMaterial({
        color: POINT_MARKS[point],
        depthTest: false,
        transparent: true,
      }),
    );
    mark.renderOrder = 10;
    scene.add(mark);
    return mark;
  };
  const marks: Record<keyof WeaponPoints, THREE.Mesh> = {
    grip: markOf('grip'),
    support: markOf('support'),
    muzzle: markOf('muzzle'),
  };

  // The target is dragged; the camera turns on a drag anywhere else.
  const drag = new DragControls([target], camera, renderer.domElement);
  let overTarget = false;
  let dragging = false;
  const holdCamera = () => {
    controls.enabled = !overTarget && !dragging;
  };
  const onHover = (over: boolean) => () => {
    overTarget = over;
    holdCamera();
  };
  const onDrag = (held: boolean) => () => {
    dragging = held;
    holdCamera();
  };
  drag.addEventListener('hoveron', onHover(true));
  drag.addEventListener('hoveroff', onHover(false));
  drag.addEventListener('dragstart', onDrag(true));
  drag.addEventListener('dragend', onDrag(false));

  let fit = initialFit;
  let motion = initialMotion;
  let stance = initialStance;
  let player: PlayerState = { ...createPlayerState({ x: 0, y: 0, z: 0 }), facing: 0 };
  let clock: Clock = START_CLOCK;
  /** Seconds since it last landed, for the pause between jumps. */
  let grounded = 0;

  let fitted: FittedModel | null = null;
  let loaded: LoadedFiles | null = null;
  let animator: Animator | null = null;
  // Until the model is in, the weapon is drawn where it is held, with no hands on it.
  let armament: Armament = createArmament({ root, hold: fit.hold, design: fit.design });
  let disposed = false;
  /** Which load is the latest: one overtaken by a newer (new clips) is thrown away. */
  let loads = 0;

  function arm() {
    armament.dispose();
    armament = createArmament({
      root,
      hold: fit.hold,
      design: fit.design,
      shape: shapes.shapeOf(fit.weaponModel ?? null),
      body: fitted?.body,
      arms: fitted?.arms,
    });
  }
  // Its weapon's model, once in, is put in its hands (if it is still the one it carries).
  const shapes = createWeaponShapes({
    store,
    onLoad(url) {
      if (url === fit.weaponModel) {
        arm();
      }
    },
  });
  shapes.want(fit.weaponModel ?? null);

  function unload() {
    if (fitted) {
      root.remove(fitted.body);
      disposeObject(fitted.body);
    }
    animator?.dispose();
    loaded?.release();
    fitted = null;
    animator = null;
    loaded = null;
  }

  /** Load the model (again, for new clips): the game's own way, the hands closed. */
  function load() {
    const ticket = ++loads;

    loadModel(model, { store }).then(
      (gltf) => {
        if (disposed || ticket !== loads) {
          disposeObject(gltf.scene);
          gltf.release();
          return;
        }

        // Its bytes are held by the new load before the old one lets them go: nothing refetched.
        unload();
        loaded = gltf;
        fitted = fitModel({ ...gltf, clips: fit.clips });
        closeHands(fitted.body, fitted.arms);
        root.add(fitted.body);
        animator = createAnimator(fitted, fitted.body);
        arm();
        onLoad?.();
      },
      (error: unknown) => {
        if (!disposed && ticket === loads) {
          onError?.(error);
        }
      },
    );
  }

  load();

  /** What the motion asks of the physics this step. */
  function inputOf(): MoveInput {
    const ahead = motion === 'walk' || motion === 'run' ? 1 : motion === 'back' ? -1 : 0;
    const jump = motion === 'jump' && player.grounded && grounded >= JUMP_REST;

    return { x: 0, z: ahead, jump, facing: 0 };
  }

  const muzzle = new THREE.Vector3();
  const aimAt = new THREE.Vector3();

  stage.run(() => {
    const ticked = tick(clock, { frameTime: timer.getDelta(), scale: 1, paused: false });
    clock = ticked.clock;
    const pace = motion === 'walk' || motion === 'run' || motion === 'back' ? FIT_PACE[motion] : 0;

    for (let step = 0; step < ticked.steps; step++) {
      player = stepPlayer(player, {
        input: inputOf(),
        level: OPEN_FLOOR,
        dt: STEP,
        speed: pace * fit.look.runFrom,
      });
      grounded = player.grounded ? grounded + STEP : 0;
    }
    // On the spot: it only rises and falls; the floor goes by under it.
    const { x, y, z } = player.position;
    root.position.y = y;
    floor.position.set(-(x % FLOOR_CELL), 0, -(z % FLOOR_CELL));
    // Far enough, start again from where it is (the floor looks the same every half metre).
    if (Math.abs(x) > 1000 || Math.abs(z) > 1000) {
      player = { ...player, position: { x: x % FLOOR_CELL, y, z: z % FLOOR_CELL } };
    }

    const alive = motion !== 'down';
    if (fitted && animator) {
      fitted.body.scale.setScalar(fit.look.height / fitted.height);
      fitted.body.rotation.y = THREE.MathUtils.degToRad(fit.look.turn);
      animator.sync({
        motion: player,
        alive,
        frameTime: ticked.elapsed,
        tuning: fit.look,
        aiming: stance === 'aimed',
      });
    }

    const aiming = stance === 'aimed' && alive;
    armament.sync({
      stance,
      target: aiming ? { x: target.position.x, y: target.position.y, z: target.position.z } : null,
      alive,
      frameTime: ticked.elapsed,
    });

    for (const [point, at] of Object.entries(armament.points())) {
      marks[point as keyof WeaponPoints].position.set(at.x, at.y, at.z);
    }

    target.visible = aiming;
    aimLine.visible = aiming;
    if (aiming) {
      const from = armament.muzzle();
      aimLine.geometry.setFromPoints([
        muzzle.set(from.x, from.y, from.z),
        aimAt.copy(target.position),
      ]);
    }
  });

  return {
    setFit(next) {
      const reclip = JSON.stringify(next.clips ?? null) !== JSON.stringify(fit.clips ?? null);
      const rearm =
        JSON.stringify([next.hold, next.design, next.weaponModel]) !==
        JSON.stringify([fit.hold, fit.design, fit.weaponModel]);
      fit = next;
      shapes.want(fit.weaponModel ?? null);

      if (reclip) {
        load();
      } else if (rearm) {
        arm();
      }
    },

    setMotion(next) {
      motion = next;
      grounded = JUMP_REST;
    },

    setStance(next) {
      stance = next;
    },

    resetTarget() {
      target.position.copy(TARGET_START);
    },

    portrait(pictured) {
      if (!fitted) {
        return Promise.resolve(null);
      }

      // Only the character: what the fitting needs is left out, his weapon in his hands too.
      const left = [floor, ground, target, aimLine, ...Object.values(marks), ...armament.drawn];
      const shown = left.map((object) => object.visible);
      for (const object of left) {
        object.visible = false;
      }
      const { body } = fitted;
      const height = root.position.y;
      root.position.y = 0;
      body.scale.setScalar(pictured.look.height / fitted.height);
      body.rotation.y = THREE.MathUtils.degToRad(pictured.look.turn);

      // Posed afresh, so nothing the preview was doing shows: the start of the standing clip,
      // then the weapon lowered, each settled at once (nothing eases from a pose before).
      const pose = createAnimator(fitted, body);
      pose.sync({ motion: STANDING, alive: true, frameTime: 0, tuning: pictured.look });
      const lowered = createArmament({
        root,
        hold: pictured.hold,
        design: pictured.design,
        shape: shapes.shapeOf(pictured.weaponModel ?? null),
        body,
        arms: fitted.arms,
      });
      lowered.sync({ stance: 'lowered', target: null, alive: true, frameTime: 0 });

      const { eye, target: at, fov } = portraitView(pictured.look.height);
      const view = new THREE.PerspectiveCamera(fov, PORTRAIT_WIDTH / PORTRAIT_HEIGHT, 0.1, 50);
      view.position.set(eye.x, eye.y, eye.z);
      view.lookAt(at.x, at.y, at.z);
      const picture = stage.picture({
        view,
        width: PORTRAIT_WIDTH,
        height: PORTRAIT_HEIGHT,
        type: 'image/webp',
        quality: PORTRAIT_QUALITY,
      });

      // As it was: its bones go back to the preview's pose as the fresh one lets them go.
      lowered.dispose();
      pose.dispose();
      root.position.y = height;
      left.forEach((object, at) => {
        object.visible = shown[at];
      });
      renderer.render(scene, camera);

      return picture;
    },

    dispose() {
      disposed = true;
      drag.dispose();
      armament.dispose();
      shapes.dispose();
      unload();
      // Lines, which the stage's sweep of meshes leaves.
      for (const line of [floor, aimLine]) {
        line.geometry.dispose();
        for (const material of [line.material].flat()) {
          material.dispose();
        }
      }
      stage.dispose();
    },
  };
}
