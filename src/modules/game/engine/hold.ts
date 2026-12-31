import * as THREE from 'three';
import type { PropShape } from '@/modules/game/engine/props';
import { createMuzzleFlash, createWeapon, type WeaponView } from '@/modules/game/engine/weapon';
import { type ArmBone, bendArm, isArmBone } from '@/modules/game/lib/arm';
import type { Vec3 } from '@/modules/game/lib/level';
import { kickedPose, kickOf, NO_KICK, type RecoilTuning } from '@/modules/game/lib/recoil';
import {
  carryWeapon,
  easePose,
  type Hold,
  holdWeapon,
  reloadPose,
  type Stance,
  stowPose,
  WEAPON,
  type WeaponDesign,
  type WeaponPoints,
  type WeaponPose,
} from '@/modules/game/lib/weapon';

/**
 * A character armed: its weapon drawn where the rules have it (`lib/weapon.ts`), and its model
 * made to hold it. The clips know nothing of a weapon (their arms swing), so every frame, after
 * they have played, the arms are bent again to put the right hand on the grip and the left on the
 * handguard (`lib/arm.ts` says where each elbow goes; this turns the bones). The weapon itself is
 * always in the right hand: when the arms are let go (the holder is down), it falls with it.
 *
 * Everything here is worked out in the holder's own frame: its `root`, feet at the origin and
 * facing +z, so its right is -x.
 */

/** The three bones of an arm, by what they are called in the model. */
interface ArmNames {
  upper: string;
  fore: string;
  hand: string;
}

/**
 * How a bone lies at rest, as the turn from the frame it is posed by to its own: in that frame z
 * runs along the bone (toward the hand, or the fingers) and y is the side that faces forward at
 * rest: the inside of the elbow, the thumb's side of the forearm and the hand.
 */
interface ArmFrames {
  upper: THREE.Quaternion;
  fore: THREE.Quaternion;
  hand: THREE.Quaternion;
}

/** One arm of a model, as found in its skeleton at rest. */
interface Arm {
  names: ArmNames;
  frames: ArmFrames;
  /**
   * How long its hand is, from the wrist to the fingertips, in the hand bone's own units. 0 for a
   * hand no mesh goes with.
   */
  span: number;
}

/** A model's arms as found in its skeleton at rest (`findArms`): the same for every copy of it. */
export interface Arms {
  right: Arm;
  left: Arm;
}

/** How a hand lies on a weapon. */
const HAND = {
  /** A hand's length in metres, wrist to fingertips, for one with no mesh to measure. */
  span: 0.18,
  /** From the bone out to the palm's skin, and half a finger's thickness: shares of its length. */
  depth: 0.12,
  finger: 0.045,
  /** How far the right hand's fingers point down from the barrel, along the grip (radians). */
  gripTilt: 0.5,
  /** The left hand under the handguard: how far its fingers point forward from straight across. */
  across: 0.75,
  /** How much of the hand's turn the forearm takes (the rest twists at the wrist). */
  twist: 0.6,
} as const;

/** Where the elbows point: down and out, the right one a little back. */
const POLES = {
  right: new THREE.Vector3(-0.55, -0.8, -0.25),
  left: new THREE.Vector3(0.6, -0.75, -0.1),
} as const;

/** Where the breech is, of the way from the grip to the handguard: where a reload is loaded. */
const BREECH = 0.3;

const FORWARD = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);

/** The turn that takes x, y, z to three directions square to each other: `z`, and `y` as near as it can be. */
function frameOf(z: THREE.Vector3, y: THREE.Vector3): THREE.Quaternion {
  const along = z.clone().normalize();
  const side = y.clone().addScaledVector(along, -y.dot(along));

  if (side.lengthSq() < 1e-8) {
    // `y` runs along `z`: any side will do.
    side.set(0, 1, 0).addScaledVector(along, -along.y);
    if (side.lengthSq() < 1e-8) {
      side.set(1, 0, 0);
    }
  }
  side.normalize();

  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(side, along), side, along),
  );
}

/**
 * Find a model's arms and how they lie at rest. Call it on the model as it was loaded (in its
 * rest pose, a T or an A), facing +z, before anything moves it. `null` for a model without the
 * six bones: it is not posed, and carries its weapon like a stand-in.
 */
