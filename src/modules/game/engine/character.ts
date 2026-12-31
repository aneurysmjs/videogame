import * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { dequantize } from '@/modules/game/engine/dequantize';
import { letFade, showOpacity } from '@/modules/game/engine/fade';
import {
  type Armament,
  type Arms,
  closeHands,
  createArmament,
  findArms,
} from '@/modules/game/engine/hold';
import { shadowDepthFor } from '@/modules/game/engine/shadowDepth';
import { shareMaps } from '@/modules/game/engine/sharedMaps';
import { lightSuit } from '@/modules/game/engine/suitLights';
import { sharpenTextures } from '@/modules/game/engine/textures';
import { createThrowClip, type ThrowClip } from '@/modules/game/engine/throwClip';
import { createWeaponShapes } from '@/modules/game/engine/weapon';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import type { CharacterModel } from '@/modules/game/infra/characterModels';
import {
  blendToward,
  castClips,
  type CharacterTuning,
  clipFileUse,
  type ClipMap,
  type ClipPart,
  easeToward,
  GAIT,
  gaitOf,
  GROUND_PARTS,
  type GroundPart,
  type JumpPhases,
  jumpPhases,
  jumpShows,
  jumpTime,
  liftedAir,
  type Movement,
  namedClips,
  slotClips,
  sortClips,
  stayInPlace,
} from '@/modules/game/lib/character';
import type { Vec3 } from '@/modules/game/lib/level';
import { MOVEMENT, PLAYER_SIZE, type PlayerState } from '@/modules/game/lib/physics';
import type { RecoilTuning } from '@/modules/game/lib/recoil';
import { NO_THROW_POSE, stepThrowPose, type ThrowPose } from '@/modules/game/lib/throwLook';
import { type Hold, WEAPON, type WeaponDesign } from '@/modules/game/lib/weapon';

/** Seconds to blend from one clip to another, and to change a moving clip's pace. */
const BLEND = 0.15;
/** Seconds to catch up with the jump once the drones that lifted it let go. */
const LET_GO = 0.12;
/**
 * The player's body. Its origin (`root`) is at the feet, matching the physics' `position`, and it
 * faces +z so `rotation.y = facing` points it where it walks.
 */
export interface CharacterSyncParams {
  player: PlayerState;
  alive: boolean;
  frameTime: number;
  tuning: CharacterTuning;
  aim?: Vec3 | null;
  /** Whether her drones are under her feet, lifting her: she stands on them as she rises. */
  lifted?: boolean;
  /**
   * How far the weapon in her hand has reloaded, 0 to 1, or `null` while it is not: it is let
   * down at once and reloaded (`reloadPose`), unless it is being aimed this frame (the laser).
   */
  reloading?: number | null;
  /**
   * How far up the weapon in her hands is in a switch (`drawnSwitch`, `lib/inventory.ts`): 1 up, 0
   * away, its muzzle down at her side. Drawing only.
   */
  up?: number;
  /**
   * Nothing of the weapon is drawn: a grenade that has left her hand. She swings after it as it
   * goes, with a clip for that. Not, unless told.
   */
  gone?: boolean;
  /** She holds a grenade back, about to throw it: she winds up. Not, unless told. */
  winding?: boolean;
  /** What is gone from her hands was thrown, with the swing of her throw. It was, unless told. */
  swings?: boolean;
}

export interface CharacterView {
  /** Placed, turned, faded and squashed by the game. */
  root: THREE.Group;
  /**
   * Once a frame, after the game has placed `root`: walk, run, back up, stand, jump or fall dead
   * as the player moves and fares, at the tuning's height and turn, weapon in hand. `aim` is
   * what the weapon is being fired at (a point in the scene), or `null` when it is not: it stays
   * up for a moment (`WEAPON.aimHold`), then is lowered. While it is up she moves as the clips
   * made for that have her move (`FittedModel.aimed`).
   */
  sync(args: CharacterSyncParams): void;
  /** A shot has just left the weapon: its muzzle flashes, and it kicks as `recoil` says. */
  fire(recoil?: RecoilTuning | null): void;
  /** Where the weapon's muzzle is drawn, in the scene. */
  muzzle(): Vec3;
  /**
   * Hold another weapon (her launcher, her gun again): at the bottom of a switch, where it comes up
   * from (`CharacterSyncParams.up`).
   */
  wield(look: WeaponLook): void;
  /** Whether going down plays a death clip, so the game needn't squash and fade the body. */
  hasDeath(): boolean;
  dispose(): void;
}

