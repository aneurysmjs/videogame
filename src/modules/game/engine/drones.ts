import * as THREE from 'three';
import { type DroneFade, droneOpacity } from '@/modules/game/lib/camera';
import type { DroneDefinition } from '@/modules/game/lib/content';
import {
  DRONE,
  type Drone,
  type DroneKinds,
  type Patient,
  repairsOwner,
} from '@/modules/game/lib/drones';

export interface DroneSyncParams {
  previous: readonly Drone[];
  current: readonly Drone[];
  alpha: number;
  frameTime: number;
  camera: THREE.Camera;
  /** When one near the camera fades (the camera's settings). */
  fade: DroneFade;
  powered: boolean;
  /** Each type as the rules take it, as tuned now: what tells one repairing its owner. */
  kinds: DroneKinds;
  /** Their owner, as the state has them: whom one repairs (`repairsOwner`). */
  patient: Patient;
}

export interface DroneView {
  /**
   * Draw the drones between the last two physics steps (`alpha` 0 = `previous`, 1 = `current`).
   * `frameTime` eases their turning and their jets, `camera` fades one that flies between it and
   * the player (by `fade`), and `powered` is whether their owner is up: without power their eyes
   * go dark. One that is lifting its owner (`Drone.lifting`) flares and burns a jet under it. One
   * repairing them (`repairsOwner`, from the state with `kinds` and `patient`, as the rules ask it)
   * shows its type's repairing colour.
   */
  sync(frame: DroneSyncParams): void;
  dispose(): void;
}

/** Fraction of a turn a drone closes per second, like the character's. */
const TURN_FOLLOW = 0.9999;
/** Seconds the eye stays flared after a shot. */
const FLASH = 0.15;
/**
 * Its lights tell you what it is doing: idle, locked on to an enemy, firing, repairing its owner,
 * or switched off, in its type's colours (`DroneDefinition.look`). The eye shows which way it
 * looks; the band shows the same color from every side, because the camera mostly sees the drones
 * from behind. Lifting its owner, it flares as when it fires.
 */
interface LightColors {
  idle: THREE.Color;
  locked: THREE.Color;
  firing: THREE.Color;
  repairing: THREE.Color;
  off: THREE.Color;
}

/** A type's look, made into three.js colours once. */
interface TypeLook {
  body: THREE.Color;
  lights: LightColors;
}

function typeLook({ look }: DroneDefinition): TypeLook {
  return {
    body: new THREE.Color(look.body),
    lights: {
      idle: new THREE.Color(look.idle),
      locked: new THREE.Color(look.locked),
      firing: new THREE.Color(look.firing),
      repairing: new THREE.Color(look.repairing),
      off: new THREE.Color(look.off),
    },
  };
}
/**
 * The jet under a drone that is lifting its owner (`Drone.lifting`): what makes it look as if it
 * pushes. A cone of light pointing down, unlit and additive like a muzzle flash: never a light,
 * which would recompile every material.
 */
const JET = {
  /** What the mesh is called, for whoever looks for it in the scene. */
  name: 'drone-jet',
  /** Its colour where it leaves the drone, and at its point, where it has faded to nothing. */
  mouth: '#a9f2ff',
  point: '#22b8ff',
  /** How wide it is where it leaves the drone, and how long, in metres at full thrust. */
  radius: 0.14,
  length: 0.75,
  /** Seconds it takes to come on, and to die away once the drone lets go. */
  rise: 0.04,
  fall: 0.14,
  opacity: 0.8,
} as const;

/**
 * The jet's shape: a cone with its mouth at the origin and its point straight down, brightest at
 * the mouth and fading out to the point (a colour and an opacity a vertex).
 */
function jetShape(): THREE.BufferGeometry {
  const geometry = new THREE.ConeGeometry(JET.radius, JET.length, 16, 6, true)
    .rotateX(Math.PI)
    .translate(0, -JET.length / 2, 0);
  const { position } = geometry.attributes;
  const mouth = new THREE.Color(JET.mouth);
  const point = new THREE.Color(JET.point);
  const shade = new THREE.Color();
  const colors: number[] = [];

  for (let vertex = 0; vertex < position.count; vertex++) {
    const down = Math.min(1, Math.max(0, -position.getY(vertex) / JET.length));
    shade.copy(mouth).lerp(point, down);
    colors.push(shade.r, shade.g, shade.b, (1 - down) ** 1.6);
  }

  return geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
}

interface DroneMesh {
  /** Its type, and its colours. */
  type: string;
  look: TypeLook;
  root: THREE.Group;
  /** Its own materials, because each drone fades and flares on its own. */
  body: THREE.MeshStandardMaterial;
  /** Shared by the eye and the band. */
  light: THREE.MeshBasicMaterial;
  eye: THREE.Mesh;
  band: THREE.Mesh;
  /** The jet under it, and its own material: each drone's comes and goes on its own. */
  jet: THREE.Mesh;
  flame: THREE.MeshBasicMaterial;
  /** How far on its jet is, 0 to 1, eased toward whether it is lifting. */
  thrust: number;
}

interface DrawParams {
  from: Drone;
  drone: Drone;
  alpha: number;
  frameTime: number;
  camera: THREE.Camera;
  fade: DroneFade;
  powered: boolean;
  /** Whether it is repairing its owner now (`repairsOwner`). */
  repairing: boolean;
}

export interface DroneViewParams {
  /**
   * The types of drone (`Content.drones`): each drone is drawn in its type's look, and one of a
   * type not among them in the first's.
   */
  definitions: readonly DroneDefinition[];
}