export function findArms(model: THREE.Object3D): Arms | null {
  model.updateMatrixWorld(true);
  const bones: THREE.Bone[] = [];
  model.traverse((object) => {
    if (object instanceof THREE.Bone) {
      bones.push(object);
    }
  });

  const meshes: THREE.SkinnedMesh[] = [];
  model.traverse((object) => {
    if (object instanceof THREE.SkinnedMesh) {
      meshes.push(object);
    }
  });

  const arm = (side: 'Left' | 'Right'): Arm | null => {
    const find = (part: ArmBone) => bones.find((bone) => isArmBone(bone.name, part, side));
    const upper = find('upper');
    const fore = find('fore');
    const hand = find('hand');

    if (!upper || !fore || !hand) {
      return null;
    }

    const place = (bone: THREE.Bone) => bone.getWorldPosition(new THREE.Vector3());
    const rest = (bone: THREE.Bone, along: THREE.Vector3) =>
      bone.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(frameOf(along, FORWARD));
    const upperArm = place(fore).sub(place(upper));
    const forearm = place(hand).sub(place(fore));

    const names = { upper: upper.name, fore: fore.name, hand: hand.name };
    const frames = {
      upper: rest(upper, upperArm),
      fore: rest(fore, forearm),
      // The hand has no bone after it: it goes on the way the forearm goes.
      hand: rest(hand, forearm),
    };
    const span = meshes
      .flatMap((mesh) => handOf(mesh, { names, frames }))
      .reduce((longest, { at }) => Math.max(longest, at.z), 0);

    return { names, frames, span };
  };

  const right = arm('Right');
  const left = arm('Left');

  return right && left ? { right, left } : null;
}

/**
 * How the fingers are closed (`closeHands`): each joint's place along the hand (a share of its
 * length, from the wrist to the fingertips) and how far it bends (radians), and how much of the
 * hand's length a bend is spread over, so the skin folds instead of tearing. Together they make a
 * hook that goes round a grip: square at the knuckles, across its front, and back along its far
 * side.
 */
const FINGERS = {
  joints: [
    { at: 0.5, bend: 1.35 },
    { at: 0.7, bend: 0.65 },
    { at: 0.86, bend: 0.9 },
  ],
  spread: 0.06,
} as const;

/** 0 up to `edge`, 1 from `edge + width`, easing between. */
function ramp(value: number, edge: number, width: number): number {
  const t = Math.max(0, Math.min(1, (value - edge) / width));

  return t * t * (3 - 2 * t);
}

/** From `mesh`'s own frame to the one `arm`'s hand is posed by (z along the fingers), at rest. */
function toHandFrame(mesh: THREE.SkinnedMesh, bone: number, arm: Pick<Arm, 'frames'>) {
  return new THREE.Matrix4()
    .makeRotationFromQuaternion(arm.frames.hand.clone().invert())
    .multiply(mesh.skeleton.boneInverses[bone])
    .multiply(mesh.bindMatrix);
}

/** A vertex of a hand, and where it is in the hand's frame. */
interface HandVertex {
  vertex: number;
  at: THREE.Vector3;
}

/** The vertices of `mesh` that go with `arm`'s hand, and where each is in the hand's frame. */
function handOf(mesh: THREE.SkinnedMesh, arm: Pick<Arm, 'names' | 'frames'>): HandVertex[] {
  const bone = mesh.skeleton.bones.findIndex((candidate) => candidate.name === arm.names.hand);
  const position = mesh.geometry.getAttribute('position');
  const skinIndex = mesh.geometry.getAttribute('skinIndex');
  const skinWeight = mesh.geometry.getAttribute('skinWeight');
  const hand: HandVertex[] = [];

  if (bone === -1 || !position || !skinIndex || !skinWeight) {
    return hand;
  }

  const toHand = toHandFrame(mesh, bone, arm);
  for (let vertex = 0; vertex < position.count; vertex++) {
    let weight = 0;
    for (let slot = 0; slot < 4; slot++) {
      if (skinIndex.getComponent(vertex, slot) === bone) {
        weight += skinWeight.getComponent(vertex, slot);
      }
    }
    if (weight > 0.5) {
      hand.push({
        vertex,
        at: new THREE.Vector3().fromBufferAttribute(position, vertex).applyMatrix4(toHand),
      });
    }
  }

  return hand;
}

