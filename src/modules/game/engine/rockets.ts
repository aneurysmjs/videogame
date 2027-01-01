import * as THREE from 'three';
import type { Sliceable, SolidPart, SolidSource } from '@/modules/game/engine/fragments';
import type { LightPool } from '@/modules/game/engine/lightPool';
import { createParticles } from '@/modules/game/engine/particles';
import type { CutFace, WeaponDefinition } from '@/modules/game/lib/content';
import type { Pose } from '@/modules/game/lib/cuttables';
import type { Vec3 } from '@/modules/game/lib/level';
import type { Rocket, Rockets } from '@/modules/game/lib/rockets';
import type { BySeat } from '@/modules/game/lib/step/matchState';
import { dropsAlong, ROCKET_TRAIL, trailPuff } from '@/modules/game/lib/trail';
import { add, length, lerp, rotate, spun, sub } from '@/modules/game/lib/vec3';
import { findWeapon } from '@/modules/game/lib/weaponRegistry';

/** How a rocket is laid out along its length, from its tail (0) to its nose (1), and how wide. */
const SHAPE = {
  /** The nozzle, a little narrower than the body. */
  nozzle: { from: 0, to: 0.1, radius: 0.7 },
  body: { from: 0.1, to: 0.75 },
  /** The nose, a cone to the tip. */
  nose: { from: 0.75, to: 1 },
  /** Four fins, as two crossed plates near the tail: how far out each reaches, and thick. */
  fins: { from: 0.08, to: 0.3, span: 1.7, thickness: 0.15 },
  /** The flame behind it: as long as the rocket, a little wider than the nozzle. */
  flame: { length: 1, radius: 0.8 },
  sides: 12,
} as const;

/** Its motor's smoke (`lib/trail.ts`, `ROCKET_TRAIL`) and the light its flame throws. */
const EXHAUST = {
  /** Some 130 a rocket while its motor burns: past it, the oldest puff is taken for the next. */
  puffs: 400,
  color: '#d9d5ce',
  /** Candela, flickering by this much, and how far it reaches, metres. */
  light: { peak: 30, flickerBy: 0.25, reach: 7 },
  /** How fast its flame flickers. */
  flicker: 41,
} as const;

export interface RocketSyncParams {
  /** Each seat's rockets, by seat: an id is one of a seat's, so two seats may each have a 1. */
  rockets: BySeat<Rockets>;
  /** Seconds since the last step: a rocket is drawn that far along its way, as shots are. */
  ahead: number;
  /** Game time since the last frame: its smoke goes by it, and its flame flickers. */
  elapsed: number;
  /** The camera it is seen from: the smoke's puffs are drawn back to front. */
  camera: THREE.Camera;
}

export interface RocketView extends SolidSource {
  /**
   * Rocket `id` of seat 0's as a solid to cut: the only seat there is where a laser cuts one, and
   * the one the enemies' rockets are kept with (`FiredBySeat`).
   */
  solid: SolidSource['solid'];
  /** Draw the rockets in flight, and the smoke their motors leave. */
  sync(params: RocketSyncParams): void;
  /** How many puffs of their smoke are drawn. */
  puffs(): number;
  dispose(): void;
}

export interface RocketViewParams {
  /** The weapons there are: a rocket is drawn as the launcher that fired it says (`shot`). */
  weapons: readonly WeaponDefinition[];
  /**
   * The game's lights (`engine/lightPool.ts`): each burning flame offers one, and the rule
   * gives them to the youngest (`pickLights`). Without a pool no flame throws light.
   */
  lights?: LightPool | null;
}

/** What every rocket of one launcher is drawn with: made once, shared by its rockets. */
interface Kit {
  /** Its solid parts' geometry and surface, in the rocket's frame, nose along +z. */
  parts: readonly KitPart[];
  /** What a cut through one shows: its launcher's. */
  face: CutFace;
  flame: THREE.BufferGeometry;
  flameMaterial: THREE.MeshBasicMaterial;
  /** Metres from its middle back to its nozzle: where its smoke and light come from. */
  tail: number;
  /** The colour its flame lights things with. */
  glow: THREE.Color;
}

