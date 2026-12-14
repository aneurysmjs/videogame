import * as THREE from 'three';
import type { Sliceable, SolidPart, SolidSource } from '@/modules/game/engine/fragments';
import type { CutFace, WeaponDefinition } from '@/modules/game/lib/content';
import type { Pose } from '@/modules/game/lib/cuttables';
import { ROCKET, type Rocket, type Rockets } from '@/modules/game/lib/rockets';
import { facingAlong, unit } from '@/modules/game/lib/vec3';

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

/** How a blast is drawn: it swells to its radius quickly, then fades as it lasts. */
const FIREBALL = {
  /** Its size as it starts, of the radius, and the share of its life it takes to swell. */
  start: 0.3,
  swell: 0.2,
  /** Its core, brighter and smaller, and gone sooner. */
  core: 0.55,
} as const;

export interface RocketSyncParams {
  rockets: Rockets;
  /** Seconds since the last step: a rocket is drawn that far along its way, as shots are. */
  ahead: number;
  /** The game's time, for the flame's flicker. */
  elapsed: number;
}

export interface RocketView extends SolidSource {
  /** Draw the rockets in flight and the blasts going off. */
  sync(params: RocketSyncParams): void;
  dispose(): void;
}

export interface RocketViewParams {
  /** The weapons there are: a rocket is drawn as the launcher that fired it says (`shot`). */
  weapons: readonly WeaponDefinition[];
}

/** What every rocket of one launcher is drawn with: made once, shared by its rockets. */
interface Kit {
  /** Its solid parts' geometry and surface, in the rocket's frame, nose along +z. */
  parts: readonly KitPart[];
  /** What a cut through one shows: its launcher's. */
  face: CutFace;
  flame: THREE.BufferGeometry;
  flameMaterial: THREE.MeshBasicMaterial;
  fireball: string;
  core: string;
}

interface KitPart {
  geometry: THREE.BufferGeometry;
  surface: THREE.Material;
}

interface Drawn {
  root: THREE.Group;
  parts: SolidPart[];
  flame: THREE.Mesh;
}

interface DrawnBlast {
  fireball: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  core: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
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
    fireball: shot.impactColor,
    core: shot.color,
  };
}

/** A blast's glow: its own material, since each fades on its own. */
function glow(color: string): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/** Put `root` at `pose`. */
function place(root: THREE.Object3D, { position, orientation }: Pose) {
  root.position.set(position.x, position.y, position.z);
  root.quaternion.set(orientation.x, orientation.y, orientation.z, orientation.w);
}

/** Where a rocket is drawn, `ahead` seconds along its way, nose first. */
function poseOf({ position: p, velocity: v }: Rocket, ahead: number): Pose {
  return {
    position: { x: p.x + v.x * ahead, y: p.y + v.y * ahead, z: p.z + v.z * ahead },
    orientation: facingAlong(unit(v) ?? { x: 0, y: 0, z: 1 }),
  };
}

/**
 * Draws rockets in flight (`lib/rockets.ts`), each from its launcher's `shot`: a body, a nose, a
 * nozzle and fins, all closed solids, so the laser cuts one as it cuts anything else
 * (`solid`), and a flame behind it. A blast is a fireball swelling to its radius and fading.
 * Holds one group per rocket and one per blast, by id; the state is the only truth.
 */
export function createRocketView(scene: THREE.Scene, { weapons }: RocketViewParams): RocketView {
  const kits = new Map<string, Kit>();
  const rockets = new Map<number, Drawn>();
  const blasts = new Map<number, DrawnBlast>();
  const sphere = new THREE.SphereGeometry(1, 20, 12);

  function kit(weapon: string): Kit | null {
    const made = kits.get(weapon);
    if (made) {
      return made;
    }

    const definition = weapons.find(({ id }) => id === weapon);
    if (!definition) {
      return null;
    }

    const next = kitOf(definition);
    kits.set(weapon, next);

    return next;
  }

  function draw(rocket: Rocket): Drawn | null {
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
    const next = { root, parts, flame };
    rockets.set(rocket.id, next);

    return next;
  }

  function removeRocket(id: number) {
    const drawn = rockets.get(id);

    if (drawn) {
      scene.remove(drawn.root);
      rockets.delete(id);
    }
  }

  function removeBlast(id: number) {
    const drawn = blasts.get(id);

    if (drawn) {
      scene.remove(drawn.fireball, drawn.core);
      drawn.fireball.material.dispose();
      drawn.core.material.dispose();
      blasts.delete(id);
    }
  }

  return {
    solid(id, at) {
      const drawn = rockets.get(id);

      if (!drawn) {
        return null;
      }

      // Where the step has it: the next frame draws it where it is drawn again.
      place(drawn.root, at);
      drawn.root.updateMatrixWorld(true);
      const solid: Sliceable = { root: drawn.root, parts: drawn.parts };

      return solid;
    },

    sync({ rockets: now, ahead, elapsed }) {
      const live = new Set<number>();

      for (const rocket of now.flying) {
        const drawn = draw(rocket);

        if (!drawn) {
          continue;
        }

        live.add(rocket.id);
        place(drawn.root, poseOf(rocket, ahead));
        // The flame flickers, each rocket's on its own.
        drawn.flame.scale.set(1, 1, 0.8 + 0.35 * Math.abs(Math.sin(elapsed * 41 + rocket.id)));
      }

      for (const id of rockets.keys()) {
        if (!live.has(id)) {
          removeRocket(id);
        }
      }

      const going = new Set<number>();

      for (const blast of now.blasts) {
        const own = kit(blast.weapon);
        if (!own) {
          continue;
        }

        going.add(blast.id);
        let drawn = blasts.get(blast.id);

        if (!drawn) {
          drawn = {
            fireball: new THREE.Mesh(sphere, glow(own.fireball)),
            core: new THREE.Mesh(sphere, glow(own.core)),
          };
          for (const mesh of [drawn.fireball, drawn.core]) {
            mesh.position.set(blast.at.x, blast.at.y, blast.at.z);
            scene.add(mesh);
          }
          blasts.set(blast.id, drawn);
        }

        const life = Math.min(1, (blast.age + ahead) / ROCKET.blastLifetime);
        const swollen = Math.min(1, life / FIREBALL.swell);
        const size = blast.radius * (FIREBALL.start + (1 - FIREBALL.start) * swollen);
        drawn.fireball.scale.setScalar(size);
        drawn.fireball.material.opacity = 0.75 * (1 - life) ** 2;
        drawn.core.scale.setScalar(size * FIREBALL.core);
        drawn.core.material.opacity = Math.max(0, 1 - life * 2);
      }

      for (const id of blasts.keys()) {
        if (!going.has(id)) {
          removeBlast(id);
        }
      }
    },

    dispose() {
      for (const id of rockets.keys()) {
        removeRocket(id);
      }
      for (const id of blasts.keys()) {
        removeBlast(id);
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
      sphere.dispose();
    },
  };
}