/**
 * Draws drones as spheres with a glowing eye and band, built from primitives (no models yet), each
 * in its type's colours, and a jet under one that is lifting its owner. One mesh per drone, kept
 * for the whole game. The state (`lib/drones.ts`) is the only truth; this just reads it.
 */
export function createDroneView(scene: THREE.Scene, { definitions }: DroneViewParams): DroneView {
  const looks = new Map(definitions.map((definition) => [definition.id, typeLook(definition)]));
  const firstLook = typeLook(definitions[0]);

  const bodyGeometry = new THREE.SphereGeometry(DRONE.radius, 20, 14);
  const eyeGeometry = new THREE.BoxGeometry(DRONE.radius * 1.1, DRONE.radius * 0.5, 0.1);
  // A flat ring round its middle.
  const bandGeometry = new THREE.TorusGeometry(DRONE.radius * 1.08, 0.025, 8, 28).rotateX(
    Math.PI / 2,
  );

  const jetGeometry = jetShape();

  const meshes = new Map<number, DroneMesh>();

  function create(drone: Drone): DroneMesh {
    const look = looks.get(drone.type) ?? firstLook;
    const body = new THREE.MeshStandardMaterial({
      color: look.body,
      roughness: 0.4,
      metalness: 0.3,
      transparent: true,
    });
    const light = new THREE.MeshBasicMaterial({ color: look.lights.idle, transparent: true });
    const root = new THREE.Group();
    const shell = new THREE.Mesh(bodyGeometry, body);
    shell.castShadow = true;
    // On the front (+z), so you can see where it is looking.
    const eye = new THREE.Mesh(eyeGeometry, light);
    eye.position.z = DRONE.radius * 0.9;
    const band = new THREE.Mesh(bandGeometry, light);
    const flame = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const jet = new THREE.Mesh(jetGeometry, flame);
    jet.name = JET.name;
    jet.position.y = -DRONE.radius * 0.7;
    jet.visible = false;

    root.add(shell, eye, band, jet);
    root.rotation.y = drone.facing;
    scene.add(root);

    return { type: drone.type, look, root, body, light, eye, band, jet, flame, thrust: 0 };
  }

  function draw(
    mesh: DroneMesh,
    { from, drone, alpha, frameTime, camera, fade, powered, repairing }: DrawParams,
  ) {
    const { root, body, light, eye, band } = mesh;
    const colors = mesh.look.lights;
    root.position.set(
      from.position.x + (drone.position.x - from.position.x) * alpha,
      from.position.y + (drone.position.y - from.position.y) * alpha,
      from.position.z + (drone.position.z - from.position.z) * alpha,
    );

    const turn = Math.atan2(
      Math.sin(drone.facing - root.rotation.y),
      Math.cos(drone.facing - root.rotation.y),
    );
    root.rotation.y += turn * (1 - Math.pow(1 - TURN_FOLLOW, frameTime));

    // Lifting its owner, its jet comes on at once and dies away when it lets go.
    const wanted = drone.lifting && powered ? 1 : 0;
    const seconds = wanted > mesh.thrust ? JET.rise : JET.fall;
    mesh.thrust = wanted + (mesh.thrust - wanted) * Math.exp(-frameTime / seconds);

    // A shot flares its lights for a moment, and so does lifting.
    const shot = Math.max(0, 1 - drone.sinceShot / FLASH);
    const flash = Math.max(mesh.thrust, shot);
    const resting = !powered
      ? colors.off
      : repairing
        ? colors.repairing
        : drone.target === null
          ? colors.idle
          : colors.locked;
    light.color.copy(resting).lerp(colors.firing, flash);
    eye.scale.set(1 + flash * 0.5, 1 + flash * 1.2, 1);
    // The band swells for a shot only: two drones side by side under her feet have no room.
    band.scale.setScalar(1 + shot * 0.3);

    // One that flies between the camera and the player fades out instead of filling the screen.
    const opacity = droneOpacity(camera.position.distanceTo(root.position), fade);
    root.visible = opacity > 0.01;
    for (const material of [body, light]) {
      material.opacity = opacity;
      material.depthWrite = opacity >= 1;
    }

    mesh.jet.visible = mesh.thrust > 0.01;
    mesh.jet.scale.setScalar(mesh.thrust);
    mesh.flame.opacity = JET.opacity * mesh.thrust * opacity;
  }

  /** Takes a drone's mesh out of the scene, and lets go of its own materials. */
  function remove({ root, body, light, flame }: DroneMesh) {
    scene.remove(root);
    body.dispose();
    light.dispose();
    flame.dispose();
  }

  return {
    sync({ previous, current, alpha, frameTime, camera, fade, powered, kinds, patient }) {
      // The squad can shrink (the editor), or a place in it change type: let go of drones that are
      // gone, and of those drawn as another type than theirs now.
      for (const [id, mesh] of meshes) {
        const now = current.find((drone) => drone.id === id);
        if (!now || now.type !== mesh.type) {
          remove(mesh);
          meshes.delete(id);
        }
      }

      for (const drone of current) {
        let mesh = meshes.get(drone.id);

        if (!mesh) {
          mesh = create(drone);
          meshes.set(drone.id, mesh);
        }

        const from = previous.find((p) => p.id === drone.id) ?? drone;
        const kind = kinds[drone.type];
        const repairing = kind !== undefined && repairsOwner(drone, { kind, patient });
        draw(mesh, { from, drone, alpha, frameTime, camera, fade, powered, repairing });
      }
    },

    dispose() {
      for (const mesh of meshes.values()) {
        remove(mesh);
      }
      meshes.clear();

      bodyGeometry.dispose();
      eyeGeometry.dispose();
      bandGeometry.dispose();
      jetGeometry.dispose();
    },
  };
}
