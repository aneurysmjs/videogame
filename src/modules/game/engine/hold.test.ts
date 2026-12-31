import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { type Armament, closeHands, createArmament, findArms } from '@/modules/game/engine/hold';
import { type PropShape, propShape } from '@/modules/game/engine/props';
import { shippedTestWeapon } from '@/modules/game/infra/testModel';
import { TEST_RECOIL, TEST_WIELDERS } from '@/modules/game/lib/fixtures';
import type { Vec3 } from '@/modules/game/lib/level';
import { holdWeapon, muzzleOf, type Stance } from '@/modules/game/lib/weapon';

/** Who holds a weapon, by name in the test content (`TEST_WIELDERS`). */
type Wielder = string;

/** How long the model's hands are, and where its arms' joints are from one to the next. */
const HAND = 0.18;
const UPPER = 0.3;
const LOWER = 0.28;
const SHOULDER = { x: 0.2, y: 1.4 };

interface SkinParams {
  size: [number, number, number];
  at: [number, number, number];
}

/** A box of skin that goes with one bone, cut into slices along x so it can fold. */
function skin({ size, at }: SkinParams, bone: number): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(...size, 12, 1, 1).translate(...at);
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute(
    'skinIndex',
    new THREE.Uint16BufferAttribute(Array.from({ length: count }, () => [bone, 0, 0, 0]).flat(), 4),
  );
  geometry.setAttribute(
    'skinWeight',
    new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4),
  );

  return geometry;
}

interface TModelParams {
  arms?: boolean;
}

/**
 * A model standing in a T, facing +z, as one from Mixamo or Meshy.ai comes: hips, and on each
 * side an upper arm, a forearm and a hand with a flat hand of skin on it (its right is -x).
 * Without `arms`, the hips alone.
 */
function tModel({ arms = true }: TModelParams = {}): THREE.Group {
  const hips = new THREE.Bone();
  hips.name = 'mixamorigHips';
  hips.position.set(0, 1, 0);
  const bones = [hips];
  const scene = new THREE.Group();
  scene.add(hips);
  const skins = [skin({ size: [0.3, 1.6, 0.2], at: [0, 0.8, 0] }, 0)];

  for (const [side, out] of arms
    ? ([
        ['Right', -1],
        ['Left', 1],
      ] as const)
    : []) {
    const upper = new THREE.Bone();
    upper.name = `mixamorig${side}Arm`;
    upper.position.set(out * SHOULDER.x, SHOULDER.y - 1, 0);
    const fore = new THREE.Bone();
    fore.name = `mixamorig${side}ForeArm`;
    fore.position.set(out * UPPER, 0, 0);
    const hand = new THREE.Bone();
    hand.name = `mixamorig${side}Hand`;
    hand.position.set(out * LOWER, 0, 0);
    hips.add(upper);
    upper.add(fore);
    fore.add(hand);
    bones.push(upper, fore, hand);

    const wrist = out * (SHOULDER.x + UPPER + LOWER);
    skins.push(
      skin(
        { size: [HAND, 0.03, 0.08], at: [wrist + (out * HAND) / 2, SHOULDER.y, 0] },
        bones.length - 1,
      ),
    );
  }

  scene.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  for (const geometry of skins) {
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
    scene.add(mesh);
    mesh.bind(skeleton);
  }

  return scene;
}

const bone = (body: THREE.Object3D, name: string) => body.getObjectByName(name) as THREE.Bone;
const placeOf = (object: THREE.Object3D) => object.getWorldPosition(new THREE.Vector3());
const vector = (v: Vec3) => new THREE.Vector3(v.x, v.y, v.z);

/** The skin of one hand: the mesh whose every vertex goes with that hand's bone. */
function handSkin(body: THREE.Object3D, name: string): THREE.BufferGeometry {
  let found: THREE.BufferGeometry | null = null;
  body.traverse((object) => {
    if (
      object instanceof THREE.SkinnedMesh &&
      object.skeleton.bones[object.geometry.getAttribute('skinIndex').getX(0)].name === name
    ) {
      found = object.geometry;
    }
  });

  return found as unknown as THREE.BufferGeometry;
}

interface ArmedParams {
  model?: boolean;
  swings?: boolean;
  /** The weapon's model; none: drawn from its look. */
  shape?: PropShape | null;
}

