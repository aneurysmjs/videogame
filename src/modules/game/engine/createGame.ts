import * as THREE from 'three';
import {
  createCharacterView,
  setCharacterCondition,
  setCharacterOpacity,
} from '@/modules/game/engine/character';
import { createDroneView } from '@/modules/game/engine/drones';
import { createEnemyView } from '@/modules/game/engine/enemies';
import { createFragmentView, sliceSolid } from '@/modules/game/engine/fragments';
import { createKeyboardInput } from '@/modules/game/engine/input';
import {
  type BeamHit,
  type BeamSolid,
  contactOf,
  createLaserBeam,
  type ShownBeam,
} from '@/modules/game/engine/laserBeam';
import { createMouseLook } from '@/modules/game/engine/mouseLook';
import { createShotView, type ShotView } from '@/modules/game/engine/shots';
import { createSoundPlayer } from '@/modules/game/engine/sound';
import { createWorld } from '@/modules/game/engine/world';
import {
  type AssetProgress,
  type AssetStore,
  createAssetStore,
} from '@/modules/game/infra/assetStore';
import {
  type CharacterModel,
  characterModel,
  enemyModelsOf,
  type EnemyModels,
} from '@/modules/game/infra/characterModels';
import { CONTENT } from '@/modules/game/infra/content';
import {
  modelFileSize,
  type PropModels,
  propModelsOf,
  type WeaponModels,
  weaponModelsOf,
} from '@/modules/game/infra/propModels';
import { SOUND_FILES } from '@/modules/game/infra/soundFiles';
import {
  approachDistance,
  characterOpacity,
  clearDistance,
} from '@/modules/game/lib/cameraCollision';
import {
  clampScale,
  type Clock,
  START_CLOCK,
  STEP,
  stepOnce as askForStep,
  tick,
} from '@/modules/game/lib/clock';
import {
  carriedBy,
  type Content,
  defaultTuning,
  levelEnemies,
  levelOf,
  rosterOf,
  weaponOf,
} from '@/modules/game/lib/content';
import { applyControls } from '@/modules/game/lib/controls';
import {
  createDrones,
  DRONE,
  type Drone,
  type DroneOwner,
  droneShotLifetime,
  resizeDrones,
  stepDrones,
} from '@/modules/game/lib/drones';
import {
  boltLifetime,
  createEnemies,
  createEnemyWorld,
  type Enemy,
  type EnemyMode,
  enemyTargets,
  type EnemyType,
  hitEnemies,
  newlyDown,
  type Noise,
  retuneEnemies,
  sliceEnemies,
  spawningTypes,
  stepEnemies,
  type Target,
} from '@/modules/game/lib/enemies';
import { type EnemySoundTrack, stepEnemySounds } from '@/modules/game/lib/enemySounds';
import {
  addFragments,
  bodiesAfterCut,
  burnFragment,
  type CutSolid,
  fadeOf,
  type Fragments,
  FRAGMENTS,
  NO_FRAGMENTS,
  removeFragment,
  stepFragments,
} from '@/modules/game/lib/fragments';
import {
  type Beam,
  beamEnd,
  beamSwing,
  castBeam,
  type Cut,
  type CutTarget,
  LASER_OFF,
  type LaserWeapon,
  sweepBeams,
  switchLaser,
  traceStroke,
} from '@/modules/game/lib/laser';
import type { Vec3 } from '@/modules/game/lib/level';
import { orbitOffset } from '@/modules/game/lib/orbit';
import {
  createPlayerState,
  jumped,
  playerBox,
  type PlayerState,
  stepPlayer,
} from '@/modules/game/lib/physics';
import {
  aimPoint,
  EMPTY_FLIGHT,
  type Flight,
  INITIAL_SHOOTING,
  launch,
  muzzleFor,
  type Shot,
  type ShootingState,
  stepFlight,
  stepShooting,
} from '@/modules/game/lib/shooting';
import { hear, hearFrom, type HearParams, hum, type Listener } from '@/modules/game/lib/sound';
import {
  type FrameSample,
  frameTimes,
  type GameStats,
  recordFrame,
  STATS,
} from '@/modules/game/lib/stats';
import type { Tuning } from '@/modules/game/lib/tuning';
import { add, rotate, ZERO } from '@/modules/game/lib/vec3';
import {
  damage,
  FRESH_VITALS,
  isAlive,
  stepVitals,
  type Vitals,
  VITALS,
} from '@/modules/game/lib/vitals';
import type { WeaponTuning } from '@/modules/game/lib/weapon';

/** The camera orbits a point this high above the player's feet: roughly the shoulders. */
const CAMERA_LOOK_HEIGHT = 1.4;
/**
 * Fraction of the gap to the player the camera's focus closes per second (frame-rate independent).
 * Only *following* is smoothed; turning with the mouse is immediate, or aiming feels like mud.
 */
