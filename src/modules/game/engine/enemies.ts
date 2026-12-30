import * as THREE from 'three';
import {
  type Animator,
  cloneBody,
  createAnimator,
  disposeObject,
  type FittedModel,
  fitModel,
  loadModel,
} from '@/modules/game/engine/character';
import { keepFades, letFade, showOpacity } from '@/modules/game/engine/fade';
import type { Sliceable, SolidPart, SolidSource } from '@/modules/game/engine/fragments';
import { type Armament, closeHands, createArmament } from '@/modules/game/engine/hold';
import { asInterface } from '@/modules/game/engine/layers';
import { createPosedMesh, type PosedMesh } from '@/modules/game/engine/pose';
import { isLit, lightsOut } from '@/modules/game/engine/suitLights';
import { createWeaponShapes } from '@/modules/game/engine/weapon';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import type { EnemyModels } from '@/modules/game/infra/characterModels';
import type { WeaponModels } from '@/modules/game/infra/propModels';
import { type EnemyDefinition, type WeaponDefinition } from '@/modules/game/lib/content';
import type { Pose } from '@/modules/game/lib/cuttables';
import {
  chestOf,
  ENEMY,
  type Enemy,
  type EnemyMood,
  type EnemyTunings,
  type EnemyType,
  offItsFeet,
} from '@/modules/game/lib/enemies';
import type { Vec3 } from '@/modules/game/lib/level';
import { enemyStance, WEAPON } from '@/modules/game/lib/weapon';
import { type CarriedWeapon, carriedBy } from '@/modules/game/lib/weaponRegistry';

export interface EnemySyncParams {
  previous: readonly Enemy[];
  current: readonly Enemy[];
  alpha: number;
  step: number;
  frameTime: number;
  camera: THREE.Camera;
  tuning: EnemyTunings;
  player?: Vec3 | null;
}

export interface EnemyView extends SolidSource {
  /**
   * Enemy `id` as something a laser can cut: its meshes, put exactly `at` where it stands now
   * (between steps it is drawn a little behind), turned as it is drawn. `null` for one that has
   * not been drawn yet.
   */
  solid(id: number, at: Pose): Sliceable | null;
  /**
   * Draw the enemies between the last two physics steps (`alpha` 0 = `previous`, 1 = `current`,
   * which are `step` seconds apart), with health bars turned to face `camera`. `frameTime` eases
   * their turning and plays their animations; `tuning` says, for each type, how long a wind-up
   * lasts, what full health is and how its model is drawn and walks. `player` is where the
   * player stands (`null` when down): what a weapon winding up is pointed at.
   */
  sync(frame: EnemySyncParams): void;
  /** Enemy `id` has just fired: its muzzle flashes. */
  fire(id: number): void;
  /** Where enemy `id`'s muzzle is drawn, in the scene; `null` for one not drawn yet. */
  muzzle(id: number): Vec3 | null;
  /**
   * Load these types' models now, if they are not loading yet: the types that can spawn. A type
   * is loaded anyway when one of it is first drawn; nothing else is ever fetched.
   */
  want(types: readonly EnemyType[]): void;
  dispose(): void;
}

/** Fraction of a turn an enemy closes per second, like the character's. */
const TURN_FOLLOW = 0.9999;
/** Seconds a (re)appearing enemy takes to pop up to full size. */
const POP_IN = 0.35;
/** Seconds a fallen model takes to fade away, at the end of its time down. */
const FADE_OUT = 0.6;
const BAR = { width: 0.8, height: 0.09, above: 0.35 } as const;
/** Over a model's head: the light that shows its mood, as a robot's eye does. */
const MARKER = { size: 0.08, above: 0.17, spin: 2.5 } as const;
/** The eye tells you its mood: calm yellow, searching orange, fighting red. */
const EYE_COLORS: Record<EnemyMood, THREE.Color> = {
  patrol: new THREE.Color('#ffd23f'),
  search: new THREE.Color('#ff9f1c'),
  chase: new THREE.Color('#ff3b30'),
};
/** What the eye flares toward while winding up a shot: the warning to move. */
const WINDUP_COLOR = new THREE.Color('#fff4e0');
/** What the model brings, loaded once and shared by every enemy drawn with it. */
interface LoadedModel {
  fitted: FittedModel;
  /**
   * What the outside of a cut-up enemy's pieces is drawn with, for each material of the model:
   * a solid copy. Not the enemy's own: those fade and flash with it, and it is back on its feet
   * while its pieces still lie about.
   */
  wrecks: Map<THREE.Material, THREE.Material>;
  /**
   * How to let go of what keeps the programs of a model lit by its suit's lights, which are its
   * own (`keepFades`); `null` for a model drawn with what every body is.
   */
  letGo: (() => void) | null;
}

