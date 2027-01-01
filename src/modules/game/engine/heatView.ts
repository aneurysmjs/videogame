import * as THREE from 'three';
import { createParticles } from '@/modules/game/engine/particles';
import { chance } from '@/modules/game/lib/hash';
import { HEAT_LOOK, heatGlow, heatPuff, smokeDue } from '@/modules/game/lib/heatLook';
import type { WeaponKey } from '@/modules/game/lib/inventory';
import type { Vec3 } from '@/modules/game/lib/level';
import type { HerHeats } from '@/modules/game/lib/step/readouts';

/** How her weapon's heat is drawn: its smoke's pool and colours, and its muzzle's glow. */
const HEAT_COLOURS = {
  /** Some 60 at once, overheated at full heat: past it, the oldest puff is taken for the next. */
  puffs: 72,
  /** Smoke as it leaves the hot muzzle, pale and warm, and as it thins out, grey. */
  young: '#ddd2c6',
  old: '#55514e',
  /** The glow: a hot core at the muzzle, and red heat about it. Across, metres, at full heat. */
  core: '#ffc069',
  coreSize: 0.07,
  halo: '#ff3d14',
  haloSize: 0.3,
  /** How fast the glow flickers while it is overheated (a second), and by how much. */
  flicker: 17,
  flickerBy: 0.2,
} as const;

export interface HeatViewSyncParams {
  /** Her weapons' heat, by the key each is on (`herHeats`). */
  heats: HerHeats;
  /** The key of the weapon in her hand. */
  armed: WeaponKey;
  /** Whether the weapon in her hand is drawn there: not while she is down. */
  drawn: boolean;
  /** Where its muzzle is drawn, in the scene. */
  muzzle: Vec3;
  /** Game time since the last frame: the smoke goes by it, still while paused. */
  elapsed: number;
  /** The camera it is seen from: the puffs are drawn back to front. */
  camera: THREE.Camera;
}

export interface HeatView {
  /** Once a frame, after her weapon is drawn: smoke left and drawn, the glow put at its muzzle. */
  sync(params: HeatViewSyncParams): void;
  /** How many puffs of smoke are drawn. */
  puffs(): number;
  /** How bright the glow at the muzzle is drawn, 0 (not at all) to 1. */
  glow(): number;
  dispose(): void;
}

/** A puff of smoke her weapon left. */
interface LeftPuff {
  at: Vec3;
  /** Game time it was left at. */
  born: number;
  seed: number;
  /** The weapon's heat as it was left. */
  heat: number;
}

/** The glow at a muzzle: how bright, and whether it is locked overheated (it flickers). */
interface GlowParams {
  muzzle: Vec3;
  bright: number;
  locked: boolean;
  camera: THREE.Camera;
}

/**
 * Her weapon's heat at its muzzle (`lib/heatLook.ts`): it glows there as it heats, and overheated
 * it smokes, from a pool of `HEAT_COLOURS.puffs` puffs drawn in one draw call, the glow in another.
 * Only the weapon in her hand is drawn, so only it smokes and glows; the puffs it has left stay
 * where they are and fade out if it is put away. Overheating vents a burst once: taken up again
 * still overheated, it smokes on with none.
 */
export function createHeatView(scene: THREE.Object3D): HeatView {
  const smoke = createParticles(scene, { capacity: HEAT_COLOURS.puffs, blend: 'mix', order: 1 });
  const glowing = createParticles(scene, { capacity: 2, blend: 'add', order: 2 });
  const young = new THREE.Color(HEAT_COLOURS.young);
  const old = new THREE.Color(HEAT_COLOURS.old);
  const core = new THREE.Color(HEAT_COLOURS.core);
  const halo = new THREE.Color(HEAT_COLOURS.halo);
  const colour = new THREE.Color();
  /** The puffs left, the pool's: `null` where one has faded out. */
  const puffs: (LeftPuff | null)[] = Array.from({ length: HEAT_COLOURS.puffs }, () => null);
  /** Which of her weapons were overheated last frame, by key: a burst only as one overheats. */
  let overheated: Partial<Record<WeaponKey, boolean>> = {};
  let time = 0;
  let carry = 0;
  let nextSeed = 0;
  let shown = 0;

  /** A puff left about `muzzle`, from a weapon `heat` hot: in a free place, or the oldest's. */
  function leave(muzzle: Vec3, heat: number) {
    let slot = puffs.indexOf(null);
    if (slot < 0) {
      slot = 0;
      puffs.forEach((puff, n) => {
        if (puff && puff.born < (puffs[slot]?.born ?? Infinity)) {
          slot = n;
        }
      });
    }
    const seed = nextSeed++;
    const { spread } = HEAT_LOOK.smoke;
    const about = (axis: number) => (chance([seed, 10 + axis]) * 2 - 1) * spread;
    puffs[slot] = {
      at: { x: muzzle.x + about(0), y: muzzle.y + about(1), z: muzzle.z + about(2) },
      born: time,
      seed,
      heat,
    };
  }

  /** Draw the puffs, letting go of those faded out. */
  function drawSmoke(camera: THREE.Camera) {
    smoke.clear();
    puffs.forEach((puff, n) => {
      const look = puff && heatPuff({ age: time - puff.born, seed: puff.seed, heat: puff.heat });
      if (!look) {
        puffs[n] = null;
        return;
      }
      smoke.add({
        at: { x: puff.at.x + look.x, y: puff.at.y + look.rise, z: puff.at.z + look.z },
        size: look.size,
        color: colour.copy(young).lerp(old, look.age),
        opacity: look.opacity,
      });
    });
    smoke.show(camera);
  }

  /** The glow at `muzzle`, `bright` 0 to 1, flickering while it is overheated. */
  function drawGlow({ muzzle, bright, locked, camera }: GlowParams) {
    const flicker = locked
      ? 1 - HEAT_COLOURS.flickerBy * (0.5 + 0.5 * Math.sin(time * HEAT_COLOURS.flicker))
      : 1;
    shown = bright * flicker;
    glowing.clear();
    glowing.add({
      at: muzzle,
      size: HEAT_COLOURS.haloSize * (0.6 + 0.4 * bright),
      color: halo,
      opacity: 0.7 * shown,
    });
    glowing.add({ at: muzzle, size: HEAT_COLOURS.coreSize, color: core, opacity: shown });
    glowing.show(camera);
  }

  return {
    sync({ heats, armed, drawn, muzzle, elapsed, camera }) {
      time += elapsed;
      const heat = drawn ? (heats[armed] ?? null) : null;
      const due = smokeDue({ heat, was: overheated[armed] ?? false, carry, elapsed });
      carry = due.carry;
      for (let n = 0; n < due.count; n++) {
        leave(muzzle, heat?.level ?? 0);
      }
      overheated = Object.fromEntries(
        Object.entries(heats).map(([key, one]) => [key, one?.overheated ?? false]),
      );

      drawSmoke(camera);
      drawGlow({ muzzle, bright: heatGlow(heat), locked: heat?.overheated ?? false, camera });
    },

    puffs: () => smoke.count(),

    glow: () => shown,

    dispose() {
      smoke.dispose();
      glowing.dispose();
    },
  };
}
