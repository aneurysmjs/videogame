import * as THREE from 'three';
import { type DroneFade, droneOpacity } from '@/modules/game/lib/camera';
import { DRONE, type Drone } from '@/modules/game/lib/drones';

export interface DroneSyncParams {
  previous: readonly Drone[];
  current: readonly Drone[];
  alpha: number;
  frameTime: number;
  camera: THREE.Camera;
  /** When one near the camera fades (the camera's settings). */
  fade: DroneFade;
  powered: boolean;
}

export interface DroneView {
  /**
   * Draw the drones between the last two physics steps (`alpha` 0 = `previous`, 1 = `current`).
   * `frameTime` eases their turning and their jets, `camera` fades one that flies between it and
   * the player (by `fade`), and `powered` is whether their owner is up: without power their eyes
   * go dark. One that is lifting its owner (`Drone.lifting`) flares and burns a jet under it.
   */
  sync(frame: DroneSyncParams): void;
  dispose(): void;
}

/** Fraction of a turn a drone closes per second, like the character's. */
const TURN_FOLLOW = 0.9999;
/** Seconds the eye stays flared after a shot. */
const FLASH = 0.15;
/**
 * Its lights tell you what it is doing: idle, locked on to an enemy, firing, or switched off. The
 * eye shows which way it looks; the band shows the same color from every side, because the camera
 * mostly sees the drones from behind. Lifting its owner, it flares as when it fires.
 */
const LIGHT_COLORS = {
  idle: new THREE.Color('#2fc4e0'),
  locked: new THREE.Color('#b5f4ff'),
  firing: new THREE.Color('#ffffff'),
  off: new THREE.Color('#22404a'),
};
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
}

/**
 * Draws drones as dark spheres with a glowing eye and band, built from primitives (no models yet),
 * and a jet under one that is lifting its owner. One mesh per drone, kept for the whole game. The state (`lib/drones.ts`) is the only truth; this
 * just reads it.
 */
export function createDroneView(scene: THREE.Scene): DroneView {
  const bodyGeometry = new THREE.SphereGeometry(DRONE.radius, 20, 14);
  const eyeGeometry = new THREE.BoxGeometry(DRONE.radius * 1.1, DRONE.radius * 0.5, 0.1);
  // A flat ring round its middle.
  const bandGeometry = new THREE.TorusGeometry(DRONE.radius * 1.08, 0.025, 8, 28).rotateX(
    Math.PI / 2,
  );

  const jetGeometry = jetShape();

  const meshes = new Map<number, DroneMesh>();

  function create(drone: Drone): DroneMesh {
    const body = new THREE.MeshStandardMaterial({
      color: '#3b4a5a',
      roughness: 0.4,
      metalness: 0.3,
      transparent: true,
    });
    const light = new THREE.MeshBasicMaterial({ color: LIGHT_COLORS.idle, transparent: true });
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

    return { root, body, light, eye, band, jet, flame, thrust: 0 };
  }

  function draw(
    mesh: DroneMesh,
    { from, drone, alpha, frameTime, camera, fade, powered }: DrawParams,
  ) {
    const { root, body, light, eye, band } = mesh;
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
      ? LIGHT_COLORS.off
      : drone.target === null
        ? LIGHT_COLORS.idle
        : LIGHT_COLORS.locked;
    light.color.copy(resting).lerp(LIGHT_COLORS.firing, flash);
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

  return {
    sync({ previous, current, alpha, frameTime, camera, fade, powered }) {
      // The squad can shrink (the editor): let go of drones that are gone.
      for (const [id, { root, body, light, flame }] of meshes) {
        if (!current.some((drone) => drone.id === id)) {
          scene.remove(root);
          body.dispose();
          light.dispose();
          flame.dispose();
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
        draw(mesh, { from, drone, alpha, frameTime, camera, fade, powered });
      }
    },

    dispose() {
      for (const { root, body, light, flame } of meshes.values()) {
        scene.remove(root);
        body.dispose();
        light.dispose();
        flame.dispose();
      }
      meshes.clear();

      bodyGeometry.dispose();
      eyeGeometry.dispose();
      bandGeometry.dispose();
      jetGeometry.dispose();
    },
  };
}
