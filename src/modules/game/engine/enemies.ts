import * as THREE from 'three';
import type { Sliceable, SolidPart } from '@/modules/game/engine/fragments';
import { ENEMY, type Enemy, type EnemyMood, type EnemyTuning } from '@/modules/game/lib/enemies';

export interface EnemyView {
  /**
   * An enemy as something a laser can cut: its meshes, put exactly where it stands now (between
   * steps it is drawn a little behind). `null` for one that has not been drawn yet.
   */
  solid(enemy: Enemy): Sliceable | null;
  /**
   * Draw the enemies between the last two physics steps (`alpha` 0 = `previous`, 1 = `current`),
   * with health bars turned to face `camera`. `frameTime` eases their turning; `tuning` says how
   * long a wind-up lasts and what full health is.
   */
  sync(frame: {
    previous: readonly Enemy[];
    current: readonly Enemy[];
    alpha: number;
    frameTime: number;
    camera: THREE.Camera;
    tuning: EnemyTuning;
  }): void;
  dispose(): void;
}

/** Fraction of a turn an enemy closes per second, like the character's. */
const TURN_FOLLOW = 0.9999;
/** Seconds a (re)appearing enemy takes to pop up to full size. */
const POP_IN = 0.35;
const BAR = { width: 0.8, height: 0.09, above: 0.35 } as const;
/** The eye tells you its mood: calm yellow, searching orange, fighting red. */
const EYE_COLORS: Record<EnemyMood, THREE.Color> = {
  patrol: new THREE.Color('#ffd23f'),
  search: new THREE.Color('#ff9f1c'),
  chase: new THREE.Color('#ff3b30'),
};
/** What the eye flares toward while winding up a shot: the warning to move. */
const WINDUP_COLOR = new THREE.Color('#fff4e0');

interface EnemyMesh {
  root: THREE.Group;
  /** Its own materials, because each enemy flashes and fades on its own. */
  materials: THREE.MeshStandardMaterial[];
  eye: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>;
  /** Its solids, and what their pieces are drawn with once it is cut up. */
  parts: SolidPart[];
  bar: THREE.Group;
  fill: THREE.Mesh;
}

/** An overshooting ease, so popping in has a little bounce. */
function easeOutBack(t: number): number {
  const c = 1.7;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
}

/**
 * Draws enemies as squat red robots with a glowing eye, built from primitives (no assets yet).
 * One mesh per enemy, kept for the whole game: going down and coming back only changes how it is
 * drawn. The state (`lib/enemies.ts`) is the only truth; this just reads it.
 */
