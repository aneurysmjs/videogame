import * as THREE from 'three';
import type { Sliceable } from '@/modules/game/engine/fragments';
import { firstHit, type RayReach } from '@/modules/game/engine/meshRay';
import type { BeamContact, CutTarget, ShownBeam } from '@/modules/game/lib/laser';
import type { Vec3 } from '@/modules/game/lib/level';
import type { ShotStyle } from '@/modules/game/lib/shooting';
import type { Quat } from '@/modules/game/lib/vec3';

/**
 * The three.js side of a laser beam: finding where a ray meets the actual meshes (not their
 * boxes), and drawing the beam. What the beam is, how far it goes and what it cuts are decided in
 * `lib/laser.ts`; this knows nothing about who fires it, so a drone's beam would be another
 * `createLaserBeam` with another style.
 */

/** Something the beam can meet: a solid on screen, and what it is to the game. */
export interface BeamSolid {
  target: CutTarget;
  solid: Sliceable;
}

/** Where a ray first meets a solid's surface, in the world. */
export interface BeamHit {
  target: CutTarget;
  solid: Sliceable;
  distance: number;
  point: Vec3;
}

export interface BeamStyle {
  /** The colour of the glow round the white-hot core, and of the light it throws. */
  color: string;
  sparkColor: string;
  /** Thickness of the core. The glow is a few times wider. */
  width: number;
}

/**
 * A cutting beam with no laser to say how it looks (`beamStyleOf` gives one from its weapon's
 * shot): violet, so it is told apart from every shot in the game.
 */
export const CUTTER: BeamStyle = { color: '#c45cff', sparkColor: '#ffd9a8', width: 0.035 };

/**
 * How a laser's beam looks, from its weapon's `shot`: its `color` the glow and the light, its
 * `impactColor` the sparks where it lands, its `width` the core. A beam has no length nor impact
 * of its own: its weapon's `length` and `impactSize` are not read.
 */
export function beamStyleOf({ color, impactColor, width }: ShotStyle): BeamStyle {
  return { color, sparkColor: impactColor, width };
}

export interface LaserBeamMeetParams {
  origin: Vec3;
  direction: Vec3;
  near: number;
  far: number;
  solids: readonly BeamSolid[];
}

/** A cut as the burst along it is drawn: its outline, in the frame it was made in (`SlicedSolid`). */
export interface CutBurst {
  /** A ring each, three numbers a point, closing on its first. */
  outline: readonly Float64Array[];
  position: Vec3;
  orientation: Quat;
}

export interface LaserBeamView {
  /**
   * Where a ray (unit `direction`) first meets the surface of one of `solids`, between `near` and
   * `far` along it. The solids must be in place (their world matrices current). `null` when it
   * meets none.
   */
  meet(ray: LaserBeamMeetParams): BeamHit | null;
  /** Draw the beam, or nothing for `null`. `frameTime` moves the sparks and the flicker. */
  sync(beam: ShownBeam | null, frameTime: number): void;
  /**
   * A cut was made: sparks fly off its whole edge, and a bright line runs along it for a moment
   * (R5), moved on by the next `sync`s.
   */
  burst(cut: CutBurst): void;
  dispose(): void;
}

/**
 * A hit as the weapon wants it: in the solid's own frame (where its root is and how it is turned,
 * the same frame `sliceSolid` cuts in), so a solid that moves under the beam is traced properly.
 */
export function contactOf(hit: BeamHit, direction: Vec3): BeamContact {
  const position = new THREE.Vector3();
  const orientation = new THREE.Quaternion();
  hit.solid.root.matrixWorld.decompose(position, orientation, new THREE.Vector3());
  const toFrame = orientation.invert();
  const point = new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z)
    .sub(position)
    .applyQuaternion(toFrame);
  const along = new THREE.Vector3(direction.x, direction.y, direction.z).applyQuaternion(toFrame);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(toFrame);

  return {
    target: hit.target,
    point: { x: point.x, y: point.y, z: point.z },
    direction: { x: along.x, y: along.y, z: along.z },
    up: { x: up.x, y: up.y, z: up.z },
  };
}