/** A model drawn as one enemy. */
interface Figure {
  /** Its copy of the model, scaled and turned by the tuning. */
  body: THREE.Object3D;
  animator: Animator;
  /** Its meshes as they are posed, for the laser, and whether they are as of now. */
  posed: PosedMesh[];
  fresh: boolean;
  /** How far it reaches out from its middle, as a share of its height (`FittedModel.reach`). */
  reach: number;
  /** The model's own height, and how tall it was last drawn. */
  size: number;
  height: number;
}

interface EnemyMesh {
  /** The type it is drawn as: an enemy back as another type gets a new body. */
  type: EnemyType;
  root: THREE.Group;
  /** Its own materials, because each enemy flashes and fades on its own. */
  materials: THREE.MeshStandardMaterial[];
  /** What else of it fades with it: the parts of its weapon that glow. */
  glowing: THREE.Material[];
  /** Its weapon, and its arms on it. */
  armament: Armament;
  /** What casts its shadow while it stands. */
  casters: THREE.Mesh[];
  /** What shows its mood and flares on a wind-up: a robot's eye, a light over a model's head. */
  signal: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** Its solids, and what their pieces are drawn with once it is cut up. */
  parts: SolidPart[];
  /** Drawn with the model; `null` for a robot. */
  figure: Figure | null;
  bar: THREE.Group;
  fill: THREE.Mesh;
}

/** An overshooting ease, so popping in has a little bounce. */
function easeOutBack(t: number): number {
  const c = 1.7;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
}

interface ArmParams {
  root: THREE.Group;
  body?: THREE.Object3D | null;
  model?: FittedModel | null;
}

/** An enemy's weapon, and what of it is drawn, fades, casts a shadow and is cut. */
interface Armed extends Pick<EnemyMesh, 'armament' | 'glowing'> {
  materials: THREE.MeshStandardMaterial[];
  casters: THREE.Mesh[];
  parts: SolidPart[];
}

interface DrawParams {
  from: Enemy;
  enemy: Enemy;
  alpha: number;
  step: number;
  frameTime: number;
  camera: THREE.Camera;
  tuning: EnemyTunings;
  player: Vec3 | null;
}

export interface CreateEnemyViewParams {
  /** Every type of enemy that can be drawn: its stand-in's colours, the weapon it carries. */
  definitions: readonly EnemyDefinition[];
  /** The weapons they carry (`content/weapons/`): how each is drawn. */
  weapons: readonly WeaponDefinition[];
  /** Each type's model, by its id: none, and it is drawn as its stand-in. */
  models?: Partial<EnemyModels>;
  /** Each weapon's model, by the weapon's id (`weaponModelsOf`): none, and it is drawn from its look. */
  weaponModels?: WeaponModels;
  /** Where the models' files come from (held until `dispose()`). */
  store: AssetStore;
  /**
   * Told of each body as it is made, by the solids a cut would leave pieces of (its own, its
   * weapon's): whoever draws the pieces makes ready for them (`FragmentView.expect`).
   */
  onSolid?: (parts: readonly SolidPart[]) => void;
  /**
   * Whether a suit's lights are drawn for a bloom to spread (`Drawer.glows`,
   * `engine/suitLights.ts`). Not unless told: they are then paint.
   */
  glows?: boolean;
}