/** A jump clip, and when it leaves the ground and lands. */
export interface JumpClip {
  clip: THREE.AnimationClip;
  phases: JumpPhases;
}

/** A loaded model made ready to draw: standing on its origin, centred, its clips picked out. */
export interface FittedModel {
  /** The model inside a group to scale (to the tuning's height) and turn about its feet. */
  body: THREE.Group;
  /** The model's own height, before scaling. */
  height: number;
  /** How far it reaches out from its middle, as a share of its height (arms out at rest). */
  reach: number;
  walk: THREE.AnimationClip | null;
  run: THREE.AnimationClip | null;
  /** The walk backward, or with none, the walk played backward. */
  back: THREE.AnimationClip | null;
  idle: THREE.AnimationClip | null;
  /**
   * The same on the ground with the weapon up (a run made shooting…), where the model has a clip
   * for it other than the part's own: `null` plays the part's own, weapon up or not.
   */
  aimed: Record<GroundPart, THREE.AnimationClip | null>;
  /** The jump, its hips kept from rising (the physics lifts her), and when it leaves and lands. */
  jump: JumpClip | null;
  death: THREE.AnimationClip | null;
  /** A grenade thrown by hand, laid over the others (`createThrowClip`). */
  throw: THREE.AnimationClip | null;
  /** What the clips animate (the mixer's root). */
  scene: THREE.Object3D;
  /** Its arms, for holding a weapon (`engine/hold.ts`); `null` when it has none to find. */
  arms: Arms | null;
}

/** How a character moves, as far as its animation is concerned (a `PlayerState` is one). */
export interface Motion {
  velocity: Vec3;
  /** Where it faces (radians, 0 is +z). */
  facing: number;
  grounded: boolean;
}

/** What a character's animation reads of its tuning. */
export type GaitTuning = Pick<CharacterTuning, 'runFrom' | 'stride' | 'runStride' | 'backStride'>;

export interface AnimatorSyncParams {
  motion: Motion;
  alive: boolean;
  frameTime: number;
  tuning: GaitTuning;
  aiming?: boolean;
  /** Its drones are lifting it: in the air it stands on them (`liftedAir`), not in the jump's pose. */
  lifted?: boolean;
}

/** A model's clips played as its character moves. */
export interface Animator {
  /**
   * Once a frame: walk, run, back up, stand, jump or fall dead as the character moves and fares.
   * `aiming`: its weapon is up, so on the ground it plays the clips made for that, where the
   * model has them.
   */
  sync(args: AnimatorSyncParams): void;
  /** Whether going down plays a death clip, so the game needn't squash and fade the body. */
  hasDeath(): boolean;
  dispose(): void;
}

/**
 * Play `model`'s clips on `target`: its body, or a copy of it (`cloneBody`) for one more character
 * drawn with the same model. The clips are shared, the playing is the target's own.
 */
