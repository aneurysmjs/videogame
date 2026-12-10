import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { CharacterModel } from '@/modules/game/infra/characterModels';
import {
  type CharacterTuning,
  easeToward,
  gaitOf,
  type JumpPhases,
  jumpPhases,
  jumpShows,
  jumpTime,
  type Movement,
  pickClip,
  stayInPlace,
} from '@/modules/game/lib/character';
import type { Vec3 } from '@/modules/game/lib/level';
import { MOVEMENT, PLAYER_SIZE, type PlayerState } from '@/modules/game/lib/physics';

/** Seconds to blend from one clip to another, and to change a moving clip's pace. */
const BLEND = 0.15;
/**
 * How each clip is recognised by name, best first: a file of many clips (a Meshy "All Added"
 * download has Walking, Running, Groovy_Walk, Walk_Backward…) gives the plainest name the part.
 */
const CLIP_NAMES = {
  walk: [/^walk(ing)?$/i, /^(?!.*back).*walk/i],
  run: [/^run(ning)?$/i, /run|jog|sprint/i],
  back: [/^walk_?backwards?$/i, /walk.*back|back.*walk/i],
  idle: [/^idle$/i, /idle/i, /breath/i],
  jump: [/^jump(ing)?$/i, /jump|leap/i],
  death: [/^dead$/i, /^death$/i, /dead|death|dying/i],
} as const;

/** The clips that play on the ground, one at a time, blended as she changes from one to another. */
type GroundPart = Movement | 'idle';
const GROUND_PARTS: readonly GroundPart[] = ['idle', 'walk', 'run', 'back'];

/**
 * The player's body. Its origin (`root`) is at the feet, matching the physics' `position`, and it
 * faces +z so `rotation.y = facing` points it where it walks.
 */
export interface CharacterView {
  /** Placed, turned, faded and squashed by the game. */
  root: THREE.Group;
  /**
   * Once a frame: walk, run, back up, stand, jump or fall dead as the player moves and fares, at
   * the tuning's height and turn.
   */
  sync(args: {
    player: PlayerState;
    alive: boolean;
    frameTime: number;
    tuning: CharacterTuning;
  }): void;
  /** Whether going down plays a death clip, so the game needn't squash and fade the body. */
  hasDeath(): boolean;
  dispose(): void;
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
  /** The jump, its hips kept from rising (the physics lifts her), and when it leaves and lands. */
  jump: { clip: THREE.AnimationClip; phases: JumpPhases } | null;
  death: THREE.AnimationClip | null;
  /** What the clips animate (the mixer's root). */
  scene: THREE.Object3D;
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

/** A model's clips played as its character moves. */
export interface Animator {
  /**
   * Once a frame: walk, run, back up, stand, jump or fall dead as the character moves and fares.
   */
  sync(args: { motion: Motion; alive: boolean; frameTime: number; tuning: GaitTuning }): void;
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
  /** The ground's clips that the model has. */
  const ground: Partial<Record<GroundPart, THREE.AnimationAction>> = {};
  /** How much each of them shows, among the ground's clips (they add up to 1). */
  const weights: Record<GroundPart, number> = { idle: 1, walk: 0, run: 0, back: 0 };
  /** The jump against everything else on the ground (0 to 1). */
  let jumpWeight = 0;
  /** The death against everything else (0 to 1). */
  let deathWeight = 0;
  /** Seconds since it last came down: 0 in the air, never jumped is forever. */
  let sinceLanding = Number.POSITIVE_INFINITY;
  let wasAlive = true;

