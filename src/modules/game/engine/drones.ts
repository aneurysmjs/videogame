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
   * `frameTime` eases their turning, `camera` fades one that flies between it and the player (by
   * `fade`), and
   * `powered` is whether their owner is up: without power their eyes go dark.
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
 * mostly sees the drones from behind.
 */
const LIGHT_COLORS = {
  idle: new THREE.Color('#2fc4e0'),
  locked: new THREE.Color('#b5f4ff'),
  firing: new THREE.Color('#ffffff'),
  off: new THREE.Color('#22404a'),
};

interface DroneMesh {
  root: THREE.Group;
  /** Its own materials, because each drone fades and flares on its own. */
  body: THREE.MeshStandardMaterial;
  /** Shared by the eye and the band. */
  light: THREE.MeshBasicMaterial;
  eye: THREE.Mesh;
  band: THREE.Mesh;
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
 * Draws drones as dark spheres with a glowing eye and band, built from primitives (no models yet). One
 * mesh per drone, kept for the whole game. The state (`lib/drones.ts`) is the only truth; this
 * just reads it.
 */
export function createDroneView(scene: THREE.Scene): DroneView {
  const bodyGeometry = new THREE.SphereGeometry(DRONE.radius, 20, 14);
  const eyeGeometry = new THREE.BoxGeometry(DRONE.radius * 1.1, DRONE.radius * 0.5, 0.1);
  // A flat ring round its middle.
  const bandGeometry = new THREE.TorusGeometry(DRONE.radius * 1.08, 0.025, 8, 28).rotateX(
    Math.PI / 2,
  );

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

    root.add(shell, eye, band);
    root.rotation.y = drone.facing;
    scene.add(root);

    return { root, body, light, eye, band };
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

    // A shot flares its lights for a moment.
    const flash = Math.max(0, 1 - drone.sinceShot / FLASH);
    const resting = !powered
      ? LIGHT_COLORS.off
      : drone.target === null
        ? LIGHT_COLORS.idle
        : LIGHT_COLORS.locked;
    light.color.copy(resting).lerp(LIGHT_COLORS.firing, flash);
    eye.scale.set(1 + flash * 0.5, 1 + flash * 1.2, 1);
    band.scale.setScalar(1 + flash * 0.3);

    // One that flies between the camera and the player fades out instead of filling the screen.
    const opacity = droneOpacity(camera.position.distanceTo(root.position), fade);
    root.visible = opacity > 0.01;
    for (const material of [body, light]) {
      material.opacity = opacity;
      material.depthWrite = opacity >= 1;
    }
  }

  return {
    sync({ previous, current, alpha, frameTime, camera, fade, powered }) {
      // The squad can shrink (the editor): let go of drones that are gone.
      for (const [id, { root, body, light }] of meshes) {
        if (!current.some((drone) => drone.id === id)) {
          scene.remove(root);
          body.dispose();
          light.dispose();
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
      for (const { root, body, light } of meshes.values()) {
        scene.remove(root);
        body.dispose();
        light.dispose();
      }
      meshes.clear();

      bodyGeometry.dispose();
      eyeGeometry.dispose();
      bandGeometry.dispose();
    },
  };
}
