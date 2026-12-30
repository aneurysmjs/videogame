import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createEnemyView } from '@/modules/game/engine/enemies';
import { type SolidPart, type SolidPiece, sliceSolid } from '@/modules/game/engine/fragments';
import { INTERFACE_LAYER } from '@/modules/game/engine/layers';
import { isStandIn } from '@/modules/game/engine/standIn';
import { createWeapon } from '@/modules/game/engine/weapon';
import { type AssetStore, createAssetStore } from '@/modules/game/infra/assetStore';
import { shippedTestWeapon } from '@/modules/game/infra/testModel';
import { type EnemyDefinition } from '@/modules/game/lib/content';
import type { Pose } from '@/modules/game/lib/cuttables';
import {
  chestOf,
  createEnemies,
  createEnemyWorld,
  type Enemy,
  type EnemyTunings,
} from '@/modules/game/lib/enemies';
import { everyKind, TEST_CONTENT, TEST_TUNING, TEST_WIELDERS } from '@/modules/game/lib/fixtures';
import type { Vec3 } from '@/modules/game/lib/level';
import { add, UNTURNED } from '@/modules/game/lib/vec3';
import { aimWeapon, muzzleOf } from '@/modules/game/lib/weapon';
import { carriedBy } from '@/modules/game/lib/weaponRegistry';

const SOLDIER = TEST_TUNING.enemies.enemyType1;
/** The types it draws: the two, and the brute, which no table in the code has heard of. */
const DEFINITIONS = TEST_CONTENT.enemies;
const [FIRST] = DEFINITIONS;
/** The weapons they carry. */
const WEAPONS = TEST_CONTENT.weapons;
/** Every type tuned as the soldier. */
const TUNINGS: EnemyTunings = Object.fromEntries(DEFINITIONS.map(({ id }) => [id, SOLDIER]));

/** Where an enemy stands, as the step gives it to be cut. */
function standing(enemy: Enemy): Pose {
  return { position: enemy.position, orientation: UNTURNED };
}

/** A box 1.6 tall, skinned to one bone, with a walk and a death: a stand-in for the .glb. */
function boxModel() {
  const geometry = new THREE.BoxGeometry(0.5, 1.6, 0.3).translate(0, 0.8, 0);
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

  return {
    scene,
    animations: [
      new THREE.AnimationClip('Walking', 1, [
        new THREE.VectorKeyframeTrack('Hips.position', [0, 1], [0, 0, 0, 0, 0.1, 0]),
      ]),
      new THREE.AnimationClip('Dead', 2, [
        new THREE.QuaternionKeyframeTrack(
          'Hips.quaternion',
          [0, 2],
          [0, 0, 0, 1, 0.7071, 0, 0, 0.7071],
        ),
      ]),
    ],
  };
}

const loads = vi.hoisted(() => ({ urls: [] as string[], glows: [] as boolean[] }));

/** What the view asks of the loader besides the files. */
interface LoadAsked {
  glows?: boolean;
}

vi.mock('@/modules/game/engine/character', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/modules/game/engine/character')>()),
  loadModel: (model: { url: string }, { glows = false }: LoadAsked) => {
    loads.urls.push(model.url);
    loads.glows.push(glows);
    const loaded = boxModel();
    if (glows) {
      // As the loader leaves a suit with lights where a bloom spreads light (`lightSuit`).
      const [mesh] = loaded.scene.children as THREE.SkinnedMesh[];
      (mesh.material as THREE.MeshStandardMaterial).lightMap = new THREE.Texture();
    }

    return Promise.resolve({ ...loaded, release() {} });
  },
}));

const MODEL = { url: '/enemy-type-1.glb', animations: {} };
const camera = new THREE.PerspectiveCamera();

interface DrawParams {
  player?: Vec3 | null;
  frames?: number;
}

