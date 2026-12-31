import * as THREE from 'three';
import { asInterface } from '@/modules/game/engine/layers';
import { createParticles } from '@/modules/game/engine/particles';
import type { WeaponDefinition } from '@/modules/game/lib/content';
import { arcAhead } from '@/modules/game/lib/grenades';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import {
  type Ground,
  pointsAlong,
  type Targeting,
  targetingBetween,
} from '@/modules/game/lib/salvo';
import { findWeapon } from '@/modules/game/lib/weaponRegistry';

/** How the circle on the ground is drawn. */
const CIRCLE = {
  /** Points round it. */
  segments: 96,
  /** Across its band, metres. */
  band: 0.14,
  /** Rows of points from its middle to the band, so what is inside it is cut to its ground too. */
  rows: 4,
  /** The most surfaces it lies on at once: the floor, and the tops of the blocks it reaches. */
  surfaces: 16,
  /** Metres over the ground: lying on it, they would fight for the same pixels. */
  lift: 0.04,
  /** How solid its band is, and what is inside it: from its middle out to the band. */
  solid: { band: 0.95, middle: 0.06, inside: 0.2 },
  /** How solid it is through what stands in front of it, of the above: it is never lost. */
  hidden: 0.3,
  /** Seconds it takes to come in, and to fade once it is over. */
  fade: { in: 0.08, out: 0.25 },
} as const;

/** How the arc is drawn: dots along it, going the way the grenade will. */
const ARC = {
  /** Metres between two, and how many there are at most. */
  spacing: 0.5,
  most: 96,
  /** Metres from the muzzle that they begin, clear of the weapon. */
  from: 0.5,
  /** Metres a second they go along it. */
  speed: 3,
  /** Across, metres, and the one where it lands. */
  size: 0.16,
  end: 0.45,
  solid: 0.95,
} as const;

export interface TargetingSyncParams {
  /** The salvo's circle and arc, or a throw's arc, as the last step left them; `null` with none. */
  targeting: Targeting | null;
  /** As that step began: they are drawn between the two. */
  before: Targeting | null;
  /** How far the frame is from `before` (0) to `targeting` (1). */
  alpha: number;
  /** Game time since the last frame: fading and the dots go by it, still while paused. */
  elapsed: number;
  camera: THREE.Camera;
}

export interface TargetingView {
  /**
   * Draw the salvo being charged or sent: its circle on the ground, and the arc to it. Or the
   * grenade about to be thrown: its arc alone, to where it first lands (`Targeting.radius` 0).
   */
  sync(params: TargetingSyncParams): void;
  /** How many dots the arc is drawn with. */
  dots(): number;
  /** The circle's mesh, for tests. */
  circle: THREE.Mesh;
  dispose(): void;
}

export interface TargetingViewParams {
  /** The weapons there are: a salvo is drawn in its launcher's shot's colours. */
  weapons: readonly WeaponDefinition[];
  /** The floor, where the circle ends, and what stands on it, where the arc does too. */
  ground: Ground;
}

/** A row of points round the circle: how far out, and how solid. */
interface Row {
  out: number;
  alpha: number;
}

/** The circle's rows, from its middle out: what is inside it, then its band, sharp on both sides. */
function rowsOf(radius: number): Row[] {
  const { band, middle, inside } = CIRCLE.solid;
  const inner = Math.max(0, radius - CIRCLE.band);
  const filling = Array.from({ length: CIRCLE.rows + 1 }, (_, n): Row => {
    const share = n / CIRCLE.rows;

    return { out: inner * share, alpha: middle + (inside - middle) * share * share };
  });

  return [...filling, { out: inner, alpha: band }, { out: radius, alpha: band }];
}

/** How many rows `rowsOf` gives, whatever the radius. */
const ROWS = CIRCLE.rows + 3;

/** How many points the circle has on each surface. */
const POINTS = ROWS * CIRCLE.segments;