/**
 * Draws each enemy with its type's model (`models`: a .glb such as one from Meshy.ai, walking on
 * patrol, running to fight, falling dead when down), and as a squat robot with a glowing eye, in
 * its type's colours (`EnemyDefinition.standIn`), until that has loaded, and for good without one. One body per enemy, kept
 * while it stays the same type: going down and coming back only changes how it is drawn, unless
 * it comes back as another type. The state (`lib/enemies.ts`) is the only truth; this just reads
 * it. A type's model is loaded only once it is wanted (`want`) or one of it is drawn, so a type
 * that never spawns costs nothing.
 */
export function createEnemyView(
  scene: THREE.Scene,
  {
    definitions,
    weapons,
    models = {},
    weaponModels = {},
    store,
    onSolid,
    glows = false,
  }: CreateEnemyViewParams,
): EnemyView {
  const byId = new Map(definitions.map((definition) => [definition.id, definition]));
  /** Each type's weapon, as it carries it. */
  const carried = new Map(
    definitions.map((definition) => [definition.id, carriedBy(definition, weapons)]),
  );
  /** The definition of `type`. An enemy of a type nobody defined is a bug, and says so. */
  const defOf = (type: EnemyType): EnemyDefinition => {
    const definition = byId.get(type);
    if (!definition) {
      throw new Error(`No definition to draw an enemy of type "${type}" with.`);
    }

    return definition;
  };

  const radius = ENEMY.width / 2;
  const headRadius = radius * 0.7;
  const bodyHeight = ENEMY.height - headRadius * 2 + 0.1;
  const bodyGeometry = new THREE.CylinderGeometry(radius * 0.75, radius, bodyHeight, 16);
  const headGeometry = new THREE.SphereGeometry(headRadius, 16, 12);
  const eyeGeometry = new THREE.BoxGeometry(headRadius * 1.2, 0.12, 0.1);
  const markerGeometry = new THREE.OctahedronGeometry(MARKER.size);
  const barGeometry = new THREE.PlaneGeometry(BAR.width, BAR.height);
  // Anchored at its left edge, so scaling x shrinks it toward the left like a health bar should.
  const fillGeometry = new THREE.PlaneGeometry(BAR.width, BAR.height).translate(
    BAR.width / 2,
    0,
    0,
  );
  const barMaterial = new THREE.MeshBasicMaterial({ color: '#1d1f24', depthWrite: false });
  const fillMaterial = new THREE.MeshBasicMaterial({ color: '#ff4f4f', depthWrite: false });
  const wreckEye = new THREE.MeshStandardMaterial({ color: '#2b2d33', roughness: 0.3 });
  const robotWrecks = Object.fromEntries(
    definitions.map(({ id, standIn }) => [
      id,
      {
        body: new THREE.MeshStandardMaterial({ color: standIn.body, roughness: 0.55 }),
        head: new THREE.MeshStandardMaterial({ color: standIn.head, roughness: 0.4 }),
      },
    ]),
  ) as Record<EnemyType, { body: THREE.MeshStandardMaterial; head: THREE.MeshStandardMaterial }>;

  /** What the pieces of a cut-up weapon are drawn with, by type: its body, and what glows on it. */
  const weaponWrecks = Object.fromEntries(
    [...carried].map(([id, { design }]) => [
      id,
      {
        body: new THREE.MeshStandardMaterial({
          color: design.body,
          roughness: 0.45,
          metalness: 0.55,
        }),
        glow: new THREE.MeshBasicMaterial({ color: design.accent }),
      },
    ]),
  ) as Record<EnemyType, { body: THREE.MeshStandardMaterial; glow: THREE.MeshBasicMaterial }>;

  const meshes = new Map<number, EnemyMesh>();
  const loaded = new Map<EnemyType, LoadedModel>();
  let disposed = false;
  /** The types whose model has been asked for. */
  const asked = new Set<EnemyType>();
  /** How to let go of each loaded model's files in the store. */
  const releases: (() => void)[] = [];

  /** The url of the model of the weapon `type` carries; `null`: drawn from its look. */
  function weaponUrlOf(type: EnemyType): string | null {
    return weaponModels[carried.get(type)?.weapon.id ?? ''] ?? null;
  }
  // Every enemy carrying a weapon whose model is in is drawn again, with it in its hands.
  const shapes = createWeaponShapes({
    store,
    onLoad(url) {
      for (const [id, mesh] of meshes) {
        if (weaponUrlOf(mesh.type) === url) {
          remove(id);
        }
      }
    },
  });

  /** Load `type`'s model and its weapon's, the first time it is wanted. */
  function load(type: EnemyType) {
    if (asked.has(type) || disposed) {
      return;
    }
    asked.add(type);
    shapes.want(weaponUrlOf(type));
    const model = models[type] ?? null;
    if (model === null) {
      return;
    }
    const { clips } = defOf(type);

    loadModel(model, { store, glows })
      .then((gltf) => {
        if (disposed) {
          disposeObject(gltf.scene);
          gltf.release();
          return;
        }

        releases.push(gltf.release);
        const fitted = fitModel({ ...gltf, clips });
        closeHands(fitted.body, fitted.arms);
        const wrecks = new Map<THREE.Material, THREE.Material>();
        fitted.scene.traverse((object) => {
          if (object instanceof THREE.Mesh) {
            for (const material of [object.material].flat()) {
              const wreck = material.clone();
              wreck.transparent = false;
              wreck.opacity = 1;
              // A body cut apart is dead: its pieces are drawn with its suit's lights out.
              lightsOut(wreck);
              wrecks.set(material, wreck);
            }
          }
        });
        const letGo = isLit(fitted.body) ? keepFades({ body: fitted.body, scene }) : null;
        loaded.set(type, { fitted, wrecks, letGo });

        // Every robot of this type drawn so far makes way for the model.
        for (const [id, mesh] of meshes) {
          if (mesh.type === type) {
            remove(id);
          }
        }
      })
      .catch((error: unknown) => {
        console.error(`The enemy model (${model.url}) did not load; drawing robots for it.`);
        console.error(error);
      });
  }

  /**
   * Arm what is drawn under `root` as an enemy of `type`: its weapon fades, flashes, casts its
   * shadow and is cut with the rest of it.
   */
  function arm(type: EnemyType, { root, body = null, model = null }: ArmParams): Armed {
    defOf(type);
    // Every type defined is carried: `defOf` threw for one that isn't.
    const { hold, design, weapon } = carried.get(type) as CarriedWeapon;
    const armament = createArmament({
      root,
      hold,
      design,
      shape: shapes.shapeOf(weaponUrlOf(type)),
      body,
      arms: model?.arms,
    });
    const solid = (material: THREE.Material | THREE.Material[]) =>
      material instanceof THREE.MeshStandardMaterial;

    return {
      armament,
      materials: armament.materials.filter(
        (material): material is THREE.MeshStandardMaterial =>
          material instanceof THREE.MeshStandardMaterial,
      ),
      glowing: armament.materials.filter((material) => !solid(material)),
      casters: armament.drawn,
      parts: armament.meshes.map((mesh) => ({
        mesh,
        surfaces: [
          armament.surfaces.get(mesh) ??
            (solid(mesh.material) ? weaponWrecks[type].body : weaponWrecks[type].glow),
        ],
        // A cut through its weapon shows the weapon's own.
        face: weapon.cutFace,
      })),
    };
  }

  function createBar(): Pick<EnemyMesh, 'bar' | 'fill'> {
    // Not a child of the enemy's root: it faces the camera, not the way the enemy walks.
    const bar = new THREE.Group();
    const background = new THREE.Mesh(barGeometry, barMaterial);
    const fill = new THREE.Mesh(fillGeometry, fillMaterial);
    fill.position.set(-BAR.width / 2, 0, 0.001);
    bar.add(background, fill);
    // Interface, not world: no pass of the pipeline touches it (`engine/layers.ts`).
    asInterface(scene, background, fill);

    return { bar, fill };
  }

  function createRobot(type: EnemyType): EnemyMesh {
    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: defOf(type).standIn.body,
      roughness: 0.55,
    });
    const headMaterial = new THREE.MeshStandardMaterial({
      color: defOf(type).standIn.head,
      roughness: 0.4,
    });

    const root = new THREE.Group();
    const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
    body.position.y = bodyHeight / 2;
    const head = new THREE.Mesh(headGeometry, headMaterial);
    head.position.y = ENEMY.height - headRadius;
    // On the front (+z), so you can see which way it walks.
    const eye = new THREE.Mesh(
      eyeGeometry,
      new THREE.MeshBasicMaterial({ color: EYE_COLORS.patrol }),
    );
    eye.position.set(0, head.position.y + 0.04, headRadius * 0.85);

    for (const mesh of [body, head]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      letFade(mesh);
    }
    root.add(body, head, eye);
    const armed = arm(type, { root });

    return {
      type,
      root,
      materials: [bodyMaterial, headMaterial, ...armed.materials],
      glowing: armed.glowing,
      armament: armed.armament,
      casters: [body, head, ...armed.casters],
      signal: eye,
      parts: [
        { mesh: body, surfaces: [robotWrecks[type].body], face: defOf(type).cutFace },
        { mesh: head, surfaces: [robotWrecks[type].head], face: defOf(type).cutFace },
        { mesh: eye, surfaces: [wreckEye], face: defOf(type).cutFace },
        ...armed.parts,
      ],
      figure: null,
      ...createBar(),
    };
  }

  function createFigure(type: EnemyType, { fitted, wrecks }: LoadedModel): EnemyMesh {
    const root = new THREE.Group();
    const body = cloneBody(fitted);
    const materials: THREE.MeshStandardMaterial[] = [];
    const casters: THREE.Mesh[] = [];
    const parts: SolidPart[] = [];
    const posed: PosedMesh[] = [];
    // The originals, matched to the copies by walking both the same way.
    const originals: THREE.Mesh[] = [];
    fitted.body.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        originals.push(object);
      }
    });
    let index = 0;

    body.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) {
        return;
      }

      const original = [originals[index++].material].flat()[0];
      const surface = wrecks.get(original) ?? original;
      casters.push(object);
      for (const material of [object.material].flat()) {
        if (material instanceof THREE.MeshStandardMaterial) {
          materials.push(material);
        }
      }

      const face = defOf(type).cutFace;
      if (object instanceof THREE.SkinnedMesh) {
        const pose = createPosedMesh(object, surface);
        posed.push(pose);
        parts.push({ mesh: pose.mesh, surfaces: [surface], face });
      } else {
        parts.push({ mesh: object, surfaces: [surface], face });
      }
    });

    const signal = new THREE.Mesh(
      markerGeometry,
      new THREE.MeshBasicMaterial({ color: EYE_COLORS.patrol }),
    );
    // The marker over its head is interface, as its health bar is (`engine/layers.ts`).
    asInterface(scene, signal);
    root.add(body, signal);
    const armed = arm(type, { root, body, model: fitted });

    return {
      type,
      root,
      materials: [...materials, ...armed.materials],
      glowing: armed.glowing,
      armament: armed.armament,
      casters: [...casters, ...armed.casters],
      signal,
      parts: [...parts, ...armed.parts],
      figure: {
        body,
        animator: createAnimator(fitted, body),
        posed,
        fresh: false,
        reach: fitted.reach,
        size: fitted.height,
        height: fitted.height,
      },
      ...createBar(),
    };
  }

  function create(enemy: Enemy): EnemyMesh {
    const model = loaded.get(enemy.type);
    const mesh = model ? createFigure(enemy.type, model) : createRobot(enemy.type);
    mesh.root.rotation.y = enemy.facing;
    scene.add(mesh.root, mesh.bar);
    onSolid?.(mesh.parts);

    return mesh;
  }

  function remove(id: number) {
    const mesh = meshes.get(id);

    if (!mesh) {
      return;
    }

    scene.remove(mesh.root, mesh.bar);
    // Its own copies only: geometries and textures are shared.
    for (const material of [...mesh.materials, mesh.signal.material]) {
      material.dispose();
    }
    mesh.armament.dispose();
    if (mesh.figure) {
      mesh.figure.animator.dispose();
      for (const pose of mesh.figure.posed) {
        pose.dispose();
      }
      // Its own skeletons (`cloneBody`): each is drawn from a bone texture of its own, held on
      // the GPU until it is let go of. Left, one stayed there each time an enemy came back as
      // another type.
      mesh.figure.body.traverse((object) => {
        if (object instanceof THREE.SkinnedMesh) {
          object.skeleton.dispose();
        }
      });
    }
    meshes.delete(id);
  }

  function draw(
    mesh: EnemyMesh,
    { from, enemy, alpha, step, frameTime, camera, tuning: tunings, player }: DrawParams,
  ) {
    const { root, materials, glowing, casters, signal, figure, bar, fill } = mesh;
    const tuning = tunings[enemy.type];
    const up = enemy.downFor === null;
    // A respawn jumps: don't slide across the map from where it went down. A body a blast threw
    // slides, as it does up.
    const walked = from.downFor === null || !up;
    const start = walked ? from.position : enemy.position;
    root.position.set(
      start.x + (enemy.position.x - start.x) * alpha,
      start.y + (enemy.position.y - start.y) * alpha,
      start.z + (enemy.position.z - start.z) * alpha,
    );

    const turn = Math.atan2(
      Math.sin(enemy.facing - root.rotation.y),
      Math.cos(enemy.facing - root.rotation.y),
    );
    root.rotation.y += turn * (1 - Math.pow(1 - TURN_FOLLOW, frameTime));

    const stance = enemyStance(enemy);

    if (figure) {
      figure.body.scale.setScalar(tuning.height / figure.size);
      figure.body.rotation.y = THREE.MathUtils.degToRad(tuning.turn);
      figure.height = tuning.height;
      figure.animator.sync({
        motion: {
          velocity: {
            x: (enemy.position.x - start.x) / step,
            y: 0,
            z: (enemy.position.z - start.z) / step,
          },
          facing: enemy.facing,
          // Thrown by a blast, it is off its feet: in the air's pose, not walking where it slides.
          grounded: !offItsFeet(enemy),
        },
        alive: up,
        frameTime,
        // With no walk backward, backing off is the walk played backward: the walk's stride.
        tuning: { ...tuning, backStride: tuning.stride },
        // In a fight it moves as the clips made with the weapon up have it, if its model has any.
        aiming: stance === 'aimed',
      });
    }

    // Down: a model with a death clip falls, and fades away just before it comes back; anything
    // else squashes into the floor and fades. Up: it pops in after (re)appearing.
    const falls = figure?.animator.hasDeath() ?? false;
    const collapse = up || falls ? 0 : Math.min(1, (enemy.downFor ?? 0) / ENEMY.downDuration);
    const opacity = falls
      ? Math.min(1, Math.max(0, (tuning.respawnDelay - (enemy.downFor ?? 0)) / FADE_OUT))
      : 1 - collapse;
    const pop = Math.min(1, enemy.age / POP_IN);
    const size = up ? Math.max(0.001, easeOutBack(pop)) : 1;
    root.scale.set(
      size * (1 + collapse * 0.4),
      size * Math.max(0.05, 1 - collapse),
      size * (1 + collapse * 0.4),
    );
    // Cut up, its pieces are drawn in its place (`engine/fragments.ts`).
    root.visible = !enemy.sliced && opacity > 0;

    // Its weapon, after the clips and once it stands where it is drawn: on the player while it
    // winds up and while it fires its burst (it sees them), on where it believes they are while
    // it fights, otherwise carried.
    const firing = enemy.windup !== null || enemy.burst !== null;
    const known = firing ? player : enemy.lastSeen;
    const target = known && chestOf(known);
    const round = target
      ? root.worldToLocal(new THREE.Vector3(target.x, target.y, target.z))
      : null;
    // What is behind it or far off to one side is not aimed at: the weapon is kept ready.
    const inFront = round !== null && Math.abs(Math.atan2(round.x, round.z)) <= WEAPON.aimTurn;
    mesh.armament.sync({
      stance: stance === 'aimed' && !inFront ? 'ready' : stance,
      target,
      alive: up,
      frameTime,
    });

    // A hit flashes it white for a moment.
    const flash = enemy.hurt / ENEMY.hurtFlash;
    for (const material of materials) {
      material.emissive.setScalar(flash * 0.8);
      showOpacity(material, opacity);
    }
    for (const material of glowing) {
      showOpacity(material, opacity);
    }
    for (const caster of casters) {
      caster.castShadow = opacity === 1;
    }

    // Winding up: the eye (or the light over its head) swells and flares white-hot, and stays so
    // while its burst lasts.
    const windup =
      enemy.burst !== null
        ? 1
        : enemy.windup === null
          ? 0
          : Math.min(1, enemy.windup / tuning.windup);
    signal.material.color.copy(EYE_COLORS[enemy.mood]).lerp(WINDUP_COLOR, windup);
    if (figure) {
      // A fallen body shows no mood.
      signal.visible = up;
      signal.position.y = tuning.height + MARKER.above;
      signal.rotation.y += MARKER.spin * frameTime;
      signal.scale.setScalar(1 + windup * 1.2);
    } else {
      signal.scale.set(1 + windup * 0.6, 1 + windup * 1.5, 1);
    }

    // The health bar shows once it has been hurt, while it is up.
    bar.visible = up && enemy.health < tuning.health;
    if (bar.visible) {
      const height = figure ? tuning.height + MARKER.above + MARKER.size : ENEMY.height;
      bar.position.set(root.position.x, root.position.y + height + BAR.above, root.position.z);
      bar.quaternion.copy(camera.quaternion);
      fill.scale.x = enemy.health / tuning.health;
    }
  }

  return {
    solid(id, at) {
      const mesh = meshes.get(id);

      if (!mesh) {
        return null;
      }

      mesh.root.position.set(at.position.x, at.position.y, at.position.z);
      mesh.root.updateMatrixWorld(true);

      const { figure } = mesh;
      if (!figure) {
        return { root: mesh.root, parts: mesh.parts };
      }

      // Posing a model for the laser costs: only once a ray comes into its box, once a step.
      figure.fresh = false;
      const reach = figure.reach * figure.height * mesh.root.scale.x + 0.1;
      const { x, y, z } = mesh.root.position;
      const bounds = new THREE.Box3(
        new THREE.Vector3(x - reach, y, z - reach),
        new THREE.Vector3(x + reach, y + figure.height * mesh.root.scale.y * 1.05, z + reach),
      );

      return {
        root: mesh.root,
        parts: mesh.parts,
        bounds,
        prepare() {
          if (!figure.fresh) {
            for (const pose of figure.posed) {
              pose.update();
            }
            figure.fresh = true;
          }
        },
      };
    },

    want(types) {
      for (const type of types) {
        load(type);
      }
    },

    sync({ previous, current, alpha, step, frameTime, camera, tuning, player = null }) {
      for (const enemy of current) {
        load(enemy.type);
        let mesh = meshes.get(enemy.id);

        // Back as another type: another body.
        if (mesh && mesh.type !== enemy.type) {
          remove(enemy.id);
          mesh = undefined;
        }
        if (!mesh) {
          mesh = create(enemy);
          meshes.set(enemy.id, mesh);
        }

        const from = previous.find((p) => p.id === enemy.id) ?? enemy;
        draw(mesh, { from, enemy, alpha, step, frameTime, camera, tuning, player });
      }
    },

    fire(id) {
      meshes.get(id)?.armament.fire();
    },

    muzzle(id) {
      return meshes.get(id)?.armament.muzzle() ?? null;
    },

    dispose() {
      disposed = true;
      for (const release of releases.splice(0)) {
        release();
      }
      for (const id of meshes.keys()) {
        remove(id);
      }
      shapes.dispose();

      for (const model of loaded.values()) {
        model.letGo?.();
        disposeObject(model.fitted.scene);
        for (const wreck of model.wrecks.values()) {
          wreck.dispose();
        }
      }

      for (const geometry of [
        bodyGeometry,
        headGeometry,
        eyeGeometry,
        markerGeometry,
        barGeometry,
        fillGeometry,
      ]) {
        geometry.dispose();
      }
      const robots = Object.values(robotWrecks).flatMap(({ body, head }) => [body, head]);
      const weapons = Object.values(weaponWrecks).flatMap(({ body, glow }) => [body, glow]);
      for (const material of [barMaterial, fillMaterial, wreckEye, ...robots, ...weapons]) {
        material.dispose();
      }
    },
  };
}