export function createAnimator(model: FittedModel, target: THREE.Object3D): Animator {
  const mixer = new THREE.AnimationMixer(target);
  /** The ground's clips that the model has, and those it has for the same with the weapon up. */
  const ground: Partial<Record<GroundPart, THREE.AnimationAction>> = {};
  const aimed: Partial<Record<GroundPart, THREE.AnimationAction>> = {};
  /** How much each of them shows, among the ground's clips (all of them add up to 1). */
  const weights: Record<GroundPart, number> = { idle: 1, walk: 0, run: 0, back: 0 };
  const aimedWeights: Record<GroundPart, number> = { idle: 0, walk: 0, run: 0, back: 0 };
  /** The jump against everything else on the ground (0 to 1). */
  let jumpWeight = 0;
  /** The death against everything else (0 to 1). */
  let deathWeight = 0;
  /** Seconds since it last came down: 0 in the air, never jumped is forever. */
  let sinceLanding = Number.POSITIVE_INFINITY;
  /** How far behind the jump its pose is (in `Gait.air`): while its drones lift it, and just after. */
  let behind = 0;
  let wasAlive = true;

  for (const part of GROUND_PARTS) {
    const clip = model[part];
    const up = model.aimed[part];
    if (clip) {
      ground[part] = mixer.clipAction(clip).setEffectiveWeight(0).play();
    }
    if (clip && up) {
      aimed[part] = mixer.clipAction(up).setEffectiveWeight(0).play();
    }
  }
  // With no idle clip, standing is the walk held still.
  if (!ground.idle) {
    weights.idle = 0;
    weights.walk = 1;
  }
  // The jump never plays by itself: each frame says where in it the character is.
  const jump = model.jump && mixer.clipAction(model.jump.clip).setEffectiveTimeScale(0);
  jump?.setEffectiveWeight(0).play();
  // The death plays once, from the start each time it goes down, and stays down.
  const death = model.death && mixer.clipAction(model.death).setLoop(THREE.LoopOnce, 1);
  if (death) {
    death.clampWhenFinished = true;
  }

  return {
    sync({ motion, alive, frameTime, tuning, aiming = false, lifted = false }) {
      /** The clip a part plays now: the one made with the weapon up, while it is. */
      const playing = (part: GroundPart) => (aiming && aimed[part]) || ground[part];
      const cycle = (part: Movement) => playing(part)?.getClip().duration ?? null;
      const gait = gaitOf({
        velocity: motion.velocity,
        facing: motion.facing,
        grounded: motion.grounded,
        alive,
        cycles: { walk: cycle('walk'), run: cycle('run'), back: cycle('back') },
        tuning,
        jumpSpeed: MOVEMENT.jumpSpeed,
      });
      sinceLanding = gait.air === null ? sinceLanding + frameTime : 0;
      const ease = (current: number, target: number) =>
        easeToward({ current, target, frameTime, seconds: BLEND });
      // A clip's weight, there once it is as good as there: one blended out costs nothing more.
      const blend = (current: number, target: number) =>
        blendToward({ current, target, frameTime, seconds: BLEND });

      if (death) {
        if (wasAlive && !alive) {
          death.reset().play();
        }
        deathWeight = blend(deathWeight, alive ? 0 : 1);
        death.setEffectiveWeight(deathWeight);
      }
      wasAlive = alive;

      // Lifted by its drones it stands on them: that far behind the jump it would be in. Let go,
      // it catches up over a moment, so its legs never snap up.
      if (gait.air === null) {
        behind = 0;
      } else if (lifted) {
        behind =
          gait.air - liftedAir({ rising: motion.velocity.y, liftSpeed: MOVEMENT.airJumpSpeed });
      } else {
        behind = easeToward({ current: behind, target: 0, frameTime, seconds: LET_GO });
      }

      if (jump && model.jump) {
        const air = gait.air === null ? null : gait.air - Math.max(0, behind);
        const shown = { phases: model.jump.phases, air, sinceLanding };
        jumpWeight = blend(jumpWeight, jumpShows({ ...shown, moving: gait.moving !== null }));
        jump.time = jumpTime(shown);
        jump.setEffectiveWeight(jumpWeight * (1 - deathWeight));
      }

      // One ground clip at a time; one the model lacks is played by the walk.
      const wanted = gait.moving ?? 'idle';
      const showing = ground[wanted] ? wanted : 'walk';
      const moving = playing(showing);
      const up = moving !== undefined && moving === aimed[showing];
      if (moving && showing !== 'idle') {
        moving.timeScale = ease(moving.timeScale, gait.rate);
      }
      const onGround = (1 - jumpWeight) * (1 - deathWeight);
      for (const part of GROUND_PARTS) {
        weights[part] = blend(weights[part], part === showing && !up ? 1 : 0);
        aimedWeights[part] = blend(aimedWeights[part], part === showing && up ? 1 : 0);
        ground[part]?.setEffectiveWeight(weights[part] * onGround);
        aimed[part]?.setEffectiveWeight(aimedWeights[part] * onGround);
      }

      mixer.update(frameTime);
    },

    hasDeath() {
      return death !== null;
    },

    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(target);
    },
  };
}