/** A holder under a root of its own, armed, with the arms found in it. */
function armed(wielder: Wielder, { model = true, swings = false, shape = null }: ArmedParams = {}) {
  const root = new THREE.Group();
  const body = model ? tModel() : null;
  const arms = body && findArms(body);
  if (body) {
    root.add(body);
  }
  const { hold, design } = TEST_WIELDERS[wielder];
  const armament = createArmament({ root, hold, design, shape, body, arms, swings });
  /** How the bones lie before anything holds them: what a clip would put back every frame. */
  const rest = new Map<THREE.Bone, THREE.Quaternion>();
  body?.traverse((object) => {
    if (object instanceof THREE.Bone) {
      rest.set(object, object.quaternion.clone());
    }
  });

  return { root, body, armament, rest, swings, wielder };
}

interface SettleHolder {
  armament: Armament;
  rest: Map<THREE.Bone, THREE.Quaternion>;
}

interface SettleParams {
  stance?: Stance;
  target?: Vec3 | null;
  alive?: boolean;
  /** How far it has reloaded (`reloadShare`): not reloading, unless given. */
  reloading?: number | null;
  /** How long each frame is. */
  frameTime?: number;
  /** How many frames. */
  frames?: number;
}

/** Long enough for a weapon to come all the way up, or down: the clip plays, then the hold. */
function settle(
  { armament, rest }: SettleHolder,
  {
    stance = 'aimed',
    target = null,
    alive = true,
    reloading = null,
    frameTime = 0.1,
    frames = 80,
  }: SettleParams,
) {
  for (let frame = 0; frame < frames; frame++) {
    for (const [part, turn] of rest) {
      part.quaternion.copy(turn);
    }
    armament.sync({ stance, target, alive, frameTime, reloading });
  }
}

interface WantedMuzzleHolder {
  root: THREE.Object3D;
  wielder: Wielder;
  swings: boolean;
}

interface WantedMuzzleParams {
  stance?: Stance;
  target?: Vec3 | null;
}

/** Where the rules have the muzzle of a weapon held like that, in the scene. */
function wantedMuzzle(
  { root, wielder, swings }: WantedMuzzleHolder,
  { stance = 'aimed', target = null }: WantedMuzzleParams,
): THREE.Vector3 {
  root.updateMatrixWorld(true);
  const local = target && root.worldToLocal(vector(target));
  const { hold } = TEST_WIELDERS[wielder];
  const pose = holdWeapon({
    hold,
    stance,
    target: local && { x: local.x, y: local.y, z: local.z },
    swings,
  });

  return root.localToWorld(vector(muzzleOf(pose, hold)));
}

describe('findArms', () => {
  it('finds both arms by the names of their bones, and measures the hands', () => {
    const arms = findArms(tModel());

    expect(arms?.right.names).toEqual({
      upper: 'mixamorigRightArm',
      fore: 'mixamorigRightForeArm',
      hand: 'mixamorigRightHand',
    });
    expect(arms?.left.names.hand).toBe('mixamorigLeftHand');
    expect(arms?.right.span).toBeCloseTo(HAND);
    expect(arms?.left.span).toBeCloseTo(HAND);
  });

  it('finds none in a model without them', () => {
    expect(findArms(tModel({ arms: false }))).toBeNull();
  });
});

describe('closeHands', () => {
  it.each([
    ['Right', -1],
    ['Left', 1],
  ] as const)('curls the %s fingers in under the palm, which stays as it was', (side, out) => {
    const body = tModel();
    const geometry = handSkin(body, `mixamorig${side}Hand`);
    const before = geometry.getAttribute('position').clone();
    const arms = findArms(body);

    closeHands(body, arms!);

    const after = geometry.getAttribute('position');
    const wrist = out * (SHOULDER.x + UPPER + LOWER);
    /** Each vertex: how far along the hand it was, and is now, and how far it moved. */
    const vertices = Array.from({ length: after.count }, (_, vertex) => ({
      was: (before.getX(vertex) - wrist) * out,
      along: (after.getX(vertex) - wrist) * out,
      y: after.getY(vertex),
      moved: Math.hypot(
        after.getX(vertex) - before.getX(vertex),
        after.getY(vertex) - before.getY(vertex),
      ),
      aside: Math.abs(after.getZ(vertex) - before.getZ(vertex)),
    }));
    const palm = vertices.filter(({ was }) => was < HAND * 0.45);
    const tips = vertices.filter(({ was }) => was > HAND * 0.99);

    expect(palm.length).toBeGreaterThan(8);
    expect(tips.length).toBeGreaterThan(3);
    // The palm: not moved at all.
    expect(Math.max(...palm.map(({ moved }) => moved))).toBeLessThan(1e-6);
    // The fingertips: down past the palm (in a T it faces the floor), and back under it.
    expect(Math.max(...tips.map(({ y }) => y))).toBeLessThan(SHOULDER.y - 0.03);
    expect(Math.max(...tips.map(({ along }) => along))).toBeLessThan(HAND * 0.85);
    // Nothing is thrown about: a finger bends one way, and is no longer than it was.
    expect(Math.max(...vertices.map(({ aside }) => aside))).toBeLessThan(1e-6);
    expect(Math.max(...vertices.map(({ along }) => along))).toBeLessThan(HAND * 1.01);
    // A hook deep enough to go round a grip.
    const depth = SHOULDER.y - Math.min(...vertices.map(({ y }) => y));
    expect(depth).toBeGreaterThan(0.04);
    expect(depth).toBeLessThan(HAND * 0.5);
  });

  it('leaves a model with no arms as it is', () => {
    const body = tModel({ arms: false });

    expect(() => closeHands(body, findArms(body))).not.toThrow();
  });
});