/** Discs of points, `ROWS` rows each, one a surface: put where they go each frame. */
function discs(): THREE.BufferGeometry {
  const { segments, surfaces } = CIRCLE;
  const geometry = new THREE.BufferGeometry();
  for (const [name, width] of [
    ['position', 3],
    ['color', 4],
  ] as const) {
    const points = new Float32Array(surfaces * POINTS * width);
    const attribute = new THREE.BufferAttribute(points, width);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
  }

  const index: number[] = [];
  for (let surface = 0; surface < surfaces; surface++) {
    for (let row = 0; row + 1 < ROWS; row++) {
      for (let n = 0; n < segments; n++) {
        const next = (n + 1) % segments;
        const start = surface * POINTS + row * segments;
        const [a, b] = [start + n, start + next];
        index.push(a, b, a + segments, b, b + segments, a + segments);
      }
    }
  }
  geometry.setIndex(index);

  return geometry;
}

/** What one surface's disc takes of the index. */
const INDICES = (ROWS - 1) * CIRCLE.segments * 6;

/** Something level the circle lies on, and is cut to: the floor, or the top of a block. */
interface Surface {
  y: number;
  min: Pick<Vec3, 'x' | 'z'>;
  max: Pick<Vec3, 'x' | 'z'>;
}

/** The blocks a circle reaches: those its own box touches. */
function blocksNear({ center, radius }: Targeting, blocks: readonly Box[]): Box[] {
  return blocks.filter(
    ({ min, max }) =>
      min.x < center.x + radius &&
      max.x > center.x - radius &&
      min.z < center.z + radius &&
      max.z > center.z - radius,
  );
}