/**
 * Close a model's hands round a grip, for good: these models have a hand bone but none for the
 * fingers, which are modelled open, so nothing could curl them while the game runs. This bends
 * the fingers in the mesh itself: every vertex that goes with a hand bone and lies past the
 * knuckles is turned about each joint it is beyond, toward the palm. Call it once on the model as
 * it was loaded (its geometry is shared by every copy), with the arms `findArms` found in it: a
 * model with none is left as it is.
 */
export function closeHands(model: THREE.Object3D, arms: Arms | null) {
  if (!arms) {
    return;
  }

  model.updateMatrixWorld(true);
  model.traverse((object) => {
    if (!(object instanceof THREE.SkinnedMesh)) {
      return;
    }

    for (const side of ['right', 'left'] as const) {
      closeHand(object, { arm: arms[side], toward: side === 'right' ? 1 : -1 });
    }
  });
}

interface CloseHandParams {
  arm: Arm;
  toward: 1 | -1;
}

/** Close one hand of `mesh`. In the frame a hand is posed by, the palm faces `toward` x. */
function closeHand(mesh: THREE.SkinnedMesh, { arm, toward }: CloseHandParams) {
  const hand = handOf(mesh, arm);
  const length = arm.span;

  if (hand.length === 0 || length <= 0) {
    return;
  }

  const bone = mesh.skeleton.bones.findIndex((candidate) => candidate.name === arm.names.hand);
  const fromHand = toHandFrame(mesh, bone, arm).invert();
  const toHand = fromHand.clone().invert();
  const position = mesh.geometry.getAttribute('position');
  const normal = mesh.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const point = new THREE.Vector3();
  const facing = new THREE.Vector3();
  const origin = new THREE.Vector3();

  /** Turn `v` about the line along y through `pivot`, by `angle`: z toward x. */
  const turn = (v: THREE.Vector3, pivot: THREE.Vector3, angle: number) => {
    const x = v.x - pivot.x;
    const z = v.z - pivot.z;
    v.x = pivot.x + x * Math.cos(angle) + z * Math.sin(angle);
    v.z = pivot.z - x * Math.sin(angle) + z * Math.cos(angle);
  };

  for (const { vertex, at } of hand) {
    const along = at.z;
    /** Where each joint has got to, once the ones before it have bent. */
    const pivots = FINGERS.joints.map((joint) => new THREE.Vector3(0, 0, joint.at * length));
    let turned = 0;

    FINGERS.joints.forEach((joint, index) => {
      const angle = toward * joint.bend * ramp(along, joint.at * length, FINGERS.spread * length);
      turn(at, pivots[index], angle);
      // The joints further out are carried round by this one, all the way.
      for (const later of pivots.slice(index + 1)) {
        turn(later, pivots[index], toward * joint.bend);
      }
      turned += angle;
    });

    if (turned === 0) {
      continue;
    }

    point.copy(at).applyMatrix4(fromHand);
    position.setXYZ(vertex, point.x, point.y, point.z);
    if (normal) {
      facing.fromBufferAttribute(normal, vertex).transformDirection(toHand);
      turn(facing, origin, turned);
      facing.transformDirection(fromHand);
      normal.setXYZ(vertex, facing.x, facing.y, facing.z);
    }
  }

  position.needsUpdate = true;
  if (normal) {
    normal.needsUpdate = true;
  }
  mesh.geometry.computeBoundingBox();
  mesh.geometry.computeBoundingSphere();
}

/** An arm's bones in one copy of the model. */
interface ArmBones {
  upper: THREE.Bone;
  fore: THREE.Bone;
  hand: THREE.Bone;
  frames: ArmFrames;
  span: number;
}

function bonesOf(body: THREE.Object3D, arm: Arm): ArmBones | null {
  const upper = body.getObjectByName(arm.names.upper);
  const fore = body.getObjectByName(arm.names.fore);
  const hand = body.getObjectByName(arm.names.hand);

  return upper instanceof THREE.Bone && fore instanceof THREE.Bone && hand instanceof THREE.Bone
    ? { upper, fore, hand, frames: arm.frames, span: arm.span }
    : null;
}

const plain = (v: THREE.Vector3): Vec3 => ({ x: v.x, y: v.y, z: v.z });
const vector = (v: Vec3) => new THREE.Vector3(v.x, v.y, v.z);

/** A weapon's turn when it points along `direction`, its top up. */
function turnOf(direction: Vec3): THREE.Quaternion {
  return frameOf(vector(direction), UP);
}