describe('createArmament', () => {
  const TARGETS: [string, Vec3][] = [
    ['level ahead', { x: 0, y: 1.3, z: 10 }],
    ['up', { x: 1, y: 6, z: 8 }],
    ['down at the floor', { x: -1, y: 0, z: 4 }],
    ['off to the right', { x: -6, y: 1, z: 7 }],
    ['off to the left', { x: 6, y: 1, z: 7 }],
  ];

  it.each(TARGETS)('has the muzzle of a held weapon where the rules have it: %s', (_, target) => {
    for (const holder of [
      armed('player', { swings: true }),
      armed('launcher', { swings: true }),
      armed('enemyType1'),
      armed('enemyType2'),
      armed('brute'),
    ]) {
      settle(holder, { target });

      expect(
        vector(holder.armament.muzzle()).distanceTo(wantedMuzzle(holder, { target })),
      ).toBeLessThan(0.002);
      holder.armament.dispose();
    }
  });

  it("has a weapon model's far end where the rules have the muzzle, to the millimetre", async () => {
    const gltf = await new GLTFLoader().parseAsync((await shippedTestWeapon()).slice().buffer, '');
    const shape = propShape(gltf.scene) as PropShape;

    for (const [, target] of TARGETS) {
      for (const holder of [
        armed('player', { swings: true, shape }),
        armed('enemyType1', { shape }),
        armed('brute', { model: false, shape }),
      ]) {
        settle(holder, { target });
        // The middle of the barrel's end, as the model was laid: on its axis, at its far end.
        const [mesh] = holder.armament.meshes;
        const end = mesh.localToWorld(new THREE.Vector3(0, 0, shape.bounds.max.z));

        expect(end.distanceTo(wantedMuzzle(holder, { target }))).toBeLessThan(0.001);
        expect(end.distanceTo(vector(holder.armament.muzzle()))).toBeLessThan(0.001);
        holder.armament.dispose();
      }
    }
  });

  it('has both hands on the weapon', () => {
    const holder = armed('player', { swings: true });
    const target = { x: 0, y: 1.3, z: 10 };
    settle(holder, { target });

    const weapon = holder.armament.meshes[0].parent!;
    const { design } = TEST_WIELDERS.player;
    const grip = weapon.localToWorld(new THREE.Vector3(0, -0.075 * design.bulk, design.grip));
    const guard = weapon.localToWorld(new THREE.Vector3(0, 0, design.support));
    const right = placeOf(bone(holder.body!, 'mixamorigRightHand'));
    const left = placeOf(bone(holder.body!, 'mixamorigLeftHand'));

    // Each wrist is a palm away from what its hand is closed round; in a T they are 0.7 off.
    expect(right.distanceTo(grip)).toBeLessThan(HAND * 0.6);
    expect(left.distanceTo(guard)).toBeLessThan(HAND * 0.6);
    // The left hand is under the handguard, the right behind the grip.
    expect(left.y).toBeLessThan(guard.y);
    expect(right.z).toBeLessThan(grip.z);
    // And the elbows are below the hands, not winged out above them.
    expect(placeOf(bone(holder.body!, 'mixamorigRightForeArm')).y).toBeLessThan(right.y);
    expect(placeOf(bone(holder.body!, 'mixamorigLeftForeArm')).y).toBeLessThan(left.y);
  });

  it('says where its three points are drawn: the hands on the grip and support, shots at the muzzle', () => {
    const holder = armed('player', { swings: true });
    const target = { x: 0, y: 1.3, z: 10 };
    settle(holder, { target });
    const { design, hold } = TEST_WIELDERS.player;
    const weapon = holder.armament.meshes[0].parent!;
    const points = holder.armament.points();
    /** How far along the weapon a point is, from its held end. */
    const along = (point: Vec3) => weapon.worldToLocal(vector(point)).z;

    expect(vector(points.muzzle).distanceTo(vector(holder.armament.muzzle()))).toBeLessThan(1e-9);
    expect(vector(points.muzzle).distanceTo(wantedMuzzle(holder, { target }))).toBeLessThan(0.002);
    expect(along(points.grip)).toBeCloseTo(design.grip, 6);
    expect(along(points.support)).toBeCloseTo(design.support, 6);
    expect(along(points.muzzle)).toBeCloseTo(hold.length, 6);
    // Each hand closed round its point.
    const right = placeOf(bone(holder.body!, 'mixamorigRightHand'));
    const left = placeOf(bone(holder.body!, 'mixamorigLeftHand'));
    expect(right.distanceTo(vector(points.grip))).toBeLessThan(HAND * 0.6);
    expect(left.distanceTo(vector(points.support))).toBeLessThan(HAND * 0.6);
  });

  it('goes where its holder goes, whichever way it faces and however tall it is drawn', () => {
    const holder = armed('enemyType1');
    holder.root.position.set(5, 0.5, -3);
    holder.root.rotation.y = 2;
    holder.body!.scale.setScalar(1.2);
    holder.root.updateMatrixWorld(true);
    // Straight ahead of it, at the height of its weapon.
    const target = holder.root.localToWorld(new THREE.Vector3(0, 1.2, 9));
    settle(holder, { target });

    expect(
      vector(holder.armament.muzzle()).distanceTo(wantedMuzzle(holder, { target })),
    ).toBeLessThan(0.002);
  });

  it('carries it lowered with nothing to aim at, and brings it up over a moment', () => {
    const holder = armed('player', { swings: true });
    settle(holder, { stance: 'lowered' });
    const lowered = vector(holder.armament.muzzle());

    expect(lowered.distanceTo(wantedMuzzle(holder, { stance: 'lowered' }))).toBeLessThan(0.002);
    expect(lowered.y).toBeLessThan(TEST_WIELDERS.player.hold.height - 0.2);

    const target = { x: 0, y: 1.3, z: 10 };
    const aimed = wantedMuzzle(holder, { target });
    holder.armament.sync({ stance: 'aimed', target, alive: true, frameTime: 1 / 60 });
    const rising = vector(holder.armament.muzzle());
    expect(rising.y).toBeGreaterThan(lowered.y + 0.01);
    expect(rising.y).toBeLessThan(aimed.y - 0.05);

    settle(holder, { target });
    expect(vector(holder.armament.muzzle()).distanceTo(aimed)).toBeLessThan(0.002);
  });

  it('kicks the drawn weapon back and its muzzle up on a shot, then settles where the rules have it', () => {
    const target = { x: 0, y: 1.3, z: 10 };

    for (const holder of [armed('player', { swings: true }), armed('brute', { model: false })]) {
      settle(holder, { target });
      const wanted = wantedMuzzle(holder, { target });
      const weapon = holder.armament.meshes[0].parent!;
      const heldAt = placeOf(weapon);

      holder.armament.fire(TEST_RECOIL);
      settle(holder, { target, frameTime: 1 / 240, frames: 1 });
      const kicked = vector(holder.armament.muzzle());

      // Up: some of the weapon's length times the climb's sine; and back, toward her.
      expect(kicked.y - wanted.y).toBeGreaterThan(0.02);
      expect(placeOf(weapon).z).toBeLessThan(heldAt.z - TEST_RECOIL.kick / 2);

      // Settled, it is where the rules fire from, to the millimetre.
      settle(holder, { target, frameTime: TEST_RECOIL.settle / 4, frames: 4 });
      expect(vector(holder.armament.muzzle()).distanceTo(wanted)).toBeLessThan(0.002);
      holder.armament.dispose();
    }
  });

  it('kicks nothing on a shot of a weapon without a recoil', () => {
    const holder = armed('player', { swings: true });
    const target = { x: 0, y: 1.3, z: 10 };
    settle(holder, { target });

    holder.armament.fire();
    settle(holder, { target, frameTime: 1 / 240, frames: 1 });

    expect(
      vector(holder.armament.muzzle()).distanceTo(wantedMuzzle(holder, { target })),
    ).toBeLessThan(0.002);
  });

  it('lets the weapon down to reload it, the left hand back at the breech, and brings it up after', () => {
    const holder = armed('player', { swings: true });
    const target = { x: 0, y: 1.3, z: 10 };
    settle(holder, { stance: 'ready', target });
    const ready = vector(holder.armament.muzzle());

    // Half way: the weapon all the way down, the hand at the breech.
    settle(holder, { stance: 'ready', target, reloading: 0.5 });
    const reloading = vector(holder.armament.muzzle());
    const { grip, support } = holder.armament.points();
    const breech = vector(grip).lerp(vector(support), 0.3);
    const left = placeOf(bone(holder.body!, 'mixamorigLeftHand'));

    expect(reloading.y).toBeLessThan(ready.y - 0.2);
    expect(left.distanceTo(breech)).toBeLessThan(left.distanceTo(vector(support)));
    expect(left.distanceTo(breech)).toBeLessThan(HAND * 0.6);

    // Done, it is where it was.
    settle(holder, { stance: 'ready', target });
    expect(vector(holder.armament.muzzle()).distanceTo(ready)).toBeLessThan(0.002);
  });

  it('never draws a reload while the weapon is aimed: the aim wins', () => {
    const holder = armed('player', { swings: true });
    const target = { x: 0, y: 1.3, z: 10 };
    settle(holder, { target, reloading: 0.5 });

    expect(
      vector(holder.armament.muzzle()).distanceTo(wantedMuzzle(holder, { target })),
    ).toBeLessThan(0.002);
  });

  it('lets the arms go when its holder is down, the weapon still in its hand', () => {
    const holder = armed('player', { swings: true });
    settle(holder, { target: { x: 0, y: 1.3, z: 10 } });
    const upper = bone(holder.body!, 'mixamorigRightArm');
    expect(upper.quaternion.angleTo(holder.rest.get(upper)!)).toBeGreaterThan(0.5);

    settle(holder, { alive: false });

    // The arms are as the clip has them (here: out in a T), and the weapon went with the hand.
    for (const [part, turn] of holder.rest) {
      expect(part.quaternion.angleTo(turn)).toBeLessThan(0.01);
    }
    const hand = placeOf(bone(holder.body!, 'mixamorigRightHand'));
    expect(Math.abs(hand.x)).toBeCloseTo(SHOULDER.x + UPPER + LOWER, 2);
    expect(placeOf(holder.armament.meshes[0].parent!).distanceTo(hand)).toBeLessThan(HAND);
  });

  it('draws the weapon where it is held for a stand-in with no hands', () => {
    const holder = armed('enemyType2', { model: false });
    const target = { x: 2, y: 1, z: 8 };
    settle(holder, { target });

    expect(holder.armament.meshes.length).toBeGreaterThan(0);
    expect(
      vector(holder.armament.muzzle()).distanceTo(wantedMuzzle(holder, { target })),
    ).toBeLessThan(1e-6);
  });

  it.each(['player', 'enemyType2'] as const)('flashes at the muzzle of %s when it fires', (who) => {
    const holder = armed(who, { swings: who === 'player' });
    const target = { x: 0, y: 1.2, z: 9 };
    settle(holder, { target });
    const shown = () => {
      const flashes: THREE.Object3D[] = [];
      holder.root.traverse((object) => {
        if (
          object instanceof THREE.Mesh &&
          object.material instanceof THREE.MeshBasicMaterial &&
          object.material.blending === THREE.AdditiveBlending &&
          object.parent?.visible
        ) {
          flashes.push(object.parent);
        }
      });
      return flashes;
    };
    expect(shown()).toHaveLength(0);

    holder.armament.fire();
    holder.armament.sync({ stance: 'aimed', target, alive: true, frameTime: 1 / 60 });

    expect(shown().length).toBeGreaterThan(0);
    expect(placeOf(shown()[0]).distanceTo(vector(holder.armament.muzzle()))).toBeLessThan(0.03);

    holder.armament.sync({ stance: 'aimed', target, alive: true, frameTime: 1 });
    holder.armament.sync({ stance: 'aimed', target, alive: true, frameTime: 1 / 60 });
    expect(shown()).toHaveLength(0);
  });

  it('draws nothing of a grenade that has left the hand, until there is another', () => {
    const root = new THREE.Group();
    const { hold, design } = TEST_WIELDERS.player;
    const armament = createArmament({ root, hold, design });
    const frame = { stance: 'aimed', target: null, alive: true, frameTime: 1 / 60 } as const;
    const shown = () => armament.drawn.every((mesh) => mesh.parent!.visible);

    armament.sync({ ...frame, gone: true });
    expect(shown()).toBe(false);
    armament.sync(frame);
    expect(shown()).toBe(true);
    armament.dispose();
  });

  it('takes away everything it added', () => {
    for (const holder of [
      armed('player'),
      armed('enemyType2'),
      armed('player', { model: false }),
    ]) {
      settle(holder, {});
      holder.armament.dispose();

      expect(holder.root.children).toEqual(holder.body ? [holder.body] : []);
    }
  });
});