  for (const part of GROUND_PARTS) {
    const clip = model[part];
    if (clip) {
      ground[part] = mixer.clipAction(clip).setEffectiveWeight(0).play();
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
    sync({ motion, alive, frameTime, tuning }) {
      const cycle = (part: Movement) => ground[part]?.getClip().duration ?? null;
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

      if (death) {
        if (wasAlive && !alive) {
          death.reset().play();
        }
        deathWeight = ease(deathWeight, alive ? 0 : 1);
        death.setEffectiveWeight(deathWeight);
      }
      wasAlive = alive;

      if (jump && model.jump) {
        const shown = { phases: model.jump.phases, air: gait.air, sinceLanding };
        jumpWeight = ease(jumpWeight, jumpShows({ ...shown, moving: gait.moving !== null }));
        jump.time = jumpTime(shown);
        jump.setEffectiveWeight(jumpWeight * (1 - deathWeight));
      }

      // One ground clip at a time; one the model lacks is played by the walk.
      const wanted = gait.moving ?? 'idle';
      const showing = ground[wanted] ? wanted : 'walk';
      const moving = ground[showing];
      if (moving && showing !== 'idle') {
        moving.timeScale = ease(moving.timeScale, gait.rate);
      }
      for (const part of GROUND_PARTS) {
        weights[part] = ease(weights[part], part === showing ? 1 : 0);
        ground[part]?.setEffectiveWeight(weights[part] * (1 - jumpWeight) * (1 - deathWeight));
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

/**
 * Show `playerModel` (a .glb with its animations, such as one from Meshy.ai) as the player:
 * walking, running or backing up while they move, standing while they don't, jumping in the air
 * and falling dead when down. Until it has loaded, and for good if there is none or it fails to
 * load, the player is drawn as a capsule.
 */
export function createCharacterView(playerModel: CharacterModel | null): CharacterView {
  const root = new THREE.Group();
  const standIn = createStandIn();
  root.add(standIn);

  let model: FittedModel | null = null;
  let animator: Animator | null = null;
  let disposed = false;

  if (playerModel !== null) {
    loadModel(playerModel)
      .then((gltf) => {
        if (disposed) {
          disposeObject(gltf.scene);
          return;
        }

        model = fitModel(gltf);
        root.remove(standIn);
        disposeObject(standIn);
        root.add(model.body);
        animator = createAnimator(model, model.body);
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

    sync({ player, alive, frameTime, tuning }) {
      if (!model || !animator) {
        return;
      }

      model.body.scale.setScalar(tuning.height / model.height);
      model.body.rotation.y = THREE.MathUtils.degToRad(tuning.turn);
      animator.sync({ motion: player, alive, frameTime, tuning });
    },

    hasDeath() {
      return animator?.hasDeath() ?? false;
    },

    dispose() {
      disposed = true;
      animator?.dispose();
      disposeObject(root);
    },
  };
}

/** Load the model and its clips. */
export async function loadModel({
  url,
}: CharacterModel): Promise<{ scene: THREE.Object3D; animations: THREE.AnimationClip[] }> {
  const { scene, animations } = await new GLTFLoader().loadAsync(url);
  return { scene, animations };
}

/**
 * Make a loaded model ready to be the player: feet at the origin, centred over it, every part
 * casting shadows and able to fade (materials made `transparent` now, so fading later needs no
 * shader recompile), and its clips picked out by name (`CLIP_NAMES`). With no walk, the run walks
 * too, or failing that the first clip that has no other part; with no walk backward, the walk
 * plays backward. The clips that loop (walk, run, walk backward, idle) are kept on the spot
 * (`inPlace`): the game moves her, not the clip.
 */
export function fitModel({
  scene,
  animations,
}: {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
}): FittedModel {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const height = size.y > 0 ? size.y : PLAYER_SIZE.height;

  scene.position.x -= center.x;
  scene.position.y -= box.min.y;
  scene.position.z -= center.z;

  let hips: THREE.Bone | null = null;
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      for (const material of [object.material].flat()) {
        material.transparent = true;
      }
    }
    // A skinned mesh's bounds are those of its rest pose: a stride can reach past them.
    if (object instanceof THREE.SkinnedMesh) {
      object.frustumCulled = false;
    }
    // The root of the skeleton: the bone a clip moves the whole body by.
    if (object instanceof THREE.Bone && !(object.parent instanceof THREE.Bone)) {
      hips ??= object;
    }
  });

  const body = new THREE.Group();
  body.add(scene);

  const named = (part: keyof typeof CLIP_NAMES) => {
    const index = pickClip(
      animations.map((clip) => clip.name),
      CLIP_NAMES[part],
    );
    return index === null ? null : animations[index];
  };
  const runClip = named('run');
  const backClip = named('back');
  const idleClip = named('idle');
  const jumpClip = named('jump');
  const death = named('death');
  const others = [runClip, backClip, idleClip, jumpClip, death];
  const walkClip =
    named('walk') ?? runClip ?? animations.find((clip) => !others.includes(clip)) ?? null;

  const root = (hips as THREE.Bone | null)?.name ?? null;
  const looping = (clip: THREE.AnimationClip | null) => clip && inPlace(clip, root);
  const run = looping(runClip);
  const walk = walkClip === runClip ? run : looping(walkClip);
  const back = looping(backClip) ?? (walk && reverseClip(walk));
  const idle = looping(idleClip);
  const jump = jumpClip && groundJump(jumpClip, root);
  const reach = Math.max(size.x, size.z) / 2 / height;

  return { body, height, reach, walk, run, back, idle, jump, death, scene };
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
function groundJump(
  clip: THREE.AnimationClip,
  hips: string | null,
): { clip: THREE.AnimationClip; phases: JumpPhases } {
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

  body.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.material = Array.isArray(object.material)
        ? object.material.map((material) => material.clone())
        : object.material.clone();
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
    new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: 0.5, transparent: true }),
  );
  body.position.y = PLAYER_SIZE.height / 2;
  body.castShadow = true;
  character.add(body);

  // A visor on the front, so you can see which way the character is facing.
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(radius * 1.4, 0.22, 0.2),
    new THREE.MeshStandardMaterial({
      color: '#22303c',
      roughness: 0.2,
      metalness: 0.4,
      transparent: true,
    }),
  );
  visor.position.set(0, PLAYER_SIZE.height - radius - 0.05, radius * 0.9);
  visor.castShadow = true;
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
    }
    if (child instanceof THREE.SkinnedMesh) {
      child.skeleton.dispose();
    }
  });
}

/**
 * Fade the character (0 invisible, 1 solid). Used when a wall pushes the camera right up behind
 * it, where a solid body would fill the screen. Materials are created `transparent`, so changing
 * opacity needs no shader recompile.
 */
export function setCharacterOpacity(character: THREE.Object3D, opacity: number) {
  character.visible = opacity > 0.01;

  character.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      for (const material of [object.material].flat()) {
        material.opacity = opacity;
        // A faded body shouldn't hide what is behind it from the depth buffer.
        material.depthWrite = opacity >= 1;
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