/** The burst along a cut (R5). */
const BURST = {
  /** The most sparks one cut throws: past it, from every second point of its edge, or third… */
  most: 96,
  /** How fast its sparks fly, as a share of the beam's. */
  speed: 0.7,
  /** The line along the edge: how thick, and the seconds it takes to go out. */
  width: 0.014,
  life: 0.15,
  /** The most pieces of line at once: two cuts' worth. */
  lines: 192,
} as const;

const SPARKS = {
  /** The most on screen at once (the beam's and a burst's), and how many fly off each second the
   * beam is on something. */
  limit: 64 + BURST.most,
  rate: 110,
  /** Seconds one lasts, at most. */
  life: 0.35,
  speed: 3.2,
  gravity: 9,
  size: 0.035,
} as const;
/** How fast the glow flickers, in radians per second. */
const FLICKER = 47;
const UP = new THREE.Vector3(0, 1, 0);
const UNIT = new THREE.Vector3(1, 1, 1);

interface Spark {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  /** Seconds it has left; 0 or less is a free slot. */
  left: number;
}

/** A piece of the line along a cut. */
interface Chord {
  from: THREE.Vector3;
  to: THREE.Vector3;
  /** Seconds it has left; 0 or less is a free slot. */
  left: number;
}

/**
 * Finds what a beam meets and draws it: a white-hot core in a glow, a flare at each end, sparks
 * and a light where it lands. Everything is made once and kept; with the beam off it is hidden.
 */