/** A weapon as she holds it: where, what it looks like, and its model. */
export interface WeaponLook {
  /** Where she holds it, its muzzle included (`carriedBy`, `lib/content.ts`). */
  hold: Hold;
  design: WeaponDesign;
  /** Her weapon's model's url (`weaponModelsOf`); none: drawn from `design`. */
  weaponModel?: string | null;
}

/** How the player is drawn: the weapon she holds first, and her clips. */
export interface PlayerLook extends WeaponLook {
  /** Her definition's `clips`. */
  clips?: ClipMap;
  /**
   * The models of every weapon she carries (`null`: one with none), fetched as she is made, so
   * the first time she takes one up it is drawn with its model at once. Her first's alone without.
   */
  carriedModels?: readonly (string | null)[];
  /**
   * Whether her suit's lights are drawn brighter than the screen's white, for a bloom to spread
   * (`Drawer.glows`, `engine/suitLights.ts`). Not unless told: they are then paint.
   */
  glows?: boolean;
}

/**
 * Show `playerModel` (a .glb with its animations, such as one from Meshy.ai) as the player:
 * walking, running or backing up while they move, standing while they don't, jumping in the air
 * and falling dead when down. Until it has loaded, and for good if there is none or it fails to
 * load, the player is drawn as a capsule. Either holds her weapon, as her definition and its own
 * say (`look`). Her files come from `store`, held until `dispose()`.
 */
export function createCharacterView(
  playerModel: CharacterModel | null,
  { clips, carriedModels = [], glows = false, ...first }: PlayerLook,
  store: AssetStore,
): CharacterView {
  /** The weapon in her hands: the first, until she takes up another (`wield`). */
  let { hold, design, weaponModel = null } = first;
  const root = new THREE.Group();
  const standIn = createStandIn();
  root.add(standIn);

  let model: FittedModel | null = null;
  let animator: Animator | null = null;
  /** Her throw's clip, once her model is in and if it has one, and what of it shows. */
  let throwClip: ThrowClip | null = null;
  let throwing: ThrowPose = NO_THROW_POSE;
  /** How much of her throw her legs take: all of it standing, none on the move. */
  let planted = 0;
  /** Whether what is in her hands was gone as last drawn; `null`: she has just taken it up. */
  let wasGone: boolean | null = null;
  // The capsule has no hands: its weapon is drawn where it would be held.
  let armament: Armament = createArmament({
    root,
    hold,
    design,
    swings: true,
  });
  /** Arm her again: once her model is in, and once her weapon's is. */
  const arm = () => {
    armament.dispose();
    armament = createArmament({
      root,
      hold,
      design,
      shape: shapes.shapeOf(weaponModel),
      body: model?.body,
      arms: model?.arms,
      swings: true,
    });
  };
  // A model that comes in arms her again only when it is the weapon in her hands: the others wait
  // for her to take them up (`wield`).
  const shapes = createWeaponShapes({
    store,
    onLoad: (url) => {
      if (url === weaponModel) {
        arm();
      }
    },
  });
  shapes.want(weaponModel);
  for (const url of carriedModels) {
    shapes.want(url);
  }
  /** What the weapon was last fired at, and seconds since: it stays on it for a moment. */
  let aimedAt: Vec3 | null = null;
  let sinceAim = 0;
  let disposed = false;
  /** Lets go of her files in the store. */
  let release = () => {};

  if (playerModel !== null) {
    loadModel(playerModel, { store, glows })
      .then((gltf) => {
        if (disposed) {
          disposeObject(gltf.scene);
          gltf.release();
          return;
        }

        release = gltf.release;
        model = fitModel({ ...gltf, clips });
        closeHands(model.body, model.arms);
        root.remove(standIn);
        disposeObject(standIn);
        root.add(model.body);
        animator = createAnimator(model, model.body);
        throwClip = model.throw && createThrowClip(model.throw, model.body);
        arm();
      })
      .catch((error: unknown) => {
        console.error(
          `The character model (${playerModel.url}) did not load; playing as the capsule.`,
        );
        console.error(error);
      });
  }

  return {
    root,

    sync({
      player,
      alive,
      frameTime,
      tuning,
      aim = null,
      lifted = false,
      reloading = null,
      up = 1,
      gone = false,
      winding = false,
      swings = true,
    }) {
      sinceAim = aim ? 0 : sinceAim + frameTime;
      // A reload lets the weapon down at once: it is not kept up after the last shot.
      aimedAt = aim ?? (sinceAim < WEAPON.aimHold && alive && reloading === null ? aimedAt : null);

      if (model && animator) {
        model.body.scale.setScalar(tuning.height / model.height);
        model.body.rotation.y = THREE.MathUtils.degToRad(tuning.turn);
        animator.sync({
          motion: player,
          alive,
          frameTime,
          tuning,
          aiming: aimedAt !== null,
          lifted,
        });
      }

      if (throwClip) {
        throwing = stepThrowPose(throwing, {
          winding,
          thrown: swings && gone && wasGone === false,
          stopped: !alive || wasGone === null,
          frameTime,
        });
        const { x, z } = player.velocity;
        planted = blendToward({
          current: planted,
          target: player.grounded && Math.hypot(x, z) < GAIT.walkingSpeed ? 1 : 0,
          frameTime,
          seconds: BLEND,
        });
        throwClip.sync({
          time: throwing.time,
          upper: throwing.weight,
          lower: throwing.weight * planted,
        });
      }
      wasGone = gone;

      // After the clips: they swing the arms, and the weapon is held whatever they do.
      armament.sync({
        stance: aimedAt ? 'aimed' : 'lowered',
        target: aimedAt,
        alive,
        frameTime,
        reloading,
        up,
        gone,
        free: throwing.weight,
      });
    },

    fire(recoil = null) {
      armament.fire(recoil);
    },

    muzzle() {
      return armament.muzzle();
    },

    wield(look) {
      ({ hold, design } = look);
      weaponModel = look.weaponModel ?? null;
      shapes.want(weaponModel);
      wasGone = null;
      arm();
    },

    hasDeath() {
      return animator?.hasDeath() ?? false;
    },

    dispose() {
      disposed = true;
      release();
      animator?.dispose();
      armament.dispose();
      shapes.dispose();
      disposeObject(root);
    },
  };
}

