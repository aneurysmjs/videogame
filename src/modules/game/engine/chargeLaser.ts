import * as THREE from 'three';
import type { ChargeLaser } from '@/modules/game/lib/charge';
import type { WeaponDefinition } from '@/modules/game/lib/content';
import type { Vec3 } from '@/modules/game/lib/level';
import type { Charging } from '@/modules/game/lib/step/state';

/**
 * Drawing the warning laser of a weapon she charges, and nothing else: the line the step gives
 * (`GameState.charging`'s `laser`, to the first thing on her aim, as the shot will go), from her
 * muzzle where the weapon is drawn. Where it ends is decided in the rules
 * (`lib/step/parts/weapon.ts`, with the hitscan's `scanLine`); nothing drawn here is read by a
 * rule, and it hits nothing.
 */

export interface ChargeLaserViewParams {
  /** The weapons there are: each one's charge says how its laser looks (`ChargeTuning.laser`). */
  weapons: readonly WeaponDefinition[];
}

export interface ChargeLaserFrame {
  /** What she charges, or `null`: the laser is drawn only while it has a line. */
  charging: Charging | null;
  /** Her muzzle where the weapon is drawn (`CharacterView.muzzle`). */
  muzzle: Vec3;
  /** Seconds of game time since the last frame: what moves its pulse. */
  elapsed: number;
}

export interface ChargeLaserView {
  sync(frame: ChargeLaserFrame): void;
  dispose(): void;
}

/** How the laser grows with the charge. */
const LOOK = {
  /** Its brightness at the start of a charge and full: a share of its colour. */
  dim: 0.35,
  bright: 1,
  /** The glow round the core, as wide as the core times this. */
  glow: 3,
  glowOpacity: 0.28,
  /** The spot where it lands, as wide as the core times this. */
  spot: 3.5,
  /** Its pulse, in radians a second: slow at the start, quick near full. */
  slowPulse: 8,
  quickPulse: 40,
  /** How much of its brightness the pulse takes away, at most. */
  pulse: 0.25,
} as const;
const UP = new THREE.Vector3(0, 1, 0);

/**
 * The warning laser: a thin core in a faint glow, a line a pixel wide (seen however far it goes),
 * and a spot where it lands. Each grows brighter and pulses quicker as the charge fills. Made once
 * and kept; hidden while nothing charges.
 */
export function createChargeLaserView(
  scene: THREE.Object3D,
  { weapons }: ChargeLaserViewParams,
): ChargeLaserView {
  const looks = new Map<string, ChargeLaser>(
    weapons.flatMap(({ id, charge }) => (charge?.laser ? [[id, charge.laser] as const] : [])),
  );
  // A bar along +y, one unit long: scaled to the laser's length and turned along it.
  const barGeometry = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
  const spotGeometry = new THREE.SphereGeometry(1, 10, 6);
  const lineGeometry = new THREE.BufferGeometry();
  const ends = new Float32Array(6);
  lineGeometry.setAttribute('position', new THREE.BufferAttribute(ends, 3));
  // Unlit, so it reads as light whatever the lighting. The core and the line are laid over what
  // is behind them, so they stay their colour on a bright floor (added, red on green is peach);
  // the glow and the spot are added, a light round them.
  const laid = { transparent: true, depthWrite: false } as const;
  const additive = { ...laid, blending: THREE.AdditiveBlending } as const;
  const coreMaterial = new THREE.MeshBasicMaterial({ ...laid });
  const glowMaterial = new THREE.MeshBasicMaterial({ ...additive });
  const lineMaterial = new THREE.LineBasicMaterial({ ...laid });
  const spotMaterial = new THREE.MeshBasicMaterial({ ...additive });

  const core = new THREE.Mesh(barGeometry, coreMaterial);
  const glow = new THREE.Mesh(barGeometry, glowMaterial);
  const line = new THREE.Line(lineGeometry, lineMaterial);
  // Its bounds move every frame.
  line.frustumCulled = false;
  const spot = new THREE.Mesh(spotGeometry, spotMaterial);
  const drawn = new THREE.Group();
  drawn.add(core, glow, line, spot);
  drawn.visible = false;
  scene.add(drawn);

  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const along = new THREE.Vector3();
  const colour = new THREE.Color();
  /** The weapon whose colour the materials have. */
  let coloured: string | null = null;
  let time = 0;

  /** Give the materials the colour of `weapon`'s laser, once each time the weapon changes. */
  function colourFor(weapon: string, look: ChargeLaser) {
    if (coloured === weapon) {
      return;
    }
    coloured = weapon;
    colour.set(look.color);
    for (const material of [coreMaterial, glowMaterial, lineMaterial, spotMaterial]) {
      material.color.copy(colour);
    }
  }

  /**
   * Lay `bar` from `from` along `along`, `reach` long and `width` thick (metres). Three numbers,
   * not an object: it runs twice a frame, and allocates nothing.
   */
  function layBar(bar: THREE.Mesh, width: number, reach: number) {
    bar.position.copy(from).addScaledVector(along, reach / 2);
    bar.quaternion.setFromUnitVectors(UP, along);
    bar.scale.set(width, reach, width);
  }

  return {
    sync({ charging, muzzle, elapsed }) {
      time += elapsed;
      const laser = charging?.laser ?? null;
      const look = charging && looks.get(charging.weapon);

      drawn.visible = false;
      if (!laser || !look) {
        return;
      }

      from.set(muzzle.x, muzzle.y, muzzle.z);
      to.set(laser.end.x, laser.end.y, laser.end.z);
      along.subVectors(to, from);
      const reach = along.length();
      if (reach < 1e-4) {
        return;
      }

      drawn.visible = true;
      colourFor(charging.weapon, look);
      along.divideScalar(reach);
      const share = charging.share;
      const pulse =
        1 -
        LOOK.pulse *
          share *
          (0.5 +
            0.5 * Math.sin(time * (LOOK.slowPulse + (LOOK.quickPulse - LOOK.slowPulse) * share)));
      const brightness = (LOOK.dim + (LOOK.bright - LOOK.dim) * share) * pulse;

      layBar(core, look.width, reach);
      layBar(glow, look.width * LOOK.glow, reach);
      coreMaterial.opacity = brightness;
      glowMaterial.opacity = LOOK.glowOpacity * brightness;
      lineMaterial.opacity = brightness;
      spotMaterial.opacity = brightness;

      ends[0] = from.x;
      ends[1] = from.y;
      ends[2] = from.z;
      ends[3] = to.x;
      ends[4] = to.y;
      ends[5] = to.z;
      lineGeometry.attributes.position.needsUpdate = true;

      spot.visible = laser.striking;
      if (laser.striking) {
        // A little short of the surface, so it is not lost inside it.
        spot.position.copy(to).addScaledVector(along, -look.width);
        spot.scale.setScalar(look.width * LOOK.spot);
      }
    },

    dispose() {
      scene.remove(drawn);
      for (const geometry of [barGeometry, spotGeometry, lineGeometry]) {
        geometry.dispose();
      }
      for (const material of [coreMaterial, glowMaterial, lineMaterial, spotMaterial]) {
        material.dispose();
      }
    },
  };
}