function draw(
  view: ReturnType<typeof createEnemyView>,
  enemies: Enemy[],
  { player = null, frames = 1 }: DrawParams = {},
) {
  for (let frame = 0; frame < frames; frame++) {
    view.sync({
      previous: enemies,
      current: enemies,
      alpha: 1,
      step: 1 / 60,
      frameTime: 1 / 60,
      camera,
      tuning: TUNINGS,
      player,
    });
  }
}

/** How many parts a weapon is drawn with: cut with whoever carries it. */
const WEAPON_PARTS = (() => {
  const { design, hold } = TEST_WIELDERS[FIRST.id];
  const weapon = createWeapon(design, hold.length);
  weapon.dispose();
  return weapon.meshes.length;
})();

/** An enemy of the first type, standing at (2, 0, 3). */
function oneEnemy(): Enemy {
  const patrol = [
    { x: 2, y: 0, z: 3 },
    { x: 6, y: 0, z: 3 },
  ];
  const level = { halfExtent: 10, spawn: { x: 0, y: 0, z: 0 }, blocks: [], enemies: [{ patrol }] };
  const [enemy] = createEnemies(createEnemyWorld(level, everyKind(SOLDIER)));
  return { ...enemy, type: 'enemyType1', age: 10 };
}

const vector = ({ x, y, z }: Vec3) => new THREE.Vector3(x, y, z);

/** The colours a piece of a cut is drawn in, one a surface (`#rrggbb`). */
function coloursOf(piece: SolidPiece): string[] {
  return piece.surfaces.map(
    (surface) => `#${(surface as THREE.MeshStandardMaterial).color.getHexString()}`,
  );
}

/**
 * Meshes drawn with a texture-less copy of the box's material: the model, not a robot, nor what
 * keeps a lit model's programs out of sight.
 */
function modelMeshes(scene: THREE.Scene): THREE.SkinnedMesh[] {
  const found: THREE.SkinnedMesh[] = [];
  scene.traverse((object) => {
    if (object instanceof THREE.SkinnedMesh && !isStandIn(object)) {
      found.push(object);
    }
  });
  return found;
}