/** A character as it was loaded: what `fitModel` makes ready to draw. */
export interface ModelFiles {
  scene: THREE.Object3D;
  /** The clips in the model's own file. */
  animations: THREE.AnimationClip[];
  /** The clips that came in files of their own, each under its file's name (`run`, `aim-run`…). */
  files?: Record<string, THREE.AnimationClip>;
  /**
   * Which of `animations` plays what, by name (the definition's `clips`). Without it, they are
   * picked out by their names (`sortClips`).
   */
  clips?: ClipMap;
}

/** A character's files as loaded: its model's scene and clips, and its clips in files of their own. */
export interface LoadedFiles {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
  files: Record<string, THREE.AnimationClip>;
  /** Let go of the files' bytes in the store (`AssetStore.release`): call it when done with it. */
  release(): void;
}

export interface LoadModelParams {
  /** Where the files' bytes come from: fetched once, however many load them. */
  store: AssetStore;
  everything?: boolean;
  /**
   * Whether a suit's lights are lit for a bloom to spread (`lightSuit`, `engine/suitLights.ts`).
   * Not unless told: they are then paint, and their mask is never on the graphics card.
   */
  glows?: boolean;
}

/**
 * Load a character: its model, and its animations in files of their own. Only those the game
 * plays (`clipFileUse`), unless `everything` is asked for (the editor's preview plays any). A
 * file that does not load, or has no animation in it, is reported and done without: the model
 * still shows.
 *
 * The bytes come from `store`, held until `release()`; each call parses its own copy, since the
 * game changes its model (fitted, its hands closed) and the preview shows it as it is. Its maps
 * alone are every copy's (`shareMaps`). The mask of a suit's lights is taken off its material,
 * and lit only where `glows` says (`lightSuit`).
 */