interface TurnBoneParams {
  parent: THREE.Quaternion;
  wanted: THREE.Quaternion;
  weight: number;
}

interface PoserBendParams {
  wrist: THREE.Vector3;
  hand: THREE.Quaternion;
  pole: THREE.Vector3;
  weight: number;
}

/**
 * Bends arms in one holder's frame. `begin` reads where the holder stands this frame; then each
 * `bend` turns an arm's three bones, `weight` of the way from where the clips left them (1: all
 * the way, the hand exactly as asked when it can be reached).
 */
function createPoser(root: THREE.Object3D) {
  const toRoot = new THREE.Matrix4();
  const matrix = new THREE.Matrix4();
  const scale = new THREE.Vector3();

  /** Where `object` is, how it is turned and how many times its own size, in the holder's frame. */
  function within(object: THREE.Object3D) {
    const position = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    matrix.multiplyMatrices(toRoot, object.matrixWorld).decompose(position, turn, scale);

    return { position, turn, size: scale.x };
  }

  /** Turn `bone` to `wanted` (in the holder's frame), under a parent turned `parent`. */
  function turnBone(
    bone: THREE.Bone,
    { parent, wanted, weight }: TurnBoneParams,
  ): THREE.Quaternion {
    bone.quaternion.slerp(parent.clone().invert().multiply(wanted), weight);

    return parent.clone().multiply(bone.quaternion);
  }

  return {
    begin() {
      root.updateMatrixWorld(true);
      toRoot.copy(root.matrixWorld).invert();
    },

    within,

    /**
     * Bend `arm` so its hand is at `wrist`, turned to `hand` (the frame a hand is posed by: z
     * along the fingers, y the thumb's side), its elbow toward `pole`.
     */
    bend(arm: ArmBones, { wrist, hand, pole, weight }: PoserBendParams) {
      const shoulder = within(arm.upper).position;
      const elbowNow = within(arm.fore).position;
      const bent = bendArm({
        shoulder: plain(shoulder),
        wrist: plain(wrist),
        upper: elbowNow.distanceTo(shoulder),
        lower: within(arm.hand).position.distanceTo(elbowNow),
        pole: plain(pole),
      });
      const upperArm = vector(bent.elbow).sub(shoulder);
      const forearm = vector(bent.wrist).sub(vector(bent.elbow));
      // The inside of the elbow faces the way the forearm folds.
      const upperTurn = frameOf(upperArm, forearm).multiply(arm.frames.upper.clone().invert());
      // The forearm's thumb side: as the elbow alone would leave it, turned part of the way to
      // where the hand has its thumb. The wrist twists the rest.
      const hinge = new THREE.Vector3().crossVectors(upperArm, forearm);
      const untwisted = new THREE.Vector3().crossVectors(hinge, forearm).normalize();
      const thumb = new THREE.Vector3(0, 1, 0).applyQuaternion(hand);
      const foreTurn = frameOf(forearm, untwisted.lerp(thumb, HAND.twist)).multiply(
        arm.frames.fore.clone().invert(),
      );
      const handTurn = hand.clone().multiply(arm.frames.hand.clone().invert());

      const parent = arm.upper.parent ? within(arm.upper.parent).turn : new THREE.Quaternion();
      const upperNow = turnBone(arm.upper, { parent, wanted: upperTurn, weight });
      const foreNow = turnBone(arm.fore, { parent: upperNow, wanted: foreTurn, weight });
      turnBone(arm.hand, { parent: foreNow, wanted: handTurn, weight });
      arm.upper.updateWorldMatrix(false, true);
    },
  };
}

export interface ArmamentSyncParams {
  stance: Stance;
  target: Vec3 | null;
  alive: boolean;
  frameTime: number;
  /**
   * How far the weapon has reloaded, 0 to 1 (`reloadShare`), or `null` while it is not: it is let
   * down, and the left hand goes back to load it (`reloadPose`). Never while aimed.
   */
  reloading?: number | null;
  /**
   * How far up it is in a switch (`lib/inventory.ts`): 1 up, 0 away, its muzzle down at the side
   * (`stowPose`). Drawn over the pose, never kept in it.
   */
  up?: number;
  /** Nothing of it is drawn: a grenade that has left the hand. Not, unless told. */
  gone?: boolean;
  /**
   * How much the clips have the arms, 0 (held to the weapon) to 1 (theirs): a grenade thrown stays
   * in the right hand, wherever the throw takes it. None, unless told.
   */
  free?: number;
}