export function createEnemyView(scene: THREE.Scene): EnemyView {
  const radius = ENEMY.width / 2;
  const headRadius = radius * 0.7;
  const bodyHeight = ENEMY.height - headRadius * 2 + 0.1;
  const bodyGeometry = new THREE.CylinderGeometry(radius * 0.75, radius, bodyHeight, 16);
  const headGeometry = new THREE.SphereGeometry(headRadius, 16, 12);
  const eyeGeometry = new THREE.BoxGeometry(headRadius * 1.2, 0.12, 0.1);
  const barGeometry = new THREE.PlaneGeometry(BAR.width, BAR.height);
  // Anchored at its left edge, so scaling x shrinks it toward the left like a health bar should.
  const fillGeometry = new THREE.PlaneGeometry(BAR.width, BAR.height).translate(
    BAR.width / 2,
    0,
    0,
  );
  const barMaterial = new THREE.MeshBasicMaterial({ color: '#1d1f24', depthWrite: false });
  const fillMaterial = new THREE.MeshBasicMaterial({ color: '#ff4f4f', depthWrite: false });
  // What the pieces of a cut-up enemy are drawn with. Not the enemy's own materials: those fade
  // and flash with it, and it is back on its feet while its pieces still lie about.
  const wreckBody = new THREE.MeshStandardMaterial({ color: '#d94c4c', roughness: 0.55 });
  const wreckHead = new THREE.MeshStandardMaterial({ color: '#a8323a', roughness: 0.4 });
  const wreckEye = new THREE.MeshStandardMaterial({ color: '#2b2d33', roughness: 0.3 });

  const meshes = new Map<number, EnemyMesh>();

  function create(enemy: Enemy): EnemyMesh {
    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: '#d94c4c',
      roughness: 0.55,
      transparent: true,
    });
    const headMaterial = new THREE.MeshStandardMaterial({
      color: '#a8323a',
      roughness: 0.4,
      transparent: true,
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
    }
    root.add(body, head, eye);
    root.rotation.y = enemy.facing;

    // Not a child of `root`: it faces the camera, not the way the enemy walks.
    const bar = new THREE.Group();
    const background = new THREE.Mesh(barGeometry, barMaterial);
    const fill = new THREE.Mesh(fillGeometry, fillMaterial);
    fill.position.set(-BAR.width / 2, 0, 0.001);
    bar.add(background, fill);

    scene.add(root, bar);

    return {
      root,
      materials: [bodyMaterial, headMaterial],
      eye,
      parts: [
        { mesh: body, surface: wreckBody },
        { mesh: head, surface: wreckHead },
        { mesh: eye, surface: wreckEye },
      ],
      bar,
      fill,
    };
  }

  function draw(
    mesh: EnemyMesh,
    {
      from,
      enemy,
      alpha,
      frameTime,
      camera,
      tuning,
    }: {
      from: Enemy;
      enemy: Enemy;
      alpha: number;
      frameTime: number;
      camera: THREE.Camera;
      tuning: EnemyTuning;
    },
  ) {
    const { root, materials, eye, bar, fill } = mesh;
    // A respawn jumps: don't slide across the map from where it went down.
    const start = from.downFor === null && enemy.downFor === null ? from.position : enemy.position;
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

    // Down: squash into the floor and fade. Up: pop in after (re)appearing.
    const collapse = enemy.downFor === null ? 0 : Math.min(1, enemy.downFor / ENEMY.downDuration);
    const pop = Math.min(1, enemy.age / POP_IN);
    const size = enemy.downFor === null ? Math.max(0.001, easeOutBack(pop)) : 1;
    root.scale.set(
      size * (1 + collapse * 0.4),
      size * Math.max(0.05, 1 - collapse),
      size * (1 + collapse * 0.4),
    );
    // Cut up, its pieces are drawn in its place (`engine/fragments.ts`).
    root.visible = !enemy.sliced && collapse < 1;

    // A hit flashes it white for a moment.
    const flash = enemy.hurt / ENEMY.hurtFlash;
    for (const material of materials) {
      material.emissive.setScalar(flash * 0.8);
      material.opacity = 1 - collapse;
      material.depthWrite = collapse === 0;
    }
    for (const child of root.children) {
      child.castShadow = collapse === 0;
    }

    // Winding up: the eye swells and flares white-hot.
    const windup = enemy.windup === null ? 0 : Math.min(1, enemy.windup / tuning.windup);
    eye.material.color.copy(EYE_COLORS[enemy.mood]).lerp(WINDUP_COLOR, windup);
    eye.scale.set(1 + windup * 0.6, 1 + windup * 1.5, 1);

    // The health bar shows once it has been hurt, while it is up.
    bar.visible = enemy.downFor === null && enemy.health < tuning.maxHealth;
    if (bar.visible) {
      bar.position.set(
        root.position.x,
        root.position.y + ENEMY.height + BAR.above,
        root.position.z,
      );
      bar.quaternion.copy(camera.quaternion);
      fill.scale.x = enemy.health / tuning.maxHealth;
    }
  }

  return {
    solid(enemy) {
      const mesh = meshes.get(enemy.id);

      if (!mesh) {
        return null;
      }

      mesh.root.position.set(enemy.position.x, enemy.position.y, enemy.position.z);
      mesh.root.updateMatrixWorld(true);

      return { root: mesh.root, parts: mesh.parts };
    },

    sync({ previous, current, alpha, frameTime, camera, tuning }) {
      for (const enemy of current) {
        let mesh = meshes.get(enemy.id);

        if (!mesh) {
          mesh = create(enemy);
          meshes.set(enemy.id, mesh);
        }

        const from = previous.find((p) => p.id === enemy.id) ?? enemy;
        draw(mesh, { from, enemy, alpha, frameTime, camera, tuning });
      }
    },

    dispose() {
      for (const { root, bar, materials, eye } of meshes.values()) {
        scene.remove(root, bar);
        for (const material of [...materials, eye.material]) {
          material.dispose();
        }
      }
      meshes.clear();

      for (const geometry of [bodyGeometry, headGeometry, eyeGeometry, barGeometry, fillGeometry]) {
        geometry.dispose();
      }
      for (const material of [barMaterial, fillMaterial, wreckBody, wreckHead, wreckEye]) {
        material.dispose();
      }
    },
  };
}