export async function loadModel(
  { url, animations }: CharacterModel,
  { store, everything = false, glows = false }: LoadModelParams,
): Promise<LoadedFiles> {
  const loader = new GLTFLoader();
  const held: string[] = [];
  const release = () => {
    for (const file of held.splice(0)) {
      store.release(file);
    }
  };
  /** Each file's bytes, as the store handed them out: what its maps are shared by. */
  const files = new Map<string, ArrayBuffer>();
  const parse: Parse = async (file) => {
    held.push(file);
    const bytes = await store.hold(file);
    files.set(file, bytes);

    return loader.parseAsync(bytes, '');
  };
  const wanted = Object.entries(animations).filter(
    ([name]) => everything || clipFileUse(name) !== null,
  );

  try {
    const [model, clips] = await Promise.all([
      parse(url),
      Promise.all(wanted.map(([name, file]) => loadClip(parse, { name, url: file }))),
    ]);

    // Back in 32-bit metres, if shrinking quantized it: the hands are closed in its geometry,
    // its pose is worked out on the CPU and the laser cuts it.
    dequantize(model.scene);
    sharpenTextures(model.scene);
    // Its maps are the file's, on the card once however many copies are parsed.
    shareMaps(model, files.get(url) as ArrayBuffer);
    // A suit's lights: off the emissive colour, which is the flashes', and lit where a bloom is.
    lightSuit(model.scene, glows);

    return {
      scene: model.scene,
      animations: model.animations,
      files: Object.fromEntries(clips.flatMap((clip) => (clip ? [[clip.name, clip]] : []))),
      release,
    };
  } catch (error) {
    release();
    throw error;
  }
}

/** A file's bytes from the store, parsed: what `loadModel` does with each of its files. */
type Parse = (url: string) => Promise<GLTF>;

interface LoadClipParams {
  name: string;
  url: string;
}

/** The clip in a file of its own, called by the file's name; `null` (and reported) without one. */
async function loadClip(
  parse: Parse,
  { name, url }: LoadClipParams,
): Promise<THREE.AnimationClip | null> {
  try {
    const { scene, animations } = await parse(url);
    // Only its clip is wanted: a mesh that came with it (Meshy puts one in every download)
    // is thrown away.
    disposeObject(scene);
    const [clip] = animations;

    if (!clip) {
      console.error(`The animation file "${name}" (${url}) has no animation in it.`);
      return null;
    }

    clip.name = name;
    return clip;
  } catch (error) {
    console.error(`The animation "${name}" (${url}) did not load; the character does without it.`);
    console.error(error);
    return null;
  }
}

/**
 * Make a loaded model ready to be the player: feet at the origin, centred over it, every part
 * casting shadows and able to fade (`letFade`: solid until it does, and its first fade makes no
 * program), and each part given its clip (`castClips`): the one in a file of its own
 * (`files`, which says what it is for in its name), else one of the model's own, picked out by
 * name (`sortClips`). With no walk, the run walks too, or failing that the first of the model's
 * clips that has no other part; with no walk backward, the walk plays backward. The clips that
 * loop (walk, run, walk backward, idle, and the same made with the weapon up) are kept on the
 * spot (`inPlace`): the game moves her, not the clip.
 */
export function fitModel({ scene, animations, files = {}, clips }: ModelFiles): FittedModel {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const height = size.y > 0 ? size.y : PLAYER_SIZE.height;

  scene.position.x -= center.x;
  scene.position.y -= box.min.y;
  scene.position.z -= center.z;

  let hips: THREE.Bone | null = null;
  const skinned: THREE.SkinnedMesh[] = [];
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      letFade(object);
    }
    // A skinned mesh's bounds are those of its rest pose: a stride can reach past them.
    if (object instanceof THREE.SkinnedMesh) {
      object.frustumCulled = false;
      skinned.push(object);
    }
    // The root of the skeleton: the bone a clip moves the whole body by.
    if (object instanceof THREE.Bone && !(object.parent instanceof THREE.Bone)) {
      hips ??= object;
    }
  });
  // Their shadows are drawn with a material of their own (`shadowDepthFor` says why).
  shadowDepthFor(skinned);

  const body = new THREE.Group();
  body.add(scene);

  // A file of its own wins over a clip of the model's for the same part and the same weapon.
  const own = clips ? slotClips(namedClips(animations, clips)) : sortClips(animations);
  const given = slotClips(files);
  const cast = castClips({
    down: { ...own.down, ...given.down },
    up: { ...own.up, ...given.up },
  });
  const named = (part: ClipPart) => cast.parts[part];
  const runClip = named('run');
  const backClip = named('back');
  const idleClip = named('idle');
  const jumpClip = named('jump');
  const death = named('death');
  const thrown = named('throw');
  const others = [
    runClip,
    backClip,
    idleClip,
    jumpClip,
    death,
    thrown,
    ...GROUND_PARTS.map((part) => cast.aimed[part]),
  ];
  const walkClip =
    named('walk') ?? runClip ?? animations.find((clip) => !others.includes(clip)) ?? null;

  const root = (hips as THREE.Bone | null)?.name ?? null;
  const looping = (clip: THREE.AnimationClip | null) => clip && inPlace(clip, root);
  const run = looping(runClip);
  const walk = walkClip === runClip ? run : looping(walkClip);
  const back = looping(backClip) ?? (walk && reverseClip(walk));
  const idle = looping(idleClip);
  const aimed = Object.fromEntries(
    GROUND_PARTS.map((part) => [part, looping(cast.aimed[part])]),
  ) as FittedModel['aimed'];
  const jump = jumpClip && groundJump(jumpClip, root);
  const reach = Math.max(size.x, size.z) / 2 / height;
  // While it is still as it was loaded: at rest, facing +z.
  const arms = findArms(body);

  return {
    body,
    height,
    reach,
    walk,
    run,
    back,
    idle,
    aimed,
    jump,
    death,
    throw: thrown,
    scene,
    arms,
  };
}