/** A character's weapon, and its arms on it. */
export interface Armament {
  /** What the weapon is drawn with, to fade with its holder. */
  materials: THREE.Material[];
  /** Its parts, for the laser to cut (`WeaponView.meshes`). */
  meshes: THREE.Mesh[];
  /** What of it is drawn, and casts a shadow (`WeaponView.drawn`). */
  drawn: THREE.Mesh[];
  /** What a cut piece of each mesh keeps as its surface, where the weapon has one (a model's). */
  surfaces: Map<THREE.Mesh, THREE.Material>;
  /**
   * Once a frame, after the holder has been placed and its clips have played: carry the weapon
   * as `stance` says, or aim it at `target` (a point in the scene; `null` aims level ahead).
   * `alive: false` lets the arms go, back to what the clips do with them.
   */
  sync(frame: ArmamentSyncParams): void;
  /** A shot has just left the muzzle: flash, and kick as `recoil` says (none: it does not). */
  fire(recoil?: RecoilTuning | null): void;
  /** Where the muzzle is drawn, in the scene. */
  muzzle(): Vec3;
  /**
   * Where the weapon's three points are drawn, in the scene: the middle of its grip (the right
   * hand's), of its handguard (the left's), and its muzzle.
   */
  points(): Record<keyof WeaponPoints, Vec3>;
  dispose(): void;
}

export interface CreateArmamentParams {
  root: THREE.Object3D;
  /** Where the weapon is held (from the holder's definition): where the rules fire from. */
  hold: Hold;
  /** What it looks like. */
  design: WeaponDesign;
  /** Its model, once loaded (`createWeaponShapes`); none: drawn from `design`. */
  shape?: PropShape | null;
  body?: THREE.Object3D | null;
  arms?: Arms | null;
  swings?: boolean;
}

/**
 * Arm the character drawn under `root` (its feet at `root`'s origin, facing its +z) with a weapon
 * like `design`, held as `hold` says.
 * With its model (`body`, a copy of it, and the `arms` found in it), the model holds the weapon
 * in both hands. Without (a stand-in, or a model with no arms to find), the weapon is simply
 * drawn where it is held. `swings` is for the player, whose weapon comes round with the aim
 * (`holdWeapon`).
 */