const CAMERA_FOLLOW = 0.995;
const TURN_FOLLOW = 0.9999;

/** Seconds the character takes to collapse when going down. */
const PLAYER_COLLAPSE = 0.6;
/** The player's id as a target for enemy bolts. */
const PLAYER_TARGET = 0;

export interface Game {
  /** Change how the character, drones and enemies behave. Takes effect from the next step. */
  setTuning(tuning: Tuning): void;
  /**
   * Freeze the game (a menu is open) or carry on. While paused nothing moves and no time passes:
   * timers, cooldowns and bolts in flight all wait.
   */
  setPaused(paused: boolean): void;
  /**
   * How fast the game runs: 1 is full speed, 0.25 a quarter (`TIME_SCALE`, `lib/clock.ts`). The
   * steps come less often and the animations slow with them; the camera answers as quickly as
   * ever.
   */
  setTimeScale(scale: number): void;
  /** While paused, run exactly one step at the next frame (running, it does nothing). */
  stepOnce(): void;
  /** How much the enemies do (`EnemyMode`): fight, only patrol, or stand frozen. */
  setEnemyMode(mode: EnemyMode): void;
  /** The player untouchable: enemies' bolts still land on them, and take nothing off. */
  setUntouchable(untouchable: boolean): void;
  /** Bring every enemy back now, at the start of its patrol, as the game started them. */
  respawnEnemies(): void;
  dispose(): void;
}

/** How the game reports to the page (the HUD). Called from the game loop: keep them cheap. */
export interface GameEvents {
  /** An enemy went down; `total` is how many have gone down since the game started. */
  onEnemiesDown?(total: number): void;
  /** The player's health changed (whole points, 0 = down; `VITALS.maxHealth` is full). */
  onPlayerHealth?(health: number): void;
  /**
   * What frames cost, every `STATS.every` seconds (the admin's readout). Without it, nothing is
   * measured.
   */
  onStats?(stats: GameStats): void;
  /**
   * How far along the models' files are: bytes fetched against their sizes, as that changes.
   * Done when `loaded` reaches `total`.
   */
  onLoading?(progress: AssetProgress): void;
}

/** Bytes of models (.glb) the page has fetched, from the browser's own record of what it loaded. */
function modelBytesLoaded(): number {
  return performance
    .getEntriesByType('resource')
    .filter((entry) => new URL(entry.name, location.href).pathname.endsWith('.glb'))
    .reduce((sum, entry) => sum + (entry as PerformanceResourceTiming).decodedBodySize, 0);
}

export interface CreateGameParams {
  /**
   * The level to play, by its id: one of `content.levels` (`content/levels/<id>.json`). Its
   * blocks are what everything collides with, and its types of enemy the only ones that spawn.
   */
  level: string;
  events?: GameEvents;
  tuning?: Tuning;
  /**
   * What the game is made of: the types of enemy, the player, the drones, the named sounds.
   * Defaults to what ships (`CONTENT`); a test page can pass its own.
   */
  content?: Content;
  /**
   * The player's and the enemies' models: `null` draws the capsule and the robots. Defaults to
   * those `content` names (each definition's `model` folder).
   */
  playerModel?: CharacterModel | null;
  enemyModels?: Partial<EnemyModels>;
  /** Each prop's model, by its id: a block whose prop has none is drawn as its box. */
  propModels?: PropModels;
  /** Each weapon's model, by its id: a weapon with none is drawn from its look. */
  weaponModels?: WeaponModels;
  seed?: number;
  /**
   * Where the models' files come from: the page's store, shared with the editor's preview, so
   * nothing is fetched twice. Without one, the game makes its own (and disposes it).
   */
  assets?: AssetStore;
  /** How much the enemies do at the start (`Game.setEnemyMode`): they fight unless told. */
  enemyMode?: EnemyMode;
  /** Whether the player starts untouchable (`Game.setUntouchable`). */
  untouchable?: boolean;
}

/** A cut made: where, and the id of the enemy it cut down, if it was one. */
interface CutMade {
  at: Vec3;
  enemy: number | null;
}

interface MeasureParams {
  timestamp: number;
  started: number;
  steps: number;
}