describe('createEnemyView', () => {
  /** The meshes of `scene`, the interface's and the world's apart. */
  const byLayer = (scene: THREE.Scene) => {
    const world: THREE.Mesh[] = [];
    const overlay: THREE.Mesh[] = [];
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        (object.layers.mask === 1 << INTERFACE_LAYER ? overlay : world).push(object);
      }
    });

    return { world, overlay };
  };

  it('keeps a robot’s health bar as interface, and all of the robot as world', () => {
    const scene = new THREE.Scene();
    const view = createEnemyView(scene, {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      store: createAssetStore(),
    });
    draw(view, [oneEnemy()]);

    const { world, overlay } = byLayer(scene);

    // The bar's back and its fill: two flat meshes, lit by nothing.
    expect(overlay).toHaveLength(2);
    for (const mesh of overlay) {
      expect(mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    }
    // Its body, its head, its eye (which glows: the world's), its weapon and what it fires with.
    expect(world.length).toBeGreaterThanOrEqual(3 + WEAPON_PARTS);
    for (const mesh of world) {
      expect(mesh.layers.mask).toBe(1);
    }
    view.dispose();
  });

  it('keeps the marker over a model’s head as interface too, as its health bar is', async () => {
    const scene = new THREE.Scene();
    const view = createEnemyView(scene, {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      models: { enemyType1: MODEL },
      store: createAssetStore(),
    });
    const enemy = oneEnemy();
    await vi.waitFor(() => {
      draw(view, [enemy]);
      expect(modelMeshes(scene)).toHaveLength(1);
    });

    const { world, overlay } = byLayer(scene);

    expect(overlay).toHaveLength(3);
    expect(world).toContain(modelMeshes(scene)[0]);
    view.dispose();
  });

  it('loads a model’s lights as the game draws them, and cuts it into pieces with them out', async () => {
    for (const glows of [false, true]) {
      loads.glows.length = 0;
      const scene = new THREE.Scene();
      const view = createEnemyView(scene, {
        definitions: DEFINITIONS,
        weapons: WEAPONS,
        models: { enemyType1: MODEL },
        store: createAssetStore(),
        glows,
      });
      const enemy = oneEnemy();
      await vi.waitFor(() => {
        draw(view, [enemy]);
        expect(modelMeshes(scene)).toHaveLength(1);
      });

      expect(loads.glows).toEqual([glows]);
      // The body is lit where the game says; no piece of it ever is.
      const [body] = modelMeshes(scene);
      expect((body.material as THREE.MeshStandardMaterial).lightMap !== null).toBe(glows);
      const surfaces = view
        .solid(enemy.id, standing(enemy))!
        .parts.flatMap((part) => part.surfaces as THREE.MeshStandardMaterial[]);
      expect(surfaces.length).toBeGreaterThan(0);
      for (const surface of surfaces) {
        expect(surface.lightMap).toBeNull();
      }
      // What draws a lit body is its own: kept from the model's load, out of sight, both ways.
      const kept = scene.children.filter((child) => isStandIn(child));
      expect(kept).toHaveLength(glows ? 2 : 0);
      // The last enemy of its type gone (back as another), they stay: the next of it finds
      // everything made.
      draw(view, [{ ...enemy, type: 'enemyType2', lives: 1, age: 0 }]);
      expect(modelMeshes(scene)).toHaveLength(0);
      expect(scene.children.filter((child) => isStandIn(child))).toHaveLength(glows ? 2 : 0);
      view.dispose();
      expect(scene.children.filter((child) => isStandIn(child))).toHaveLength(0);
    }
  });

  it('draws robots without a model, cut as they are', () => {
    const scene = new THREE.Scene();
    const view = createEnemyView(scene, {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      store: createAssetStore(),
    });
    const enemy = oneEnemy();
    draw(view, [enemy]);

    // Body, head and eye, and the weapon it carries.
    const solid = view.solid(enemy.id, standing(enemy));
    expect(solid?.parts).toHaveLength(3 + WEAPON_PARTS);
    expect(solid?.bounds).toBeUndefined();
    // Each shows its own cut face (R4): the robot its type's, the weapon its own.
    const weapon = WEAPONS.find(({ id }) => id === FIRST.weapon)!;
    const faces = solid!.parts.map(({ face }) => face);
    expect(faces.filter((face) => face === FIRST.cutFace)).toHaveLength(3);
    expect(faces.filter((face) => face === weapon.cutFace)).toHaveLength(WEAPON_PARTS);
    expect(modelMeshes(scene)).toHaveLength(0);
    view.dispose();
  });

  it('tells of each body it makes by the solids a cut would leave pieces of, once a body', () => {
    const told: (readonly SolidPart[])[] = [];
    const view = createEnemyView(new THREE.Scene(), {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      store: createAssetStore(),
      onSolid: (parts) => told.push(parts),
    });
    const enemy = oneEnemy();

    draw(view, [enemy], { frames: 3 });

    // The one body, however many frames it is drawn for: what the laser would cut.
    expect(told).toHaveLength(1);
    expect(told[0]).toEqual(view.solid(enemy.id, standing(enemy))!.parts);

    // Another enemy is another body, with the surfaces of its type (the same ones).
    draw(view, [enemy, { ...enemy, id: enemy.id + 1 }]);
    expect(told).toHaveLength(2);
    expect(told[1].map(({ surfaces }) => surfaces)).toEqual(
      told[0].map(({ surfaces }) => surfaces),
    );
    view.dispose();
  });

  it('has the muzzle of the weapon it draws where the rules have its bolt leave from', () => {
    const scene = new THREE.Scene();
    const view = createEnemyView(scene, {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      store: createAssetStore(),
    });
    const player = { x: 11, y: 0, z: 4 };

    for (const { id: type } of DEFINITIONS) {
      const { hold } = TEST_WIELDERS[type];
      // Winding up at a player in front of it (it walks toward +x).
      const enemy: Enemy = { ...oneEnemy(), type, mood: 'chase', windup: 0.1, lastSeen: player };
      draw(view, [enemy], { player, frames: 90 });
      const rules = muzzleOf(
        aimWeapon({
          feet: enemy.position,
          facing: enemy.facing,
          target: chestOf(player),
          hold,
        }),
        hold,
      );
      const drawn = view.muzzle(enemy.id);

      expect(drawn?.x).toBeCloseTo(rules.x, 3);
      expect(drawn?.y).toBeCloseTo(rules.y, 3);
      expect(drawn?.z).toBeCloseTo(rules.z, 3);
    }
    expect(view.muzzle(7)).toBeNull();
    view.dispose();
  });

  it('keeps its weapon on the player while its burst lasts, as while it winds up', () => {
    const scene = new THREE.Scene();
    const view = createEnemyView(scene, {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      store: createAssetStore(),
    });
    const player = { x: 11, y: 0, z: 4 };
    const { hold } = TEST_WIELDERS.enemyType1;
    // In the middle of its burst, the player no longer where it last made a note of them.
    const enemy: Enemy = {
      ...oneEnemy(),
      mood: 'chase',
      burst: { left: 2, wait: 0.05 },
      lastSeen: { x: 11, y: 0, z: 1 },
    };
    draw(view, [enemy], { player, frames: 90 });
    const rules = muzzleOf(
      aimWeapon({ feet: enemy.position, facing: enemy.facing, target: chestOf(player), hold }),
      hold,
    );
    const drawn = view.muzzle(enemy.id);

    expect(drawn?.x).toBeCloseTo(rules.x, 3);
    expect(drawn?.y).toBeCloseTo(rules.y, 3);
    expect(drawn?.z).toBeCloseTo(rules.z, 3);
    view.dispose();
  });

  it('cuts the weapon with its holder: a cut across it leaves some of it on each side', () => {
    const scene = new THREE.Scene();
    const view = createEnemyView(scene, {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      store: createAssetStore(),
    });
    const player = { x: 11, y: 0, z: 3 };
    const enemy: Enemy = { ...oneEnemy(), mood: 'chase', windup: 0.1, lastSeen: player };
    draw(view, [enemy], { player, frames: 90 });
    const { hold, design } = TEST_WIELDERS[enemy.type];
    const pose = aimWeapon({
      feet: enemy.position,
      facing: enemy.facing,
      target: chestOf(player),
      hold,
    });
    const solid = view.solid(enemy.id, standing(enemy));

    // Across the weapon at its support, wherever the cut falls on the robot holding it, however
    // small the pieces; in the frame cuts are made in, the enemy's.
    const toFrame = solid!.root.matrixWorld.clone().invert();
    const point = vector(add(pose.pivot, pose.direction, design.support)).applyMatrix4(toFrame);
    const normal = vector(pose.direction).transformDirection(toFrame);
    const sliced = sliceSolid(solid!, { point, normal }, { minVolume: 0 });

    // Some of it on each side: the end beyond the cut a piece of its own, touching nothing else
    // of the robot there.
    for (const side of [1, -1]) {
      const pieces = sliced?.pieces.filter((piece) => piece.side === side) ?? [];
      expect(pieces.flatMap(coloursOf)).toContain(design.body);
    }
    view.dispose();
  });

  it("draws its weapon's model once it is in: in its hands, at its muzzle, cut keeping its material", async () => {
    const bytes = await shippedTestWeapon();
    const held: string[] = [];
    // The page's store, with only the weapon's file in it.
    const store = {
      ...createAssetStore(),
      hold: async (url: string) => {
        held.push(url);
        return bytes.slice().buffer;
      },
      release: (url: string) => {
        held.splice(held.indexOf(url), 1);
      },
    } as AssetStore;
    const scene = new THREE.Scene();
    const { weapon } = carriedBy(FIRST, WEAPONS);
    const view = createEnemyView(scene, {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      weaponModels: { [weapon.id]: '/rifle.glb' },
      store,
    });
    const player = { x: 11, y: 0, z: 3 };
    const enemy: Enemy = { ...oneEnemy(), mood: 'chase', windup: 0.1, lastSeen: player };
    // The model's material (a copy of it on the weapon drawn) is called as the file has it.
    const ofModel = () =>
      view
        .solid(enemy.id, standing(enemy))
        ?.parts.filter(({ surfaces: [surface] }) => surface.name === 'Rifle') ?? [];
    draw(view, [enemy], { player });
    expect(ofModel()).toHaveLength(0);
    await vi.waitFor(() => {
      draw(view, [enemy], { player });
      expect(ofModel().length).toBeGreaterThan(0);
    });
    draw(view, [enemy], { player, frames: 90 });
    expect(held).toEqual(['/rifle.glb']);

    const { hold, design } = TEST_WIELDERS[enemy.type];
    const pose = aimWeapon({
      feet: enemy.position,
      facing: enemy.facing,
      target: chestOf(player),
      hold,
    });
    expect(vector(view.muzzle(enemy.id)!).distanceTo(vector(muzzleOf(pose, hold)))).toBeLessThan(
      0.001,
    );

    // Across it at its support: the model's material on both sides of the cut.
    const solid = view.solid(enemy.id, standing(enemy))!;
    const toFrame = solid.root.matrixWorld.clone().invert();
    const point = vector(add(pose.pivot, pose.direction, design.support)).applyMatrix4(toFrame);
    const normal = vector(pose.direction).transformDirection(toFrame);
    const sliced = sliceSolid(solid, { point, normal }, { minVolume: 0 });
    for (const side of [1, -1]) {
      const surfaces = (sliced?.pieces ?? [])
        .filter((piece) => piece.side === side)
        .flatMap((piece) => piece.surfaces);
      expect(surfaces.some(({ name, transparent }) => name === 'Rifle' && !transparent)).toBe(true);
    }

    view.dispose();
    expect(held).toEqual([]);
  });

  it("draws a type carrying another type's weapon with that weapon: one line of its definition", () => {
    const [first, second] = DEFINITIONS;
    const armed: EnemyDefinition[] = DEFINITIONS.map((each) =>
      each.id === second.id ? { ...each, weapon: first.weapon } : each,
    );
    const scene = new THREE.Scene();
    const view = createEnemyView(scene, {
      definitions: armed,
      weapons: WEAPONS,
      store: createAssetStore(),
    });
    const player = { x: 11, y: 0, z: 3 };
    const enemy: Enemy = {
      ...oneEnemy(),
      type: second.id,
      mood: 'chase',
      windup: 0.1,
      lastSeen: player,
    };
    draw(view, [enemy], { player, frames: 90 });
    const theirs = TEST_WIELDERS[first.id].design;
    const { hold } = carriedBy(armed[1], WEAPONS);
    const rules = muzzleOf(
      aimWeapon({ feet: enemy.position, facing: enemy.facing, target: chestOf(player), hold }),
      hold,
    );
    const drawn = view.muzzle(enemy.id);

    // Not its own.
    expect(theirs.body).not.toBe(TEST_WIELDERS[second.id].design.body);
    expect(
      view
        .solid(enemy.id, standing(enemy))
        ?.parts.map(
          ({ surfaces: [surface] }) =>
            `#${(surface as THREE.MeshStandardMaterial).color.getHexString()}`,
        ),
    ).toContain(theirs.body);
    // Its muzzle where the rules have the bolts of that weapon leave from.
    expect(hold.length).toBe(TEST_WIELDERS[first.id].hold.length);
    expect(drawn?.x).toBeCloseTo(rules.x, 3);
    expect(drawn?.y).toBeCloseTo(rules.y, 3);
    expect(drawn?.z).toBeCloseTo(rules.z, 3);
    view.dispose();
  });

  it('carries its weapon lowered on patrol, readier searching, and up in a fight', () => {
    const scene = new THREE.Scene();
    const view = createEnemyView(scene, {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      store: createAssetStore(),
    });
    const seen = { x: 11, y: 0, z: 3 };
    const muzzleAs = (enemy: Enemy) => {
      draw(view, [enemy], { frames: 240 });
      return view.muzzle(enemy.id)?.y ?? 0;
    };

    const patrolling = muzzleAs(oneEnemy());
    const searching = muzzleAs({ ...oneEnemy(), mood: 'search', lastSeen: seen });
    const fighting = muzzleAs({ ...oneEnemy(), mood: 'chase', lastSeen: seen });
    expect(patrolling).toBeLessThan(searching - 0.1);
    expect(searching).toBeLessThan(fighting - 0.05);

    // What it is after is behind it: it does not aim through itself, but keeps the weapon ready.
    const behind = muzzleAs({ ...oneEnemy(), mood: 'chase', lastSeen: { x: -9, y: 0, z: 3 } });
    expect(behind).toBeCloseTo(searching, 2);
    view.dispose();
  });

  it('flashes at the muzzle of the one that fired, and of no other', () => {
    const scene = new THREE.Scene();
    const view = createEnemyView(scene, {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      store: createAssetStore(),
    });
    const enemies = [oneEnemy(), { ...oneEnemy(), id: 1, position: { x: 2, y: 0, z: 8 } }];
    draw(view, enemies);
    const flashes = () => {
      const shown: THREE.Vector3[] = [];
      scene.traverse((object) => {
        if (
          object instanceof THREE.Mesh &&
          object.material.blending === THREE.AdditiveBlending &&
          object.parent?.visible
        ) {
          shown.push(object.parent.getWorldPosition(new THREE.Vector3()));
        }
      });
      return shown;
    };
    expect(flashes()).toHaveLength(0);

    view.fire(1);
    view.fire(7);
    draw(view, enemies);

    const muzzle = view.muzzle(1);
    expect(flashes().length).toBeGreaterThan(0);
    for (const flash of flashes()) {
      expect(flash.distanceTo(new THREE.Vector3(muzzle?.x, muzzle?.y, muzzle?.z))).toBeLessThan(
        0.05,
      );
    }
    view.dispose();
  });

  it('draws each enemy with its own copy of the model once it has loaded', async () => {
    const scene = new THREE.Scene();
    const view = createEnemyView(scene, {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      models: { enemyType1: MODEL },
      store: createAssetStore(),
    });
    const enemies = [oneEnemy(), { ...oneEnemy(), id: 1 }];
    draw(view, enemies);
    await vi.waitFor(() => {
      draw(view, enemies);
      expect(modelMeshes(scene)).toHaveLength(2);
    });

    const [first, second] = modelMeshes(scene);
    expect(first.skeleton).not.toBe(second.skeleton);
    expect(first.material).not.toBe(second.material);
    view.dispose();
  });

  it('gives the laser a box to check first, and poses the model only when asked', async () => {
    const scene = new THREE.Scene();
    const view = createEnemyView(scene, {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      models: { enemyType1: MODEL },
      store: createAssetStore(),
    });
    const enemy = oneEnemy();
    await vi.waitFor(() => {
      draw(view, [enemy]);
      expect(modelMeshes(scene)).toHaveLength(1);
    });

    const solid = view.solid(enemy.id, standing(enemy));
    expect(solid?.bounds?.containsPoint(new THREE.Vector3(2, 1, 3))).toBe(true);
    expect(solid?.bounds?.containsPoint(new THREE.Vector3(2, 1, 5))).toBe(false);

    const [part] = solid?.parts ?? [];
    expect(part.mesh).not.toBeInstanceOf(THREE.SkinnedMesh);
    solid?.prepare?.();
    part.mesh.geometry.computeBoundingBox();
    const box = part.mesh.geometry.boundingBox?.clone().applyMatrix4(part.mesh.matrixWorld);
    // Where the enemy stands, as tall as the tuning draws it.
    expect(box?.min.y).toBeCloseTo(0, 1);
    expect(box?.max.y).toBeCloseTo(SOLDIER.height, 1);
    expect(((box?.min.x ?? 0) + (box?.max.x ?? 0)) / 2).toBeCloseTo(2, 1);
    view.dispose();
  });

  it('is cut in two through the pose it stands in', async () => {
    const scene = new THREE.Scene();
    const view = createEnemyView(scene, {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      models: { enemyType1: MODEL },
      store: createAssetStore(),
    });
    const enemy = oneEnemy();
    await vi.waitFor(() => {
      draw(view, [enemy]);
      expect(modelMeshes(scene)).toHaveLength(1);
    });

    const solid = view.solid(enemy.id, standing(enemy));
    const sliced =
      solid && sliceSolid(solid, { point: { x: 0, y: 0.8, z: 0 }, normal: { x: 0, y: 1, z: 0 } });

    expect(sliced?.pieces).toHaveLength(2);
    for (const piece of sliced?.pieces ?? []) {
      expect(piece.shape.volume).toBeGreaterThan(0.01);
    }
    view.dispose();
  });

  it('falls dead rather than squashing, and fades just before it comes back', async () => {
    const scene = new THREE.Scene();
    const view = createEnemyView(scene, {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      models: { enemyType1: MODEL },
      store: createAssetStore(),
    });
    const enemy = oneEnemy();
    await vi.waitFor(() => {
      draw(view, [enemy]);
      expect(modelMeshes(scene)).toHaveLength(1);
    });
    const [mesh] = modelMeshes(scene);
    const material = mesh.material as THREE.MeshStandardMaterial;
    const root = () => {
      let at: THREE.Object3D = mesh;
      while (at.parent && at.parent !== scene) {
        at = at.parent;
      }
      return at;
    };

    draw(view, [{ ...enemy, downFor: 1, health: 0 }]);
    expect(root().scale.y).toBe(1);
    expect(material.opacity).toBe(1);

    draw(view, [{ ...enemy, downFor: SOLDIER.respawnDelay - 0.3, health: 0 }]);
    expect(material.opacity).toBeGreaterThan(0);
    expect(material.opacity).toBeLessThan(1);
    view.dispose();
  });

  it('draws a thrown body sliding between steps, and one that comes back where it is', () => {
    const scene = new THREE.Scene();
    const view = createEnemyView(scene, {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      store: createAssetStore(),
    });
    const enemy = oneEnemy();
    const body: Enemy = {
      ...enemy,
      position: { x: 5, y: 0, z: 3 },
      downFor: 0.5,
      health: 0,
      thrown: { x: 6, y: 0, z: 0 },
    };
    /** Where it is drawn half way from `previous` to `current`, along x. */
    const halfWay = (previous: Enemy, current: Enemy) => {
      view.sync({
        previous: [previous],
        current: [current],
        alpha: 0.5,
        step: 1 / 60,
        frameTime: 1 / 60,
        camera,
        tuning: TUNINGS,
      });
      return scene.children[0].position.x;
    };

    expect(halfWay(body, { ...body, position: { x: 5.1, y: 0, z: 3 } })).toBeCloseTo(5.05, 6);
    // Back at the start of its patrol: there at once, not slid to across the map.
    expect(halfWay(body, { ...enemy, lives: 1 })).toBe(enemy.position.x);
    view.dispose();
  });

  it('draws each type with its own model, and a robot for a type without one', async () => {
    const scene = new THREE.Scene();
    const view = createEnemyView(scene, {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      models: { enemyType1: MODEL },
      store: createAssetStore(),
    });
    const soldier = oneEnemy();
    const runner: Enemy = { ...oneEnemy(), id: 1, type: 'enemyType2' };
    await vi.waitFor(() => {
      draw(view, [soldier, runner]);
      expect(modelMeshes(scene)).toHaveLength(1);
    });

    expect(view.solid(soldier.id, standing(soldier))?.bounds).toBeDefined();
    // The model and the weapon in its hands; the robot (body, head and eye) and its own, with
    // no box to check first.
    expect(view.solid(soldier.id, standing(soldier))?.parts).toHaveLength(1 + WEAPON_PARTS);
    expect(view.solid(runner.id, standing(runner))?.parts).toHaveLength(3 + WEAPON_PARTS);
    expect(view.solid(runner.id, standing(runner))?.bounds).toBeUndefined();
    view.dispose();
  });

  it('gives an enemy that comes back as another type the other body', async () => {
    const scene = new THREE.Scene();
    const view = createEnemyView(scene, {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      models: { enemyType1: MODEL },
      store: createAssetStore(),
    });
    const enemy = oneEnemy();
    await vi.waitFor(() => {
      draw(view, [enemy]);
      expect(modelMeshes(scene)).toHaveLength(1);
    });

    draw(view, [{ ...enemy, type: 'enemyType2', lives: 1, age: 0 }]);
    expect(modelMeshes(scene)).toHaveLength(0);
    expect(view.solid(enemy.id, standing(enemy))?.parts).toHaveLength(3 + WEAPON_PARTS);

    draw(view, [{ ...enemy, lives: 2 }]);
    expect(modelMeshes(scene)).toHaveLength(1);
    view.dispose();
  });

  it('lets go of the bone texture of a body it no longer draws', async () => {
    const scene = new THREE.Scene();
    const view = createEnemyView(scene, {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      models: { enemyType1: MODEL },
      store: createAssetStore(),
    });
    const enemy = oneEnemy();
    await vi.waitFor(() => {
      draw(view, [enemy]);
      expect(modelMeshes(scene)).toHaveLength(1);
    });
    /** Each body's skeleton, as the renderer would draw it: from a texture of its bones. */
    const boneTextureOf = () => {
      const [{ skeleton }] = modelMeshes(scene);
      skeleton.computeBoneTexture();
      const texture = skeleton.boneTexture!;
      const disposed = vi.fn<() => void>();
      texture.addEventListener('dispose', disposed);

      return disposed;
    };

    const first = boneTextureOf();
    // It comes back as another type, then as its own again: a body each time.
    draw(view, [{ ...enemy, type: 'enemyType2', lives: 1, age: 0 }]);
    expect(first).toHaveBeenCalledOnce();

    draw(view, [{ ...enemy, lives: 2 }]);
    const second = boneTextureOf();
    view.dispose();
    expect(second).toHaveBeenCalledOnce();
  });
});

describe("the enemies' models", () => {
  it('load only for the types wanted or drawn, each once', () => {
    loads.urls = [];
    const [first, second] = DEFINITIONS;
    const models = {
      [first.id]: { url: '/first.glb', animations: {} },
      [second.id]: { url: '/second.glb', animations: {} },
    };
    const view = createEnemyView(new THREE.Scene(), {
      definitions: DEFINITIONS,
      weapons: WEAPONS,
      models,
      store: createAssetStore(),
    });
    expect(loads.urls).toEqual([]);

    view.want([second.id]);
    view.want([second.id]);
    expect(loads.urls).toEqual(['/second.glb']);

    draw(view, [{ ...oneEnemy(), type: first.id }]);
    draw(view, [{ ...oneEnemy(), type: first.id }]);
    expect(loads.urls).toEqual(['/second.glb', '/first.glb']);
    view.dispose();
  });
});