export function createLaserBeam(scene: THREE.Scene, style: BeamStyle = CUTTER): LaserBeamView {
  const reach: RayReach = { ray: new THREE.Ray(), near: 0, far: 0 };

  // A bar along +y, one unit long: scaled to the beam's length and turned along it.
  const barGeometry = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
  const flareGeometry = new THREE.SphereGeometry(1, 12, 8);
  const sparkGeometry = new THREE.BoxGeometry(SPARKS.size, SPARKS.size, SPARKS.size * 3);
  // Unlit, so they read as light whatever the lighting.
  const coreMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const glowMaterial = new THREE.MeshBasicMaterial({
    color: style.color,
    transparent: true,
    opacity: 0.4,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flareMaterial = new THREE.MeshBasicMaterial({
    color: style.color,
    transparent: true,
    opacity: 0.75,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sparkMaterial = new THREE.MeshBasicMaterial({ color: style.sparkColor });
  // A unit box, laid along each piece of the line.
  const lineGeometry = new THREE.BoxGeometry(1, 1, 1);
  const lineMaterial = new THREE.MeshBasicMaterial({
    color: style.sparkColor,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const core = new THREE.Mesh(barGeometry, coreMaterial);
  const glow = new THREE.Mesh(barGeometry, glowMaterial);
  const muzzle = new THREE.Mesh(flareGeometry, flareMaterial);
  const impact = new THREE.Mesh(flareGeometry, flareMaterial);
  const hotSpot = new THREE.Mesh(flareGeometry, coreMaterial);
  const sparkMesh = new THREE.InstancedMesh(sparkGeometry, sparkMaterial, SPARKS.limit);
  sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // They fly anywhere; the bounds of an instanced mesh are those of its first frame.
  sparkMesh.frustumCulled = false;
  sparkMesh.count = 0;
  const lineMesh = new THREE.InstancedMesh(lineGeometry, lineMaterial, BURST.lines);
  lineMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  lineMesh.frustumCulled = false;
  lineMesh.count = 0;
  // Always in the scene, dark when the beam is off: adding or removing a light makes every
  // material compile again, which is a hitch at the moment the beam comes on.
  const light = new THREE.PointLight(style.color, 0, 6, 2);

  const drawn = new THREE.Group();
  drawn.add(core, glow, muzzle, impact, hotSpot);
  drawn.visible = false;
  scene.add(drawn, sparkMesh, lineMesh, light);

  const sparks: Spark[] = Array.from({ length: SPARKS.limit }, () => ({
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    left: 0,
  }));
  const chords: Chord[] = Array.from({ length: BURST.lines }, () => ({
    from: new THREE.Vector3(),
    to: new THREE.Vector3(),
    left: 0,
  }));
  /** Sparks owed: the rate adds a fraction each frame. */
  let owed = 0;
  let time = 0;
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const along = new THREE.Vector3();
  const back = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const placed = new THREE.Object3D();
  const frame = new THREE.Matrix4();
  const corner = new THREE.Vector3();
  const nextCorner = new THREE.Vector3();
  const middle = new THREE.Vector3();
  const out = new THREE.Vector3();
  const frameTurn = new THREE.Quaternion();

  /** One spark from `at`, off toward `back` and to every side, at `speed` of the beam's. */
  function throwSpark(at: THREE.Vector3, back: THREE.Vector3, speed = 1) {
    const spark = sparks.find((candidate) => candidate.left <= 0);

    if (!spark) {
      return;
    }

    spark.position.copy(at);
    // Back toward where the beam comes from, and out to every side.
    spark.velocity
      .set(Math.random() - 0.5, Math.random() - 0.2, Math.random() - 0.5)
      .multiplyScalar(2)
      .addScaledVector(back, 0.8)
      .normalize()
      .multiplyScalar(SPARKS.speed * speed * (0.4 + Math.random() * 0.6));
    spark.left = SPARKS.life * (0.5 + Math.random() * 0.5);
  }

  function moveSparks(frameTime: number) {
    let count = 0;

    for (const spark of sparks) {
      if (spark.left <= 0) {
        continue;
      }

      spark.left -= frameTime;
      spark.velocity.y -= SPARKS.gravity * frameTime;
      spark.position.addScaledVector(spark.velocity, frameTime);

      if (spark.left <= 0 || spark.position.y < 0) {
        spark.left = 0;
        continue;
      }

      // A streak along its flight that shrinks as it dies.
      placed.position.copy(spark.position);
      placed.lookAt(to.copy(spark.position).add(spark.velocity));
      placed.scale.setScalar(Math.min(1, spark.left / (SPARKS.life * 0.5)));
      placed.updateMatrix();
      sparkMesh.setMatrixAt(count, placed.matrix);
      count += 1;
    }

    sparkMesh.count = count;
    sparkMesh.instanceMatrix.needsUpdate = true;
  }

  function lineUp(from: THREE.Vector3, to: THREE.Vector3) {
    const chord = chords.find((candidate) => candidate.left <= 0);

    if (chord) {
      chord.from.copy(from);
      chord.to.copy(to);
      chord.left = BURST.life;
    }
  }

  /** The line along each cut, thinning as it goes out. */
  function moveLines(frameTime: number) {
    let count = 0;

    for (const chord of chords) {
      if (chord.left <= 0) {
        continue;
      }

      chord.left -= frameTime;
      if (chord.left <= 0) {
        continue;
      }

      const width = BURST.width * (chord.left / BURST.life);
      placed.position.addVectors(chord.from, chord.to).multiplyScalar(0.5);
      placed.lookAt(chord.to);
      placed.scale.set(width, width, chord.from.distanceTo(chord.to) + width);
      placed.updateMatrix();
      lineMesh.setMatrixAt(count, placed.matrix);
      count += 1;
    }

    lineMesh.count = count;
    lineMesh.instanceMatrix.needsUpdate = true;
  }

  return {
    meet({ origin, direction, near, far, solids }) {
      if (solids.length === 0 || far <= near) {
        return null;
      }

      reach.ray.origin.set(origin.x, origin.y, origin.z);
      reach.ray.direction.set(direction.x, direction.y, direction.z);
      reach.near = near;
      reach.far = far;

      let nearest: BeamHit | null = null;

      for (const { target, solid } of solids) {
        if (solid.bounds && !reach.ray.intersectsBox(solid.bounds)) {
          continue;
        }

        solid.prepare?.();
        for (const { mesh } of solid.parts) {
          const hit = firstHit(mesh, reach);

          if (hit && (!nearest || hit.distance < nearest.distance)) {
            nearest = {
              target,
              solid,
              distance: hit.distance,
              point: { x: hit.point.x, y: hit.point.y, z: hit.point.z },
            };
          }
        }
      }

      return nearest;
    },

    sync(beam, frameTime) {
      time += frameTime;
      drawn.visible = beam !== null;
      light.intensity = 0;

      if (beam) {
        from.set(beam.origin.x, beam.origin.y, beam.origin.z);
        to.set(beam.end.x, beam.end.y, beam.end.z);
        along.subVectors(to, from);
        const reach = along.length();

        if (reach < 1e-4) {
          drawn.visible = false;
        } else {
          along.divideScalar(reach);
          turn.setFromUnitVectors(UP, along);
          const flicker = 1 + 0.18 * Math.sin(time * FLICKER) * Math.sin(time * FLICKER * 0.37);

          for (const [bar, width] of [
            [core, style.width],
            [glow, style.width * 3.2 * flicker],
          ] as const) {
            bar.position.copy(from).addScaledVector(along, reach / 2);
            bar.quaternion.copy(turn);
            bar.scale.set(width, reach, width);
          }

          muzzle.position.copy(from);
          muzzle.scale.setScalar(style.width * 3.5 * flicker);

          impact.visible = beam.striking;
          hotSpot.visible = beam.striking;
          if (beam.striking) {
            impact.position.copy(to);
            impact.scale.setScalar(style.width * 6.5 * flicker);
            hotSpot.position.copy(to);
            hotSpot.scale.setScalar(style.width * 2.2);
            // A little short of the surface, so the light falls on it rather than inside it.
            light.position.copy(to).addScaledVector(along, -0.25);
            light.intensity = 9 * flicker;

            owed += SPARKS.rate * frameTime;
            back.copy(along).negate();
            for (; owed >= 1; owed -= 1) {
              throwSpark(to, back);
            }
          }
        }
      }

      moveSparks(frameTime);
      moveLines(frameTime);
    },

    burst({ outline, position, orientation }) {
      frameTurn.set(orientation.x, orientation.y, orientation.z, orientation.w);
      frame.compose(corner.set(position.x, position.y, position.z), frameTurn, UNIT);

      // The outline's own points, every one or every few, to keep to the most.
      const total = outline.reduce((sum, ring) => sum + ring.length / 3, 0);
      const stride = Math.max(1, Math.ceil(total / BURST.most));

      for (const ring of outline) {
        const count = ring.length / 3;
        // Off the edge, away from the middle of its ring.
        middle.set(0, 0, 0);
        for (let at = 0; at < count; at++) {
          middle.add(corner.fromArray(ring, at * 3));
        }
        middle.divideScalar(count).applyMatrix4(frame);

        for (let at = 0; at < count; at += stride) {
          corner.fromArray(ring, at * 3).applyMatrix4(frame);
          nextCorner
            .fromArray(ring, (Math.min(at + stride, count) % count) * 3)
            .applyMatrix4(frame);
          lineUp(corner, nextCorner);
          out.subVectors(corner, middle);
          if (out.lengthSq() < 1e-12) {
            out.copy(UP);
          }
          throwSpark(corner, out.normalize(), BURST.speed);
        }
      }
    },

    dispose() {
      scene.remove(drawn, sparkMesh, lineMesh, light);
      sparkMesh.dispose();
      lineMesh.dispose();
      for (const geometry of [barGeometry, flareGeometry, sparkGeometry, lineGeometry]) {
        geometry.dispose();
      }
      for (const material of [
        coreMaterial,
        glowMaterial,
        flareMaterial,
        sparkMaterial,
        lineMaterial,
      ]) {
        material.dispose();
      }
    },
  };
}