/**
 * A clip that loops, made to loop on the spot: its hips end where they began, whichever way it
 * carried them (`stayInPlace`, on each axis). Played as recorded, a clip that walks across the
 * floor would carry her off from where the game has her, then jump her back at every loop. A
 * copy (clips are shared between games); `clip` itself when it has no hips to keep still.
 */
function inPlace(clip: THREE.AnimationClip, hips: string | null): THREE.AnimationClip {
  const track = clip.tracks.find((candidate) => candidate.name === `${hips}.position`);

  // Three numbers a key. A spline's keys carry their tangents as well: left as they are.
  if (!track || track.values.length !== track.times.length * 3) {
    return clip;
  }

  const times = Array.from(track.times);
  const values = Float32Array.from(track.values);
  for (const axis of [0, 1, 2]) {
    const along = times.map((_, key) => track.values[key * 3 + axis]);
    stayInPlace({ times, values: along }).forEach((value, key) => {
      values[key * 3 + axis] = value;
    });
  }

  const still = track.clone();
  still.values = values;
  const tracks = clip.tracks.map((candidate) => (candidate === track ? still : candidate));

  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

/**
 * A jump clip made to fit a jump the physics makes: when it leaves the ground and lands, read
 * from its hips (or guessed, with no hips to read), and a copy whose hips never rise above where
 * they stand, since the physics lifts her already. Its crouches stay.
 */
function groundJump(clip: THREE.AnimationClip, hips: string | null): JumpClip {
  const guess = { takeoff: clip.duration * 0.25, landing: clip.duration * 0.6 };
  const track = clip.tracks.find((candidate) => candidate.name === `${hips}.position`);

  if (!track) {
    return { clip, phases: { ...guess, duration: clip.duration } };
  }

  const times = Array.from(track.times);
  const heights = times.map((_, index) => track.values[index * 3 + 1]);
  const phases = jumpPhases({ times, heights }) ?? { ...guess, duration: clip.duration };

  const values = Float32Array.from(track.values);
  for (let index = 1; index < values.length; index += 3) {
    values[index] = Math.min(values[index], heights[0]);
  }
  const grounded = new THREE.VectorKeyframeTrack(
    track.name,
    Float32Array.from(track.times),
    values,
  );
  const tracks = clip.tracks.map((candidate) => (candidate === track ? grounded : candidate));

  return { clip: new THREE.AnimationClip(clip.name, clip.duration, tracks), phases };
}

/**
 * `clip` played backward, as a clip of its own (so it can play beside the original): every
 * track's keys in reverse order, at the time as far from the end as they were from the start.
 */
export function reverseClip(clip: THREE.AnimationClip): THREE.AnimationClip {
  const tracks = clip.tracks.map((track) => {
    const size = track.getValueSize();
    const count = track.times.length;
    const times = new Float32Array(count);
    const values = new Float32Array(track.values.length);

    for (let key = 0; key < count; key++) {
      const from = count - 1 - key;
      times[key] = clip.duration - track.times[from];
      values.set(track.values.subarray(from * size, (from + 1) * size), key * size);
    }

    const reversed = track.clone();
    reversed.times = times;
    reversed.values = values;
    return reversed;
  });

  return new THREE.AnimationClip(`${clip.name} (backward)`, clip.duration, tracks);
}

/**
 * Another copy of a fitted model's body, for one more character drawn with it: its own bones and
 * materials (so it can be posed, flashed and faded on its own), sharing the geometries and
 * textures. Give it to `createAnimator` to play the model's clips on it.
 */
export function cloneBody(model: FittedModel): THREE.Object3D {
  const body = cloneSkinned(model.body);
  // The originals, matched to the copies by walking both the same way.
  const originals: THREE.Mesh[] = [];
  model.body.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      originals.push(object);
    }
  });
  let index = 0;

  body.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.material = Array.isArray(object.material)
        ? object.material.map((material) => material.clone())
        : object.material.clone();
      // The model's own, shared by every copy: released with the model (`disposeObject`).
      object.customDepthMaterial = originals[index]?.customDepthMaterial;
      index += 1;
      letFade(object);
    }
  });

  return body;
}