export function createArmament({
  root,
  hold,
  design,
  shape = null,
  body = null,
  arms = null,
  swings = false,
}: CreateArmamentParams): Armament {
  const right = body && arms ? bonesOf(body, arms.right) : null;
  const left = body && arms ? bonesOf(body, arms.left) : null;
  const weapon = createWeapon(design, hold.length, shape);
  const flash = createMuzzleFlash(design.accent, 0.16 * design.bulk);
  const poser = createPoser(root);

  root.add(weapon.group);
  weapon.group.add(flash.object);
  flash.object.position.set(0, 0.01 * design.bulk, hold.length);

  // The right hand on the grip: its fingers along the weapon and down the grip, its thumb up, so
  // its palm is on the weapon's right side. From the frame a hand is posed by to the weapon's.
  const inHand = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(1, 0, 0),
    -HAND.gripTilt,
  );
  // The left hand under the handguard, its palm up: its fingers across and a little forward, to
  // come up the weapon's right side, its thumb forward on the left.
  const onGuard = frameOf(
    new THREE.Vector3(-Math.cos(HAND.across), 0, Math.sin(HAND.across)),
    new THREE.Vector3(Math.sin(HAND.across), 0, Math.cos(HAND.across)),
  );

  /** A hand's length in the holder's frame, as it is drawn now (the model's height can change). */
  const spanOf = (arm: ArmBones) =>
    arm.span > 0 ? arm.span * poser.within(arm.hand).size : HAND.span;
  /**
   * Where the weapon's held end is from the right wrist, in that hand's frame: the grip against
   * the palm and behind the knuckles, so the fingers close round its front.
   */
  const fromWrist = (view: WeaponView, span: number) =>
    new THREE.Vector3(
      HAND.depth * span + view.gripWidth,
      0,
      (FINGERS.joints[0].at - HAND.finger) * span - view.gripDepth,
    ).sub(vector(view.grip).applyQuaternion(inHand));
  /** Where the middle of the handguard is from the left wrist, in that hand's frame: on its palm. */
  const fromLeftWrist = (view: WeaponView, span: number) =>
    new THREE.Vector3(
      -(HAND.depth * span + view.supportHeight),
      0,
      (FINGERS.joints[0].at - HAND.finger) * span - view.supportWidth,
    );

  /** How the weapon is held now, easing toward how it should be; `null` until the first frame. */
  let pose: WeaponPose | null = null;
  /** How much the arms are held to the weapon (1) or left to the clips (0). */
  let grasp = 1;
  /** How the last shot kicks, and the seconds since it, on the frame time. */
  let recoil: RecoilTuning | null = null;
  let sinceShot = 0;
  const muzzle = new THREE.Vector3();

  return {
    materials: weapon.materials,
    meshes: weapon.meshes,
    drawn: weapon.drawn,
    surfaces: weapon.surfaces,

    sync({ stance, target, alive, frameTime, reloading = null, up = 1, gone = false, free = 0 }) {
      weapon.group.visible = !gone;
      poser.begin();
      const aim = target && root.worldToLocal(vector(target));
      const reload = reloadPose(stance === 'aimed' ? null : reloading);
      const held = holdWeapon({ hold, stance, target: aim && plain(aim), swings });
      const wanted =
        reload.lowered > 0
          ? easePose(held, carryWeapon(hold, WEAPON.reloading), reload.lowered)
          : held;
      const seconds = stance === 'aimed' ? WEAPON.raise : WEAPON.lower;
      pose = pose ? easePose(pose, wanted, 1 - Math.exp(-frameTime / seconds)) : wanted;
      grasp += ((alive ? 1 : 0) - grasp) * (1 - Math.exp(-frameTime / WEAPON.release));
      const gripping = grasp * (1 - free);
      sinceShot += frameTime;
      // A switch and the kick are drawn over the pose, never kept in it: once both have settled,
      // the weapon is where the rules have it.
      const shown = kickedPose(
        stowPose(pose, { hold, up }),
        recoil ? kickOf(recoil, sinceShot) : NO_KICK,
      );

      if (right && left) {
        const turn = turnOf(shown.direction);
        const gripped = fromWrist(weapon, spanOf(right));

        if (gripping > 0.001) {
          const hand = turn.clone().multiply(inHand.clone().invert());
          poser.bend(right, {
            wrist: vector(shown.pivot).sub(gripped.clone().applyQuaternion(hand)),
            hand,
            pole: POLES.right,
            weight: gripping,
          });
        }

        // The weapon is in the right hand, wherever that got to.
        const wrist = poser.within(right.hand);
        const palm = wrist.turn.multiply(right.frames.hand);
        weapon.group.quaternion.copy(palm).multiply(inHand);
        weapon.group.position.copy(wrist.position).add(gripped.applyQuaternion(palm));

        if (gripping > 0.001) {
          const leftHand = weapon.group.quaternion.clone().multiply(onGuard);
          // Under the handguard; reloading, back under the breech, just ahead of the grip.
          const breech = vector(weapon.grip).lerp(vector(weapon.support), BREECH);
          breech.x = weapon.support.x;
          breech.y = weapon.support.y;
          const guard = vector(weapon.support)
            .lerp(breech, reload.loading)
            .applyQuaternion(weapon.group.quaternion)
            .add(weapon.group.position);
          poser.bend(left, {
            wrist: guard.sub(fromLeftWrist(weapon, spanOf(left)).applyQuaternion(leftHand)),
            hand: leftHand,
            pole: POLES.left,
            weight: gripping,
          });
        }
      } else {
        // Nobody's hands to put it in: it is simply where it is held.
        weapon.group.position.copy(vector(shown.pivot));
        weapon.group.quaternion.copy(turnOf(shown.direction));
      }

      flash.sync(frameTime);
    },

    fire(kick = null) {
      flash.fire();
      recoil = kick;
      sinceShot = 0;
    },

    muzzle() {
      root.updateMatrixWorld(true);

      return plain(weapon.group.localToWorld(muzzle.set(0, 0, hold.length)));
    },

    points() {
      root.updateMatrixWorld(true);
      const at = (point: Vec3) => plain(weapon.group.localToWorld(vector(point)));

      return {
        grip: at(weapon.grip),
        support: at(weapon.support),
        muzzle: at({ x: 0, y: 0, z: hold.length }),
      };
    },

    dispose() {
      root.remove(weapon.group);
      weapon.dispose();
      flash.dispose();
    },
  };
}