interface KitPart {
  geometry: THREE.BufferGeometry;
  surface: THREE.Material;
}

interface Drawn {
  root: THREE.Group;
  parts: SolidPart[];
  flame: THREE.Mesh;
  glow: THREE.Color;
  tail: number;
  /** Where its nozzle was drawn last frame while its motor burned, and metres since a puff. */
  last: Vec3 | null;
  carry: number;
}

/** A puff of smoke a rocket's motor left: it lingers where it was left after the rocket. */
interface LeftPuff {
  at: Vec3;
  /** The game's time it was left at. */
  born: number;
  seed: number;
}

/** A rocket burning this frame: where its flame's light goes, and its colour. */
interface Burning {
  rocket: Rocket;
  at: Vec3;
  glow: THREE.Color;
}

/** A stretch of the rocket, from its tail (0) to its nose (1). */
interface Stretch {
  from: number;
  to: number;
}

interface StretchParams extends Stretch {
  length: number;
}

/** A shape made along +y, laid along +z (the nose's way) between `from` and `to` of `length`. */
function alongZ(geometry: THREE.BufferGeometry, { from, to, length }: StretchParams) {
  return geometry.rotateX(Math.PI / 2).translate(0, 0, ((from + to) / 2 - 0.5) * length);
}

/** A launcher's rockets: a body, a nose, a nozzle and fins, each a closed solid the laser cuts. */
function kitOf({ look, shot, cutFace }: WeaponDefinition): Kit {
  const radius = shot.width / 2;
  const { length } = shot;
  const span = (part: Stretch) => (part.to - part.from) * length;
  const body = new THREE.MeshStandardMaterial({ color: look.body, roughness: 0.5, metalness: 0.4 });
  const accent = new THREE.MeshStandardMaterial({
    color: look.accent,
    roughness: 0.45,
    metalness: 0.3,
  });
  const { nozzle, nose, fins, flame } = SHAPE;
  const finLength = span(fins);
  const finZ = ((fins.from + fins.to) / 2 - 0.5) * length;
  const finWide = radius * fins.span * 2;
  const finThin = radius * fins.thickness;

  return {
    face: cutFace,
    parts: [
      {
        geometry: alongZ(
          new THREE.CylinderGeometry(radius, radius, span(SHAPE.body), SHAPE.sides),
          { ...SHAPE.body, length },
        ),
        surface: body,
      },
      {
        geometry: alongZ(new THREE.ConeGeometry(radius, span(nose), SHAPE.sides), {
          ...nose,
          length,
        }),
        surface: accent,
      },
      {
        geometry: alongZ(
          new THREE.CylinderGeometry(
            radius * nozzle.radius,
            radius * nozzle.radius,
            span(nozzle),
            SHAPE.sides,
          ),
          { ...nozzle, length },
        ),
        surface: body,
      },
      {
        geometry: new THREE.BoxGeometry(finWide, finThin, finLength).translate(0, 0, finZ),
        surface: accent,
      },
      {
        geometry: new THREE.BoxGeometry(finThin, finWide, finLength).translate(0, 0, finZ),
        surface: accent,
      },
    ],
    // Its point behind it: the cone made along +y, turned to -z, its base at the nozzle.
    flame: new THREE.ConeGeometry(radius * flame.radius, length * flame.length, SHAPE.sides)
      .rotateX(-Math.PI / 2)
      .translate(0, 0, -length * (0.5 + flame.length / 2)),
    // Unlit and added to what is behind it: it glows, and no light is added (a light would
    // recompile every material).
    flameMaterial: new THREE.MeshBasicMaterial({
      color: shot.color,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
    tail: length / 2,
    glow: new THREE.Color(shot.color),
  };
}

/** Put `root` at `pose`. */
function place(root: THREE.Object3D, { position, orientation }: Pose) {
  root.position.set(position.x, position.y, position.z);
  root.quaternion.set(orientation.x, orientation.y, orientation.z, orientation.w);
}

/** Where a rocket is drawn, `ahead` seconds along its way, its nose as the world turns it. */
function poseOf({ position: p, velocity: v, orientation, spin }: Rocket, ahead: number): Pose {
  return {
    position: { x: p.x + v.x * ahead, y: p.y + v.y * ahead, z: p.z + v.z * ahead },
    orientation: spun(orientation, spin, ahead),
  };
}

/** Where the nozzle of a rocket drawn at `pose` is, `tail` behind its middle. */
function nozzleAt({ position, orientation }: Pose, tail: number): Vec3 {
  return add(position, rotate(orientation, { x: 0, y: 0, z: -1 }), tail);
}

/**
 * Draws rockets in flight (`lib/rockets.ts`), each from its launcher's `shot`: a body, a nose, a
 * nozzle and fins, all closed solids, so the laser cuts one as it cuts anything else
 * (`solid`), and a flame behind it. Its blast is the explosions' (`engine/explosions.ts`). Holds
 * one group per rocket, by seat and id; the state is the only truth.
 *
 * While its motor burns, its flame shows and throws a light (the youngest burning have the
 * pool's), and it leaves smoke behind its nozzle (`ROCKET_TRAIL`): a puff every few tens of
 * centimetres it is drawn going, from a pool of `EXHAUST.puffs`, all drawn in one draw call. The
 * smoke lingers where it was left once the motor is out, or the rocket gone.
 */
export function createRocketView(
  scene: THREE.Scene,
  { weapons, lights = null }: RocketViewParams,
): RocketView {
  const kits = new Map<string, Kit>();
  /** Each seat's rockets as drawn, by id. */
  const bySeat: Map<number, Drawn>[] = [];
  const smoke = createParticles(scene, { capacity: EXHAUST.puffs, blend: 'mix', order: 1 });
  const smokeColour = new THREE.Color(EXHAUST.color);
  /** The puffs left, the pool's: `null` where one has faded out. */
  const puffs: (LeftPuff | null)[] = Array.from({ length: EXHAUST.puffs }, () => null);
  let time = 0;
  let nextSeed = 0;

  /** A puff left at `at`, at game time `born`: in a free place, or the oldest's. */
  function leave(at: Vec3, born: number) {
    let slot = puffs.indexOf(null);
    if (slot < 0) {
      slot = 0;
      puffs.forEach((puff, n) => {
        if (puff && puff.born < (puffs[slot]?.born ?? Infinity)) {
          slot = n;
        }
      });
    }
    puffs[slot] = { at, born, seed: nextSeed++ };
  }

  /** The smoke its motor leaves going from its nozzle's last place to `here`, `elapsed` after. */
  function exhaust(drawn: Drawn, here: Vec3, elapsed: number) {
    const travelled = drawn.last ? length(sub(here, drawn.last)) : 0;
    if (drawn.last && travelled > 0) {
      const drops = dropsAlong(travelled, drawn.carry, ROCKET_TRAIL);
      for (const along of drops.at) {
        const share = along / travelled;
        // Left on the way: the ones further back, a little earlier.
        leave(lerp(drawn.last, here, share), time - elapsed * (1 - share));
      }
      drawn.carry = drops.carry;
    }
    drawn.last = here;
  }

  /** Draw the smoke's puffs, letting go of those faded out. */
  function drawSmoke(camera: THREE.Camera) {
    smoke.clear();
    puffs.forEach((puff, n) => {
      const look =
        puff &&
        trailPuff({ age: time - puff.born, seed: puff.seed, goneFor: null, style: ROCKET_TRAIL });
      if (!look) {
        puffs[n] = null;
        return;
      }
      smoke.add({
        at: { ...puff.at, y: puff.at.y + look.rise },
        size: look.size,
        opacity: look.opacity,
        color: smokeColour,
      });
    });
    smoke.show(camera);
  }

  /** Each burning flame offers the pool a light, flickering: the rule gives them out. */
  function light(burning: Burning[]) {
    if (!lights) {
      return;
    }

    const { peak, flickerBy, reach } = EXHAUST.light;
    for (const lit of burning) {
      const flicker = Math.abs(Math.sin(time * EXHAUST.flicker + lit.rocket.id));
      lights.offer({
        kind: 'flame',
        at: lit.at,
        color: lit.glow,
        intensity: peak * (1 - flickerBy + flickerBy * flicker),
        reach,
        age: lit.rocket.age,
      });
    }
  }

  function kit(weapon: string): Kit | null {
    const made = kits.get(weapon);
    if (made) {
      return made;
    }

    const definition = findWeapon(weapons, weapon);
    if (!definition) {
      return null;
    }

    const next = kitOf(definition);
    kits.set(weapon, next);

    return next;
  }

  /** What is drawn of `seat`'s rockets. */
  function drawnOf(seat: number): Map<number, Drawn> {
    return (bySeat[seat] ??= new Map<number, Drawn>());
  }

  function draw(rocket: Rocket, rockets: Map<number, Drawn>): Drawn | null {
    const drawn = rockets.get(rocket.id);
    if (drawn) {
      return drawn;
    }

    const own = kit(rocket.weapon);
    if (!own) {
      return null;
    }

    const root = new THREE.Group();
    const parts = own.parts.map(({ geometry, surface }) => {
      const mesh = new THREE.Mesh(geometry, surface);
      mesh.castShadow = true;
      root.add(mesh);

      return { mesh, surfaces: [surface], face: own.face };
    });
    const flame = new THREE.Mesh(own.flame, own.flameMaterial);
    root.add(flame);
    scene.add(root);
    const next: Drawn = {
      root,
      parts,
      flame,
      glow: own.glow,
      tail: own.tail,
      last: null,
      carry: 0,
    };
    rockets.set(rocket.id, next);

    return next;
  }

  /** Take away the rockets of `rockets` that are not in `live`. */
  function removeGone(rockets: Map<number, Drawn>, live: ReadonlySet<number>) {
    for (const [id, { root }] of rockets) {
      if (!live.has(id)) {
        scene.remove(root);
        rockets.delete(id);
      }
    }
  }

  return {
    solid(id, at) {
      const drawn = bySeat[0]?.get(id);

      if (!drawn) {
        return null;
      }

      // Where the step has it: the next frame draws it where it is drawn again.
      place(drawn.root, at);
      drawn.root.updateMatrixWorld(true);
      const solid: Sliceable = { root: drawn.root, parts: drawn.parts };

      return solid;
    },

    sync({ rockets: now, ahead, elapsed, camera }) {
      time += elapsed;
      const burning: Burning[] = [];

      // A seat with none in flight is gone over too: her last may have just gone.
      for (let seat = 0; seat < Math.max(now.length, bySeat.length); seat++) {
        const rockets = drawnOf(seat);
        const live = new Set<number>();

        for (const rocket of now[seat]?.flying ?? []) {
          const drawn = draw(rocket, rockets);

          if (!drawn) {
            continue;
          }

          live.add(rocket.id);
          const pose = poseOf(rocket, ahead);
          place(drawn.root, pose);
          // The flame shows while its motor burns, and flickers, each rocket's on its own.
          drawn.flame.visible = rocket.burning;
          drawn.flame.scale.set(
            1,
            1,
            0.8 + 0.35 * Math.abs(Math.sin(time * EXHAUST.flicker + rocket.id)),
          );
          if (rocket.burning) {
            const nozzle = nozzleAt(pose, drawn.tail);
            exhaust(drawn, nozzle, elapsed);
            burning.push({ rocket, at: nozzle, glow: drawn.glow });
          } else {
            drawn.last = null;
            drawn.carry = 0;
          }
        }

        removeGone(rockets, live);
      }
      drawSmoke(camera);
      light(burning);
    },

    puffs: () => smoke.count(),

    dispose() {
      for (const rockets of bySeat) {
        removeGone(rockets, new Set());
      }
      for (const own of kits.values()) {
        for (const { geometry, surface } of own.parts) {
          geometry.dispose();
          surface.dispose();
        }
        own.flame.dispose();
        own.flameMaterial.dispose();
      }
      kits.clear();
      smoke.dispose();
    },
  };
}