/** Whether a block stands on `at`, hiding the surface there. */
function isCovered({ x, y, z }: Vec3, blocks: readonly Box[]): boolean {
  return blocks.some(
    ({ min, max }) => x > min.x && x < max.x && z > min.z && z < max.z && min.y <= y && max.y > y,
  );
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Draws a salvo being charged or sent (`lib/salvo.ts`): the circle its grenades are aimed inside,
 * and while it charges the arc one would fly to the middle of it.
 *
 * The circle lies on the ground: a disc on the floor, left out under what stands there, and one on
 * the top of each block it reaches, cut to the block's edges. So it follows what it goes over,
 * never sinks into it, and hangs down no wall. It is drawn twice over the same points: as it is,
 * and faintly through whatever is in front, so a wall never hides it whole. It goes from its launcher's shot's colour to its blast's as it charges, and stays, in
 * that, until the last grenade has left. The arc is `arcAhead` from the very velocity the step
 * would send a grenade at, so it is the shot's own, drawn in a layer of particles: dots going the
 * grenade's way, and one where it lands. Three draw calls in all, none with no salvo.
 *
 * A grenade she throws by hand (`lib/throw.ts`) has no circle, its radius 0: its arc alone is drawn,
 * the same way, up to the first thing it touches, and is gone as she lets go.
 */
export function createTargetingView(
  scene: THREE.Scene,
  { weapons, ground: { halfExtent, blocks } }: TargetingViewParams,
): TargetingView {
  const floor: Surface = {
    y: 0,
    min: { x: -halfExtent, z: -halfExtent },
    max: { x: halfExtent, z: halfExtent },
  };
  const geometry = discs();
  const look = {
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  } as const;
  const onTop = new THREE.MeshBasicMaterial(look);
  const through = new THREE.MeshBasicMaterial({ ...look, depthTest: false });
  const circle = new THREE.Mesh(geometry, onTop);
  const hidden = new THREE.Mesh(geometry, through);
  circle.name = 'salvo circle';
  hidden.name = 'salvo circle, hidden';
  for (const [mesh, order] of [
    [hidden, 1],
    [circle, 2],
  ] as const) {
    mesh.renderOrder = order;
    // Its points move every frame: bounds worked out once would be wrong in the next.
    mesh.frustumCulled = false;
    mesh.visible = false;
    scene.add(mesh);
  }
  const arc = createParticles(scene, { capacity: ARC.most, blend: 'mix', order: 3 });
  // The aim's aids are interface, not world: no pass of the pipeline touches them
  // (`engine/layers.ts`).
  asInterface(scene, circle, hidden, arc.mesh);

  const colour = new THREE.Color();
  const charged = new THREE.Color();
  /** The last salvo drawn: it fades where it was. */
  let last: Targeting | null = null;
  /** How far the circle has come in, 0 to 1. */
  let shown = 0;
  let time = 0;

  /** From its shot's colour to its blast's, by how far it has charged. */
  function tint({ weapon, charge }: Targeting) {
    const shot = findWeapon(weapons, weapon)?.shot;
    colour.set(shot?.color ?? '#ffffff');
    colour.lerp(charged.set(shot?.impactColor ?? '#ffffff'), charge);
  }

  function drawCircle(targeting: Targeting) {
    const { center, radius } = targeting;
    const near = blocksNear(targeting, blocks).slice(0, CIRCLE.surfaces - 1);
    const surfaces = [floor, ...near.map(({ min, max }): Surface => ({ y: max.y, min, max }))];
    const rows = rowsOf(radius);
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    const color = geometry.getAttribute('color') as THREE.BufferAttribute;

    let point = 0;
    for (const { y, min, max } of surfaces) {
      for (const { out, alpha } of rows) {
        for (let n = 0; n < CIRCLE.segments; n++) {
          const angle = (n / CIRCLE.segments) * 2 * Math.PI;
          // Past a surface's edge its points are brought back to it, where they cover nothing.
          const x = clamp(center.x + Math.cos(angle) * out, min.x, max.x);
          const z = clamp(center.z + Math.sin(angle) * out, min.z, max.z);
          position.setXYZ(point, x, y + CIRCLE.lift, z);
          color.setXYZW(
            point,
            colour.r,
            colour.g,
            colour.b,
            isCovered({ x, y, z }, near) ? 0 : alpha,
          );
          point++;
        }
      }
    }
    geometry.setDrawRange(0, surfaces.length * INDICES);
    for (const attribute of [position, color]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, point * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  function drawArc(lob: NonNullable<Targeting['lob']>) {
    const points = arcAhead({ ...lob, blocks });
    const along = (time * ARC.speed) % ARC.spacing;
    const dot = (at: Vec3, size: number) =>
      arc.add({ at, size, color: colour, opacity: ARC.solid });

    // Where it lands first: the dots past the layer's room are the far ones' loss, not its.
    dot(points[points.length - 1], ARC.end);
    for (const at of pointsAlong(points, ARC.spacing, ARC.from + along)) {
      dot(at, ARC.size);
    }
  }

  return {
    sync({ targeting, before, alpha, elapsed, camera }) {
      time += elapsed;
      const now = targeting && targetingBetween(before, targeting, alpha);
      last = now ?? last;
      shown = now
        ? Math.min(1, shown + elapsed / CIRCLE.fade.in)
        : Math.max(0, shown - elapsed / CIRCLE.fade.out);

      arc.clear();
      if (last && shown > 0) {
        tint(last);
        if (last.radius > 0) {
          drawCircle(last);
          onTop.opacity = shown;
          through.opacity = shown * CIRCLE.hidden;
        }
        if (now?.lob) {
          drawArc(now.lob);
        }
      } else {
        last = null;
      }
      arc.show(camera);
      const circled = last !== null && last.radius > 0;
      circle.visible = circled;
      hidden.visible = circled;
    },

    dots: () => arc.count(),

    circle,

    dispose() {
      scene.remove(circle, hidden);
      geometry.dispose();
      onTop.dispose();
      through.dispose();
      arc.dispose();
    },
  };
}