/** The capsule with a visor that stands in for the model. */
function createStandIn(): THREE.Group {
  const character = new THREE.Group();
  const radius = PLAYER_SIZE.width / 2;
  const bodyLength = PLAYER_SIZE.height - radius * 2;

  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(radius, bodyLength, 8, 16),
    new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: 0.5 }),
  );
  body.position.y = PLAYER_SIZE.height / 2;
  body.castShadow = true;
  letFade(body);
  character.add(body);

  // A visor on the front, so you can see which way the character is facing.
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(radius * 1.4, 0.22, 0.2),
    new THREE.MeshStandardMaterial({
      color: '#22303c',
      roughness: 0.2,
      metalness: 0.4,
    }),
  );
  visor.position.set(0, PLAYER_SIZE.height - radius - 0.05, radius * 0.9);
  visor.castShadow = true;
  letFade(visor);
  character.add(visor);

  return character;
}

/** Release what `object` holds on the GPU: geometries, materials, their textures, skeletons. */
export function disposeObject(object: THREE.Object3D) {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      for (const material of [child.material].flat()) {
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) {
            value.dispose();
          }
        }
        material.dispose();
      }
      child.customDepthMaterial?.dispose();
    }
    if (child instanceof THREE.SkinnedMesh) {
      child.skeleton.dispose();
    }
  });
}

/**
 * Fade the character (0 invisible, 1 solid). Used when a wall pushes the camera right up behind
 * it, where a solid body would fill the screen. Its meshes are made to fade (`letFade`,
 * `engine/fade.ts`), so a fade makes no program in the middle of a game.
 */
export function setCharacterOpacity(character: THREE.Object3D, opacity: number) {
  character.visible = opacity > 0.01;

  character.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      for (const material of [object.material].flat()) {
        showOpacity(material, opacity);
      }
    }
  });
}

/**
 * Show how the player is doing: `hurt` (0 to 1) flashes the body red, `collapse` (0 to 1) squashes
 * it into the floor once down. Fading is separate (`setCharacterOpacity`).
 */
export function setCharacterCondition(character: THREE.Object3D, hurt: number, collapse: number) {
  character.scale.set(1 + collapse * 0.4, Math.max(0.05, 1 - collapse), 1 + collapse * 0.4);

  character.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      for (const material of [object.material].flat()) {
        if (material instanceof THREE.MeshStandardMaterial) {
          material.emissive.setRGB(hurt * 0.9, 0, 0);
        }
      }
    }
  });
}

/** How much of the way to her heading the character turns in a second. */
const TURN_FOLLOW = 0.9999;

/**
 * Turn the character toward `facing` (her heading, `PlayerState.facing`) a frame of `frameTime`
 * seconds on: smoothly, and the short way round.
 */
export function turnCharacter(character: THREE.Object3D, facing: number, frameTime: number) {
  // Turn smoothly, the short way round.
  const turn = Math.atan2(
    Math.sin(facing - character.rotation.y),
    Math.cos(facing - character.rotation.y),
  );
  character.rotation.y += turn * (1 - Math.pow(1 - TURN_FOLLOW, frameTime));
}