/**
 * Start the game inside `container`: the canvas is appended to it, and keyboard and mouse input
 * are read from it. `level` is the id of what is played, one of `content.levels`; `content`
 * what it is played with (the types of enemy, the player, the drones, the sounds, the props), `events` how the game reports to the page, and
 * `tuning` how the character, drones and enemies behave at the start (the content's own by
 * default), `playerModel` what the player is drawn as (the capsule with `null`) and
 * `enemyModels` each type of enemy (a robot without one), `propModels` each prop (its blocks'
 * boxes without one), `weaponModels` each weapon (drawn from its look without one). `seed` is what the enemies' types are rolled from: random unless given, so each
 * game has another line-up. Browser-only (WebGL). Throws if WebGL is
 * unavailable. Everything it creates is released by `dispose()`, which the React side must call
 * on unmount.
 */
export function createGame(
  container: HTMLElement,
  {
    level: levelId,
    content = CONTENT,
    events = {},
    tuning: initialTuning = defaultTuning(content),
    playerModel = characterModel(content.player.model),
    enemyModels = enemyModelsOf(content.enemies),
    propModels = propModelsOf(content.props),
    weaponModels = weaponModelsOf(content.weapons),
    seed = Math.floor(Math.random() * 2 ** 32),
    assets,
    enemyMode: initialMode = 'fighting',
    untouchable: initiallyUntouchable = false,
  }: CreateGameParams,
): Game {
  const level = levelOf(content, levelId);
  /** The types of enemy this level spawns: the roster is built from these alone. */
  const spawning = levelEnemies(content.enemies, level);
  // The page's store, shared with the editor's preview; without one, a store of its own.
  const store = assets ?? createAssetStore({ sizeOf: modelFileSize });
  const stopLoading = store.subscribe(() => events.onLoading?.(store.progress()));
  let tuning = initialTuning;
  let paused = false;
  /** How fast the game runs (`lib/clock.ts`), what the enemies do, and whether bolts hurt. */
  let timeScale = 1;
  let enemyMode = initialMode;
  let untouchable = initiallyUntouchable;
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.display = 'block';
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#9ccbea');
  scene.fog = new THREE.Fog('#9ccbea', 30, 70);
  // Its props are fetched through the store, and counted by the loading bar.
  const world = createWorld(level, { props: content.props, models: propModels, store });
  scene.add(world.root);

  /** Her weapon, as she carries it: its look and its shots, held where she holds it. */
  const hers = carriedBy(content.player, content.weapons);
  const characterView = createCharacterView(
    playerModel,
    {
      hold: hers.hold,
      design: hers.design,
      weaponModel: weaponModels[hers.weapon.id] ?? null,
      clips: content.player.clips,
    },
    store,
  );
  const character = characterView.root;
  scene.add(character);

  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);

  const input = createKeyboardInput(container);
  const mouse = createMouseLook(container);
  // The library: any recording the editor gives an enemy can be played by its file name.
  const sound = createSoundPlayer(container, { sounds: content.sounds, library: SOUND_FILES });
  const shots = createShotView(scene, hers.weapon.shot);
  let shooting: ShootingState = INITIAL_SHOOTING;
  const enemyView = createEnemyView(scene, {
    definitions: content.enemies,
    weapons: content.weapons,
    models: enemyModels,
    weaponModels,
    store,
  });
  /** The types this level spawns, and the weapons they carry: what its roster is built from. */
  const armoury = { enemies: spawning, weapons: content.weapons };
  let enemyWorld = createEnemyWorld(level, rosterOf(armoury, tuning), seed);
  // Only the types that can spawn are fetched.
  enemyView.want(spawningTypes(enemyWorld.roster));
  let enemies: Enemy[] = createEnemies(enemyWorld);
  let previousEnemies = enemies;
  /** Where each enemy is in its sounds (`lib/enemySounds.ts`). */
  let enemySoundTracks: EnemySoundTrack[] = [];
  let enemiesDown = 0;
  /** What the last step made that enemies can hear: the next one tells them. */
  let noises: Noise[] = [];
  /**
   * Each type's bolts fly apart, drawn as its weapon's shots, at its weapon's speed, hurting as
   * much as its weapon does.
   */
  const types = content.enemies.map(({ id }) => id);
  const boltViews: Record<EnemyType, ShotView> = Object.fromEntries(
    content.enemies.map((definition) => [
      definition.id,
      createShotView(scene, carriedBy(definition, content.weapons).weapon.shot),
    ]),
  );
  /** What a weapon's shots do now: the editor's tuning, or its own without. */
  const weaponTuning = (id: string): WeaponTuning =>
    tuning.weapons[id] ?? weaponOf(content.weapons, id).tuning;
  /** What the weapon a type of enemy carries does now. */
  const boltOf = (type: EnemyType): WeaponTuning =>
    weaponTuning(content.enemies.find(({ id }) => id === type)?.weapon ?? '');
  let bolts: Record<EnemyType, Flight> = Object.fromEntries(
    types.map((type) => [type, EMPTY_FLIGHT]),
  );
  let vitals: Vitals = FRESH_VITALS;
  let reportedHealth: number = VITALS.maxHealth;

  let player: PlayerState = createPlayerState(level.spawn);
  /** Where the character points. It turns to face the camera's direction whenever it moves. */
  let heading = player.facing;
  // The previous step's position, so rendering can interpolate between the last two steps.
  let previous = { ...player.position };

  const droneView = createDroneView(scene);
  let drones: Drone[] = createDrones(player.position, player.facing, tuning.drones);
  let previousDrones = drones;
  const droneShotView = createShotView(scene, content.drones.shot);
  let droneShots: Flight = EMPTY_FLIGHT;

  // The player's laser, and the pieces of what it has cut up.
  const laserView = createLaserBeam(scene);
  const fragmentView = createFragmentView(scene);
  let laser: LaserWeapon = LASER_OFF;
  let fragments: Fragments = NO_FRAGMENTS;
  let previousFragments = fragments;
  /** The beam as the last step left it, for drawing: `null` while the laser is off. */
  let shownBeam: ShownBeam | null = null;
  /** What the player's weapon was fired at in the last step (a shot or the beam), or `null`. */
  let weaponAim: Vec3 | null = null;

  function droneOwner(): DroneOwner {
    return { position: player.position, facing: player.facing, alive: isAlive(vitals) };
  }

  /** The smoothed point the camera orbits and looks at. */
  const focus = new THREE.Vector3();
  /** The camera's actual distance: the orbit's, or closer when a block is in the way. */
  let cameraDistance = mouse.orbit().distance;
  const aimRay = new THREE.Vector3();

  /**
   * The shot the cursor asks for: a ray from the camera through the cursor finds what it points
   * at beyond the character, and the shot flies from the character's muzzle to that point. With
   * no cursor over the game, aim at the middle of the view.
   */
  function aimShot(targets: readonly Target[]): Shot {
    const target = aimPoint({
      origin: camera.position,
      direction: cursorRay(),
      level,
      minDistance: cameraDistance,
      targets,
    });

    return { origin: muzzleFor(player.position, target, hers.hold), target };
  }

  /** The ray from the camera through the cursor, as a direction. */
  function cursorRay(): THREE.Vector3 {
    const cursor = mouse.cursor() ?? { x: 0, y: 0 };
    // Normalised device coordinates have +y up; the cursor has +y down.
    return aimRay.set(cursor.x, -cursor.y, 0.5).unproject(camera).sub(camera.position).normalize();
  }

  /** Everything the laser can cut, each put where it is as of this step. */
  function cuttable(): BeamSolid[] {
    const solids: BeamSolid[] = [];

    for (const enemy of enemies) {
      const solid = enemy.downFor === null ? enemyView.solid(enemy) : null;

      if (solid) {
        solids.push({ target: { kind: 'enemy', id: enemy.id }, solid });
      }
    }

    for (const body of fragments.bodies) {
      // A piece on its way out is no longer in the way.
      const solid = fadeOf(body) === 1 ? fragmentView.solid(body) : null;

      if (solid) {
        solids.push({ target: { kind: 'fragment', id: body.id }, solid });
      }
    }

    return solids;
  }

  /**
   * The laser's aim: like a shot's, but at the very surface the cursor is on (the meshes, not
   * their boxes), so the beam lands where the player points and the cut starts there.
   */
  function aimLaser(solids: readonly BeamSolid[]): Shot {
    const direction = cursorRay();
    const beyond = aimPoint({
      origin: camera.position,
      direction,
      level,
      minDistance: cameraDistance,
    });
    const surface = laserView.meet({
      origin: camera.position,
      direction,
      near: cameraDistance,
      far: camera.position.distanceTo(beyond),
      solids,
    });
    const target = surface?.point ?? beyond;

    return { origin: muzzleFor(player.position, target, hers.hold), target };
  }

  /**
   * Where a beam first meets something to cut. The ray starts behind the muzzle, inside the
   * character, so an enemy standing right against the muzzle is met from outside, not from
   * within. The distance given back is from the beam's own origin.
   */
  function meetBeam(beam: Beam, solids: readonly BeamSolid[]): BeamHit | null {
    const back = hers.hold.length;
    const hit = laserView.meet({
      origin: beamEnd(beam, -back),
      direction: beam.direction,
      near: 0,
      far: beam.length + back,
      solids,
    });

    return hit && { ...hit, distance: Math.max(0, hit.distance - back) };
  }

  /** How fast the solid being cut is going, and the cuts it already carries. */
  function motionOf(target: CutTarget): Pick<CutSolid, 'velocity' | 'spin' | 'cuts'> | null {
    if (target.kind === 'fragment') {
      const body = fragments.bodies.find((candidate) => candidate.id === target.id);

      return body ? { velocity: body.velocity, spin: body.spin, cuts: body.shape.cuts } : null;
    }

    const enemy = enemies.find((candidate) => candidate.id === target.id);
    const before = previousEnemies.find((candidate) => candidate.id === target.id);

    if (!enemy) {
      return null;
    }

    // What it walked this step. One that has just come back did not walk there.
    const from = before && before.downFor === null ? before.position : enemy.position;
    const velocity: Vec3 = {
      x: (enemy.position.x - from.x) / STEP,
      y: (enemy.position.y - from.y) / STEP,
      z: (enemy.position.z - from.z) / STEP,
    };

    return { velocity, spin: ZERO, cuts: [] };
  }

  /**
   * Make a cut: slice the solid's meshes along the plane, and put a body under each piece.
   * `solids` is brought up to date, so the rest of the step's beams meet the pieces, not what
   * they were cut from. Returns where the cut was made and the id of the enemy cut down, if it
   * was one; `null` when nothing was cut.
   */
  function makeCut(cut: Cut, solids: BeamSolid[]): CutMade | null {
    const index = solids.findIndex(
      ({ target }) => target.kind === cut.target.kind && target.id === cut.target.id,
    );
    const motion = motionOf(cut.target);

    if (index === -1 || !motion) {
      return null;
    }

    const sliced = sliceSolid(solids[index].solid, cut);

    if (!sliced) {
      // Nothing to cut off. Scrap this small burns away, or it would shield what is behind it.
      const scrap =
        cut.target.kind === 'fragment' &&
        fragments.bodies.find((body) => body.id === cut.target.id);

      if (scrap && scrap.shape.volume < FRAGMENTS.scrapVolume) {
        fragments = burnFragment(fragments, scrap.id);
        solids.splice(index, 1);
      }

      return null;
    }

    const specs = bodiesAfterCut(
      { position: sliced.position, orientation: sliced.orientation, ...motion },
      cut,
      sliced.pieces,
    );

    if (cut.target.kind === 'fragment') {
      fragments = removeFragment(fragments, cut.target.id);
    }

    const added = addFragments(fragments, specs);
    fragments = added.state;
    solids.splice(index, 1);

    added.ids.forEach((id, piece) => {
      fragmentView.add(id, sliced.pieces[piece].parts, specs[piece]);
      const body = fragments.bodies.find((candidate) => candidate.id === id);
      const solid = body && fragmentView.solid(body);

      if (solid) {
        solids.push({ target: { kind: 'fragment', id }, solid });
      }
    });

    return {
      at: add(sliced.position, rotate(sliced.orientation, cut.point)),
      enemy: cut.target.kind === 'enemy' ? cut.target.id : null,
    };
  }

  function placeCharacter(alpha: number, frameTime: number) {
    character.position.set(
      previous.x + (player.position.x - previous.x) * alpha,
      previous.y + (player.position.y - previous.y) * alpha,
      previous.z + (player.position.z - previous.z) * alpha,
    );

    // Turn smoothly, the short way round.
    const turn = Math.atan2(
      Math.sin(player.facing - character.rotation.y),
      Math.cos(player.facing - character.rotation.y),
    );
    character.rotation.y += turn * (1 - Math.pow(1 - TURN_FOLLOW, frameTime));
  }

  function placeCamera(frameTime: number, snap = false) {
    const { x, y, z } = character.position;
    focus.lerp(
      { x, y: y + CAMERA_LOOK_HEIGHT, z },
      snap ? 1 : 1 - Math.pow(1 - CAMERA_FOLLOW, frameTime),
    );

    const orbit = mouse.orbit();
    // A unit vector from the character toward the camera.
    const direction = orbitOffset({ ...orbit, distance: 1 });
    const clear = clearDistance({ focus, direction, wanted: orbit.distance, boxes: level.blocks });
    cameraDistance = snap ? clear : approachDistance(cameraDistance, clear, frameTime);

    camera.position.set(
      focus.x + direction.x * cameraDistance,
      focus.y + direction.y * cameraDistance,
      focus.z + direction.z * cameraDistance,
    );
    camera.lookAt(focus);
    setCharacterOpacity(character, characterOpacity(cameraDistance));
  }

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

  character.rotation.y = player.facing;
  placeCharacter(1, 0);
  placeCamera(0, true);

  const timer = new THREE.Timer();
  // Page Visibility: a hidden tab resumes with a zero delta instead of one huge frame.
  timer.connect(document);
  /** How much game time is owed to the rules, and the single steps asked for while paused. */
  let clock: Clock = START_CLOCK;
  /** Set on the step the player comes back, so the camera cuts to the spawn instead of gliding. */
  let respawned = false;
  /** The last second of frames, when the page wants stats (`events.onStats`). */
  let frames: FrameSample[] = [];
  let lastFrameAt: number | null = null;
  let nextReport = 0;

  /** Record a frame drawn at `timestamp` (ms) after `steps` steps, and report every so often. */
  function measure({ timestamp, started, steps }: MeasureParams) {
    if (!events.onStats) {
      return;
    }

    const at = timestamp / 1000;
    if (lastFrameAt !== null) {
      const work = (performance.now() - started) / 1000;
      frames = recordFrame(frames, { at, interval: at - lastFrameAt, work, steps });
    }
    lastFrameAt = at;

    if (at >= nextReport) {
      nextReport = at + STATS.every;
      const { render, memory } = renderer.info;
      events.onStats({
        frames: frameTimes(frames),
        drawCalls: render.calls,
        triangles: render.triangles,
        geometries: memory.geometries,
        textures: memory.textures,
        pieces: fragments.bodies.length,
        modelBytes: modelBytesLoaded(),
      });
    }
  }

  renderer.setAnimationLoop((timestamp) => {
    const started = performance.now();
    let steps = 0;
    timer.update(timestamp);
    // Paused, no time passes: nothing steps but what was asked for one at a time, and nothing is
    // saved up to step on resuming. Slowed, the steps come less often, and so does the animation.
    const ticked = tick(clock, { frameTime: timer.getDelta(), scale: timeScale, paused });
    clock = ticked.clock;
    const { elapsed, real, alpha } = ticked;

    for (let step = 0; step < ticked.steps; step++) {
      previous = player.position;
      const alive = isAlive(vitals);
      const orbit = mouse.orbit();
      // A/D turn the camera like the mouse does; moving turns the character to face it. While
      // down, you can still look around, but not move.
      const intent = input.read();
      const controlled = applyControls(
        alive ? intent : { forward: 0, strafe: 0, turn: intent.turn, jump: false },
        { cameraYaw: orbit.yaw, heading },
        STEP,
      );
      mouse.setOrbit({ ...orbit, yaw: controlled.cameraYaw });
      heading = controlled.heading;
      // Sounds are heard from where the player stands, left and right as the camera sees them.
      const listener: Listener = { position: player.position, yaw: controlled.cameraYaw };
      const ears: HearParams = { listener, sounds: content.sounds.named };

      // Enemies move first and never into the player, so the player can treat them as solid.
      previousEnemies = enemies;
      const thought = stepEnemies(enemies, {
        world: enemyWorld,
        player: {
          position: player.position,
          alive,
          velocity: player.velocity,
          // The beam as the last step left it: the laser is cast further down this one.
          beam: laser.beam && { from: laser.beam.origin, to: beamEnd(laser.beam) },
        },
        dt: STEP,
        noises,
        mode: enemyMode,
      });
      noises = [];
      enemies = thought.enemies;
      for (const bolt of thought.shots) {
        bolts = {
          ...bolts,
          [bolt.type]: launch(bolts[bolt.type], bolt, boltOf(bolt.type).speed).state,
        };
        sound.play(hear('enemyShot', bolt.origin, ears));
        enemyView.fire(bolt.by);
      }
      const targets = enemyTargets(enemies);
      const standing = player;
      player = stepPlayer(player, {
        input: controlled.move,
        level: { halfExtent: level.halfExtent, blocks: [...level.blocks, ...targets] },
        dt: STEP,
        speed: tuning.character.speed,
      });
      if (jumped(standing, player)) {
        sound.play(hear('jump', null, ears));
      }

      const pulled = mouse.readTrigger();
      const trigger = alive ? pulled : { held: false, pressed: false };
      const wantsToFire = trigger.held || trigger.pressed || shooting.pending;
      const aimed = wantsToFire ? aimShot(targets) : null;
      const shot = stepShooting(shooting, {
        trigger,
        shot: aimed,
        level,
        dt: STEP,
        weapon: weaponTuning(hers.weapon.id),
        targets,
      });
      shooting = shot.state;
      // The weapon is on whatever the trigger is held on, between shots too.
      weaponAim = aimed?.target ?? null;
      if (shot.fired) {
        sound.play(hear('playerShot', null, ears));
        noises.push({ kind: 'gunfire', at: player.position });
        characterView.fire();
      }

      // The drones keep up with the player and shoot whatever comes close. Their shots already
      // in flight move first, like the player's.
      previousDrones = drones;
      const droneFlight = stepFlight(droneShots, {
        level,
        dt: STEP,
        targets,
        lifetime: droneShotLifetime(tuning.drones),
      });
      droneShots = droneFlight.state;
      const squad = stepDrones(drones, {
        owner: droneOwner(),
        targets,
        level,
        dt: STEP,
        tuning: tuning.drones,
      });
      drones = squad.drones;
      for (const droneShot of squad.shots) {
        droneShots = launch(droneShots, droneShot, DRONE.shotSpeed).state;
        sound.play(hear('droneShot', droneShot.origin, ears));
      }

      const hit = hitEnemies(enemies, [...shot.hits, ...droneFlight.hits], player.position);
      for (const enemy of newlyDown(enemies, hit.enemies)) {
        sound.play(hear('enemyDown', enemy.position, ears));
        noises.push({ kind: 'cry', at: enemy.position });
      }
      enemies = hit.enemies;
      if (hit.downed > 0) {
        enemiesDown += hit.downed;
        events.onEnemiesDown?.(enemiesDown);
      }

      // Face where you shoot (unless the shot is near-vertical, which has no clear heading).
      if (shot.fired && Math.hypot(shot.fired.x, shot.fired.z) > 0.1) {
        heading = Math.atan2(shot.fired.x, shot.fired.z);
      }

      // The pieces of what has been cut up fall, tumble and settle.
      previousFragments = fragments;
      fragments = stepFragments(fragments, level, STEP);

      // The laser: on or off, where its beam goes, and what the beam cuts through this step.
      const switched = switchLaser(
        laser,
        { toggled: input.readLaserKey(), held: mouse.laserHeld() },
        alive,
      );
      const solids = switched.firing || laser.stroke ? cuttable() : [];
      const lasered = switched.firing ? aimLaser(solids) : null;
      const beam = lasered && castBeam(lasered, level);
      if (lasered && beam) {
        weaponAim = lasered.target;
      }
      // A beam that swung is followed through the places in between; one that is off (or points
      // nowhere) lets go of whatever it was cutting into.
      const passes: (Beam | null)[] = beam
        ? sweepBeams({ from: laser.beam, to: beam, level })
        : [null];
      const cutDown: number[] = [];
      let stroke = laser.stroke;
      let landed: BeamHit | null = null;

      for (const pass of passes) {
        landed = pass && meetBeam(pass, solids);
        const traced = traceStroke(
          stroke,
          pass && landed && contactOf(landed, pass.direction),
          STEP / passes.length,
        );
        stroke = traced.stroke;
        const made = traced.cut && makeCut(traced.cut, solids);

        if (made) {
          sound.play(hear('laserCut', made.at, ears));
          if (made.enemy !== null) {
            cutDown.push(made.enemy);
          }
        }
      }

      // The laser is heard coming on and going off, and hums in between: higher and louder the
      // faster its beam swings.
      if (beam && !laser.beam) {
        sound.play(hear('laserOn', null, ears));
      } else if (!beam && laser.beam) {
        sound.play(hear('laserOff', null, ears));
      }
      sound.loop('laserHum', beam && hum(beamSwing(laser.beam, beam, STEP)));

      laser = { ...switched.weapon, beam, stroke };
      shownBeam = beam && {
        origin: beam.origin,
        end: beamEnd(beam, landed?.distance),
        striking: landed !== null || beam.blocked,
      };
      if (beam && Math.hypot(beam.direction.x, beam.direction.z) > 0.1) {
        heading = Math.atan2(beam.direction.x, beam.direction.z);
      }

      const cutUp = sliceEnemies(enemies, cutDown);
      for (const enemy of newlyDown(enemies, cutUp.enemies)) {
        sound.play(hear('enemyDown', enemy.position, ears));
        noises.push({ kind: 'cry', at: enemy.position });
      }
      enemies = cutUp.enemies;
      if (cutUp.downed > 0) {
        enemiesDown += cutUp.downed;
        events.onEnemiesDown?.(enemiesDown);
      }

      // Enemy bolts fly, and hurt the player when they land.
      let struck = vitals;
      for (const type of types) {
        const flown = stepFlight(bolts[type], {
          level,
          dt: STEP,
          targets: alive ? [{ id: PLAYER_TARGET, ...playerBox(player.position) }] : [],
          lifetime: boltLifetime(boltOf(type)),
        });
        bolts = { ...bolts, [type]: flown.state };
        // Untouchable, a bolt still lands on the player, and hurts nothing.
        struck = damage(struck, untouchable ? 0 : flown.hits.length, boltOf(type).damage);
      }
      const ticked = stepVitals(struck, STEP);
      vitals = ticked.vitals;
      if (alive && !isAlive(vitals)) {
        sound.play(hear('playerDown', null, ears));
      }

      if (ticked.respawned) {
        player = createPlayerState(level.spawn);
        previous = player.position;
        heading = player.facing;
        // The drones come back with the player, rather than streak across the map to catch up.
        drones = createDrones(player.position, player.facing, tuning.drones);
        previousDrones = drones;
        respawned = true;
      }

      // The enemies' own sounds, now that this step has settled who moved, fought and fell.
      const sounded = stepEnemySounds(enemySoundTracks, {
        before: previousEnemies,
        after: enemies,
        tuning: tuning.enemies,
        sounds: tuning.enemySounds,
        seed,
        dt: STEP,
      });
      enemySoundTracks = sounded.tracks;
      for (const cue of sounded.cues) {
        sound.playFile(cue.file, hearFrom(cue.volume, cue.at, listener));
      }

      const health = Math.ceil(vitals.health);
      if (health !== reportedHealth) {
        reportedHealth = health;
        events.onPlayerHealth?.(health);
      }

      steps += 1;
    }

    // What answers the player (the cursor, the camera) goes by real time; what the game does
    // (the bodies, the beam, the pieces) by game time, so it slows and stops with the game.
    mouse.tick(real);
    placeCharacter(alpha, elapsed);
    characterView.sync({
      player,
      alive: isAlive(vitals),
      frameTime: elapsed,
      tuning: tuning.character,
      aim: weaponAim,
    });
    placeCamera(real, respawned);
    respawned = false;
    // Down, the model's death clip shows it; without one, the body squashes and fades.
    const collapse =
      vitals.downFor === null || characterView.hasDeath()
        ? 0
        : Math.min(1, vitals.downFor / PLAYER_COLLAPSE);
    setCharacterCondition(character, vitals.hurt / VITALS.hurtFlash, collapse);
    if (collapse > 0) {
      setCharacterOpacity(character, Math.min(characterOpacity(cameraDistance), 1 - collapse));
    }
    enemyView.sync({
      previous: previousEnemies,
      current: enemies,
      alpha,
      step: STEP,
      frameTime: elapsed,
      camera,
      tuning: tuning.enemies,
      player: isAlive(vitals) ? character.position : null,
    });
    droneView.sync({
      previous: previousDrones,
      current: drones,
      alpha,
      frameTime: elapsed,
      camera,
      powered: isAlive(vitals),
    });
    shots.sync(shooting, clock.owed);
    for (const type of types) {
      boltViews[type].sync(bolts[type], clock.owed);
    }
    droneShotView.sync(droneShots, clock.owed);
    fragmentView.sync(previousFragments, fragments, alpha);
    // The beam leaves the muzzle where the weapon is drawn: a little behind where the step has
    // it, and still coming up in the first moments.
    laserView.sync(shownBeam && { ...shownBeam, origin: characterView.muzzle() }, elapsed);
    renderer.render(scene, camera);
    measure({ timestamp, started, steps });
  });

  return {
    setTuning(next) {
      enemies = retuneEnemies(enemies, tuning.enemies, next.enemies);
      previousEnemies = retuneEnemies(previousEnemies, tuning.enemies, next.enemies);
      enemyWorld = { ...enemyWorld, roster: rosterOf(armoury, next) };
      // A type given a share loads now, before the first of it spawns.
      enemyView.want(spawningTypes(enemyWorld.roster));
      drones = resizeDrones(drones, next.drones.count, droneOwner());
      tuning = next;
    },

    setPaused(next) {
      paused = next;
      // Nothing steps while paused, so nothing would stop the hum: the next step starts it again.
      if (paused) {
        sound.hush();
      }
    },

    setTimeScale(scale) {
      timeScale = clampScale(scale);
    },

    stepOnce() {
      if (paused) {
        clock = askForStep(clock);
      }
    },

    setEnemyMode(mode) {
      enemyMode = mode;
    },

    setUntouchable(next) {
      untouchable = next;
    },

    respawnEnemies() {
      enemies = createEnemies(enemyWorld);
      previousEnemies = enemies;
      // A respawn is not a step: nobody started walking, so nothing is heard of it.
      enemySoundTracks = [];
    },

    dispose() {
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      stopLoading();
      characterView.dispose();
      input.dispose();
      mouse.dispose();
      sound.dispose();
      shots.dispose();
      for (const view of Object.values(boltViews)) {
        view.dispose();
      }
      droneShotView.dispose();
      enemyView.dispose();
      droneView.dispose();
      laserView.dispose();
      fragmentView.dispose();
      timer.dispose();
      world.dispose();

      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
          object.geometry.dispose();
          for (const material of [object.material].flat()) {
            material.dispose();
          }
        }
      });

      renderer.dispose();
      // Release the GL context now: StrictMode mounts twice in dev, and browsers cap live contexts.
      renderer.forceContextLoss();
      renderer.domElement.remove();
      if (!assets) {
        store.dispose();
      }
    },
  };
}
