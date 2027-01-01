import * as THREE from 'three';
import type { CopiesParams } from '@/modules/game/engine/copies';
import type { Crowd } from '@/modules/game/engine/crowd';
import { letFade, showOpacity } from '@/modules/game/engine/fade';
import { glowOf } from '@/modules/game/engine/glow';
import { type DroneFade, droneOpacity } from '@/modules/game/lib/camera';
import type { DroneDefinition } from '@/modules/game/lib/content';
import {
  DRONE,
  type Drone,
  type DroneKinds,
  type Patient,
  repairsOwner,
} from '@/modules/game/lib/drones';
import { INTERCEPT, outOfAmmo, type ShownInterception } from '@/modules/game/lib/intercept';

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
  /** Their owner as drawn this frame: where the beam of one repairing them ends. */
  owner: DrawnOwner;
  /** What they stopped in the last moments (`GameState.interceptions`): each is drawn as a zap. */
  interceptions: readonly ShownInterception[];
}

/** A drones' owner as drawn: her model's feet and height, this frame. */
export interface DrawnOwner {
  /** Her feet, where her model stands (between the last two steps, as she is drawn). */
  feet: THREE.Vector3;
  /** How tall her model is drawn, in metres (her character's `height`). */
  height: number;
}

export interface DroneView {
  /**
   * Draw the drones between the last two physics steps (`alpha` 0 = `previous`, 1 = `current`).
   * `frameTime` eases their turning and their jets, `camera` fades one that flies between it and
   * the player (by `fade`), and `powered` is whether their owner is up: without power their eyes
   * go dark. One that is lifting its owner (`Drone.lifting`) flares and burns a jet under it. One
   * repairing them (`repairsOwner`, from the state with `kinds` and `patient`, as the rules ask it)
   * shows its type's repairing colour, and a beam from it to their chest (`owner`, as drawn).
   * Each of `interceptions` is a zap from the drone that made it to what it stopped, which flares
   * that drone's lights as a shot does; one whose interceptors are all out of ammo (`outOfAmmo`)
   * shows its type's off colour until one comes back.
   */
  sync(frame: DroneSyncParams): void;
  dispose(): void;
}

/** Fraction of a turn a drone closes per second, like the character's. */
const TURN_FOLLOW = 0.9999;
/** Seconds the eye stays flared after a shot. */
export const FLASH = 0.15;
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

/**
 * The beam from a drone repairing its owner (`repairsOwner`) to her chest: what shows that it heals
 * her. A thin glow in its type's repairing colour, breathing, with motes of light running down it
 * to her, unlit like the jet: no light, nothing for a rule to read. Not added on like the jet's
 * light, though: added over a sunlit ground its pale green came out white, and read as a tether,
 * so it is laid over what is behind it and keeps its colour. It comes on as the repair begins and
 * dies away once it ends (she is whole, out of its reach, or down).
 */
const MEND = {
  /** What its group is called, for whoever looks for it in the scene. */
  name: 'drone-repair-beam',
  /** How thick its glow is: its radius, in metres. */
  radius: 0.022,
  /** Where on her it ends: a share of her drawn height, about her chest. */
  toward: 0.62,
  /** The motes running down it: how many, how big at most, and runs a second each. */
  motes: 3,
  moteRadius: 0.06,
  pace: 0.9,
  /** How far the motes' colour goes from its type's repairing colour toward white. */
  moteWhite: 0.3,
  /** Its glow's opacity at full, give or take its breath, which goes this fast (radians a second). */
  opacity: 0.6,
  breath: 0.15,
  breathRate: 5,
  /** The motes' opacity at full. */
  moteOpacity: 0.9,
  /** Seconds it takes to come on, and to die away once the repair ends. */
  rise: 0.12,
  fall: 0.3,
} as const;

/**
 * The zap of a stop (`lib/intercept.ts`): a thin bar of light from the drone to what it stopped,
 * and a spark where that was. It is there for as long as the state keeps the stop
 * (`INTERCEPT.shown`), thinning and fading as the stop ages while its spark swells: from its
 * type's firing colour to its locked one. Unlit and laid over what is behind it, as the repair
 * beam is: no light, nothing for a rule to read.
 */
const ZAP = {
  /** What the group of them all is called, for whoever looks for it in the scene. */
  name: 'drone-intercepts',
  /** How thick the bar is as the stop is made: its radius, in metres. */
  radius: 0.016,
  /** The spark's radius as the stop is made, in metres, and how many times that as it goes out. */
  spark: 0.09,
  swell: 2.5,
  /** Its opacity as the stop is made. */
  opacity: 0.95,
} as const;

/** One zap: its bar and its spark, and the one material of both, its own (each fades on its own). */
interface ZapMesh {
  group: THREE.Group;
  bar: THREE.Mesh;
  spark: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
}

/** Which way a unit bar of the beam points before it is turned: up, as a cylinder is made. */
const BAR_UP = new THREE.Vector3(0, 1, 0);

/** A drone's repair beam, in the scene beside it: its glow and its motes, its own materials. */
interface MendMesh {
  group: THREE.Group;
  glow: THREE.Mesh;
  glowMaterial: THREE.MeshBasicMaterial;
  motes: THREE.Mesh[];
  moteMaterial: THREE.MeshBasicMaterial;
}

interface DroneMesh {
  /** Its type, and its colours. */
  type: string;
  look: TypeLook;
  /** Where it is and which way it is turned; its jet hangs from it, and its own meshes. */
  root: THREE.Group;
  /**
   * Its own meshes, for the frames it is not one of the game's copies (`alone`): its first, and
   * while it fades.
   */
  shell: THREE.Mesh;
  eye: THREE.Mesh;
  band: THREE.Mesh;
  /** Their materials, its own, because each drone fades on its own. */
  body: THREE.MeshStandardMaterial;
  /** Shared by the eye and the band: its lights' colour this frame, however it is drawn. */
  light: THREE.MeshBasicMaterial;
  /** Whether its own meshes are in the scene, drawing it. */
  alone: boolean;
  /** Whether a frame of it has been drawn. */
  begun: boolean;
  /** The jet under it, and its own material: each drone's comes and goes on its own. */
  jet: THREE.Mesh;
  flame: THREE.MeshBasicMaterial;
  /** How far on its jet is, 0 to 1, eased toward whether it is lifting. */
  thrust: number;
  /** Its repair beam, hidden unless it repairs its owner. */
  mend: MendMesh;
  /** How far on its beam is, 0 to 1, eased toward whether it repairs. */
  mending: number;
}

interface DrawMendParams {
  owner: DrawnOwner;
  /** How far on it is, 0 to 1. */
  strength: number;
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
  /** Whether its interceptors are all out of ammo (`outOfAmmo`): its lights are off. */
  empty: boolean;
  /** Seconds since it last stopped something, of the stops still kept. `null`: none of them. */
  sinceStop: number | null;
  /** Their owner as drawn: where its beam ends. */
  owner: DrawnOwner;
}

/** Seconds since the drone `id` last stopped something, of the stops kept. `null`: none is its. */
function sinceStopOf(interceptions: readonly ShownInterception[], id: number): number | null {
  let since: number | null = null;

  for (const { drone, age } of interceptions) {
    if (drone === id && (since === null || age < since)) {
      since = age;
    }
  }

  return since;
}

export interface DroneViewParams {
  /**
   * The types of drone (`Content.drones`): each drone is drawn in its type's look, and one of a
   * type not among them in the first's.
   */
  definitions: readonly DroneDefinition[];
  /** The game's copies (`engine/crowd.ts`): every drone all there is one of three of them. */
  crowd: Crowd;
  /**
   * Whether a bloom spreads what gives off light (`Drawer.glows`): a powered drone's eye and
   * band are then drawn brighter than the screen's white (`engine/glow.ts`). Not unless told.
   */
  glows?: boolean;
}

/**
 * The most drones drawn as copies at once, by every view of a game together: the benchmark's
 * eight players fly 32. One past it is drawn by meshes of its own, as every drone was before.
 */
export const DRONE_COPIES = 32;

/** A drone's shell: lit, in its type's body colour, and casting a shadow. */
function shells(): CopiesParams {
  return {
    geometry: new THREE.SphereGeometry(DRONE.radius, 20, 14),
    material: new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.3 }),
    capacity: DRONE_COPIES,
    castShadow: true,
  };
}

/** Its eye, on its front: unlit, in the colour of what it is doing. */
function eyes(): CopiesParams {
  return {
    geometry: new THREE.BoxGeometry(DRONE.radius * 1.1, DRONE.radius * 0.5, 0.1),
    material: new THREE.MeshBasicMaterial(),
    capacity: DRONE_COPIES,
  };
}

/** A flat ring round its middle, in its eye's colour. */
function bands(): CopiesParams {
  return {
    geometry: new THREE.TorusGeometry(DRONE.radius * 1.08, 0.025, 8, 28).rotateX(Math.PI / 2),
    material: new THREE.MeshBasicMaterial(),
    capacity: DRONE_COPIES,
  };
}

/** Where a drone's eye is from its middle: on the front (+z), so you can see where it looks. */
const EYE_AT = new THREE.Vector3(0, 0, DRONE.radius * 0.9);
const NO_TURN = new THREE.Quaternion();

/** How a drone's lights are drawn this frame: how far its eye is flared, and its band swollen. */
interface Lit {
  flash: number;
  shot: number;
}

/**
 * Draws drones as spheres with a glowing eye and band, built from primitives (no models yet), each
 * in its type's colours, a jet under one that is lifting its owner, a beam from one repairing
 * them, and a zap from one to what it stopped. The state (`lib/drones.ts`, `lib/intercept.ts`) is
 * the only truth; this just reads it.
 *
 * **A drone all there is three copies** (`engine/copies.ts`) of shapes the whole game shares
 * (`crowd`): its shell, its eye and its band, each one draw call for every drone of every
 * player. **A drone that fades is drawn by three meshes of its own**, as every drone was before:
 * see-through, in among the frame's other see-through things in the order of its own middle,
 * with the programs its first frame made (`letFade`: that frame too is drawn by its own
 * meshes). So is one the copies have no room for.
 */
export function createDroneView(
  scene: THREE.Object3D,
  { definitions, crowd, glows = false }: DroneViewParams,
): DroneView {
  /** How much brighter than its colour a powered drone's lights are drawn (`engine/glow.ts`). */
  const brighter = glowOf('eye', glows);
  const looks = new Map(definitions.map((definition) => [definition.id, typeLook(definition)]));
  const firstLook = typeLook(definitions[0]);

  const shellCopies = crowd.copies('drone-shells', shells);
  const eyeCopies = crowd.copies('drone-eyes', eyes);
  const bandCopies = crowd.copies('drone-bands', bands);
  const eyeSize = new THREE.Vector3();
  const place = new THREE.Matrix4();

  const jetGeometry = jetShape();
  // The beam's glow, a bar along +y one unit long (scaled to its length and turned along it, as
  // the laser's is), and its motes.
  const barGeometry = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
  const moteGeometry = new THREE.SphereGeometry(1, 10, 6);
  /** Seconds drawn so far: the beams' motes and breath run on it. */
  let time = 0;
  const start = new THREE.Vector3();
  const end = new THREE.Vector3();
  const along = new THREE.Vector3();

  const meshes = new Map<number, DroneMesh>();
  /** The zaps, all in one group: as many as were ever shown at once, used again stop after stop. */
  const zapGroup = new THREE.Group();
  zapGroup.name = ZAP.name;
  scene.add(zapGroup);
  const zaps: ZapMesh[] = [];

  function create(drone: Drone): DroneMesh {
    const look = looks.get(drone.type) ?? firstLook;
    const body = new THREE.MeshStandardMaterial({
      color: look.body,
      roughness: 0.4,
      metalness: 0.3,
    });
    const light = new THREE.MeshBasicMaterial({ color: look.lights.idle });
    const root = new THREE.Group();
    // The shapes the copies are drawn with: a drone drawn on its own is the same drone.
    const shell = new THREE.Mesh(shellCopies.geometry, body);
    shell.castShadow = true;
    const eye = new THREE.Mesh(eyeCopies.geometry, light);
    eye.position.copy(EYE_AT);
    const band = new THREE.Mesh(bandCopies.geometry, light);
    // See-through for its first frame, which makes what a fade is drawn with (`engine/fade.ts`).
    for (const mesh of [shell, eye, band]) {
      letFade(mesh);
    }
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
    const mend = createMend(look);
    scene.add(root, mend.group);

    return {
      type: drone.type,
      look,
      root,
      shell,
      eye,
      band,
      body,
      light,
      alone: true,
      begun: false,
      jet,
      flame,
      thrust: 0,
      mend,
      mending: 0,
    };
  }

  /** A drone's repair beam, in its type's repairing colour: hidden until it repairs. */
  function createMend(look: TypeLook): MendMesh {
    const laid = { transparent: true, opacity: 0, depthWrite: false } as const;
    const glowMaterial = new THREE.MeshBasicMaterial({
      ...laid,
      color: look.lights.repairing,
      side: THREE.DoubleSide,
    });
    const moteMaterial = new THREE.MeshBasicMaterial({
      ...laid,
      color: look.lights.repairing.clone().lerp(new THREE.Color('#ffffff'), MEND.moteWhite),
    });
    const glow = new THREE.Mesh(barGeometry, glowMaterial);
    const motes = Array.from(
      { length: MEND.motes },
      () => new THREE.Mesh(moteGeometry, moteMaterial),
    );
    const group = new THREE.Group();
    group.name = MEND.name;
    group.add(glow, ...motes);
    group.visible = false;

    return { group, glow, glowMaterial, motes, moteMaterial };
  }

  /**
   * Its repair beam, from its middle to its owner's chest as drawn, at `strength` (0 to 1: how far
   * on it is, times how faded the drone is).
   */
  function drawMend(mesh: DroneMesh, { owner, strength }: DrawMendParams) {
    const { group, glow, glowMaterial, motes, moteMaterial } = mesh.mend;
    group.visible = strength > 0.01;
    if (!group.visible) {
      return;
    }

    start.copy(mesh.root.position);
    end.copy(owner.feet).setY(owner.feet.y + owner.height * MEND.toward);
    along.subVectors(end, start);
    const length = along.length();
    glow.position.copy(start).addScaledVector(along, 0.5);
    glow.quaternion.setFromUnitVectors(BAR_UP, along.divideScalar(length || 1));
    glow.scale.set(MEND.radius, length, MEND.radius);
    glowMaterial.opacity =
      (MEND.opacity + MEND.breath * Math.sin(time * MEND.breathRate)) * strength;

    // Each runs from the drone to her, one after another, growing then shrinking on the way.
    for (const [at, mote] of motes.entries()) {
      const run = (time * MEND.pace + at / motes.length) % 1;
      mote.position.lerpVectors(start, end, run);
      mote.scale.setScalar(MEND.moteRadius * Math.sin(Math.PI * run));
    }
    moteMaterial.opacity = MEND.moteOpacity * strength;
  }

  /** One more zap, hidden until a stop is drawn with it. */
  function createZap(): ZapMesh {
    const material = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const bar = new THREE.Mesh(barGeometry, material);
    const spark = new THREE.Mesh(moteGeometry, material);
    const group = new THREE.Group();
    group.add(bar, spark);
    group.visible = false;
    zapGroup.add(group);

    return { group, bar, spark, material };
  }

  /**
   * The stops kept, each a zap from the drone that made it, where it is drawn now (where it was
   * then, once that drone is gone from the squad), to what it stopped, in that drone's colours.
   */
  function drawZaps(interceptions: readonly ShownInterception[]) {
    for (const [index, stop] of interceptions.entries()) {
      const zap = (zaps[index] ??= createZap());
      const drone = meshes.get(stop.drone);
      const { firing, locked } = (drone?.look ?? firstLook).lights;
      // 1 as the stop is made, 0 as the state lets go of it.
      const left = Math.min(1, Math.max(0, 1 - stop.age / INTERCEPT.shown));

      if (drone) {
        start.copy(drone.root.position);
      } else {
        start.set(stop.from.x, stop.from.y, stop.from.z);
      }
      end.set(stop.at.x, stop.at.y, stop.at.z);
      along.subVectors(end, start);
      const length = along.length();
      zap.bar.position.copy(start).addScaledVector(along, 0.5);
      zap.bar.quaternion.setFromUnitVectors(BAR_UP, along.divideScalar(length || 1));
      zap.bar.scale.set(ZAP.radius * left, length, ZAP.radius * left);
      zap.spark.position.copy(end);
      zap.spark.scale.setScalar(ZAP.spark * (1 + (ZAP.swell - 1) * (1 - left)));
      zap.material.color.copy(locked).lerp(firing, left);
      zap.material.opacity = ZAP.opacity * left;
      zap.group.visible = true;
    }

    for (let spare = interceptions.length; spare < zaps.length; spare++) {
      zaps[spare].group.visible = false;
    }
  }

  /**
   * `mesh` as three of the game's copies, where its own meshes would be: `false`, and nothing
   * drawn, when they have no room.
   */
  function copied(mesh: DroneMesh, { flash, shot }: Lit): boolean {
    const { root, look, light } = mesh;
    root.updateMatrix();
    if (!shellCopies.add({ place: root.matrix, color: look.body })) {
      return false;
    }
    eyeSize.set(1 + flash * 0.5, 1 + flash * 1.2, 1);
    place.compose(EYE_AT, NO_TURN, eyeSize).premultiply(root.matrix);
    eyeCopies.add({ place, color: light.color });
    const swell = 1 + shot * 0.3;
    place.makeScale(swell, swell, swell).premultiply(root.matrix);
    bandCopies.add({ place, color: light.color });

    return true;
  }

  /** Have `mesh` drawn by its own meshes (`alone`), or leave it to the copies. */
  function drawAlone(mesh: DroneMesh, alone: boolean) {
    if (mesh.alone === alone) {
      return;
    }
    mesh.alone = alone;
    if (alone) {
      mesh.root.add(mesh.shell, mesh.eye, mesh.band);
    } else {
      mesh.root.remove(mesh.shell, mesh.eye, mesh.band);
    }
  }

  function draw(mesh: DroneMesh, drawn: DrawParams) {
    const { from, drone, alpha, frameTime, camera, fade, powered, repairing, owner } = drawn;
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

    // A shot flares its lights for a moment, and so do a stop and lifting. One that never fired
    // and stopped nothing shows none.
    const fired = drone.sinceShot === null ? 0 : Math.max(0, 1 - drone.sinceShot / FLASH);
    const stop = drawn.sinceStop === null ? 0 : Math.max(0, 1 - drawn.sinceStop / FLASH);
    const shot = Math.max(fired, stop);
    const flash = Math.max(mesh.thrust, shot);
    // Out of ammo, it is as dark as with its owner down, until one comes back.
    const resting =
      !powered || drawn.empty
        ? colors.off
        : repairing
          ? colors.repairing
          : drone.target === null
            ? colors.idle
            : colors.locked;
    light.color.copy(resting).lerp(colors.firing, flash);
    if (brighter !== 1 && powered && !drawn.empty) {
      // Where a bloom spreads light, its lights are past white: there is light to spread.
      light.color.multiplyScalar(brighter);
    }
    // One that flies between the camera and the player fades out instead of filling the screen.
    const opacity = droneOpacity(camera.position.distanceTo(root.position), fade);
    root.visible = opacity > 0.01;
    for (const material of [body, light]) {
      showOpacity(material, opacity);
    }

    // All there, it is three of the game's copies. Its first frame, and while it fades, it is
    // drawn by its own meshes.
    drawAlone(mesh, !(mesh.begun && opacity >= 1 && copied(mesh, { flash, shot })));
    mesh.begun = true;
    if (mesh.alone) {
      eye.scale.set(1 + flash * 0.5, 1 + flash * 1.2, 1);
      // The band swells for a shot only: two drones side by side under her feet have no room.
      band.scale.setScalar(1 + shot * 0.3);
    }

    mesh.jet.visible = mesh.thrust > 0.01;
    mesh.jet.scale.setScalar(mesh.thrust);
    mesh.flame.opacity = JET.opacity * mesh.thrust * opacity;

    // Repairing its owner, its beam comes on, and dies away once it stops; it fades with the drone.
    const mending = repairing && powered ? 1 : 0;
    const mendSeconds = mending > mesh.mending ? MEND.rise : MEND.fall;
    mesh.mending = mending + (mesh.mending - mending) * Math.exp(-frameTime / mendSeconds);
    drawMend(mesh, { owner, strength: mesh.mending * opacity });
  }

  /** Takes a drone's mesh and its beam out of the scene, and lets go of their own materials. */
  function remove({ root, body, light, flame, mend }: DroneMesh) {
    scene.remove(root, mend.group);
    body.dispose();
    light.dispose();
    flame.dispose();
    mend.glowMaterial.dispose();
    mend.moteMaterial.dispose();
  }

  return {
    sync(frame) {
      const { previous, current, alpha, frameTime, camera, fade, powered, kinds, patient } = frame;
      const { owner, interceptions } = frame;
      time += frameTime;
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
        draw(mesh, {
          from,
          drone,
          alpha,
          frameTime,
          camera,
          fade,
          powered,
          repairing,
          empty: kind !== undefined && outOfAmmo(drone, kind),
          sinceStop: sinceStopOf(interceptions, drone.id),
          owner,
        });
      }

      // After the drones: a zap starts where its drone is drawn this frame.
      drawZaps(interceptions);
    },

    dispose() {
      for (const mesh of meshes.values()) {
        remove(mesh);
      }
      meshes.clear();
      for (const { material } of zaps) {
        material.dispose();
      }
      zaps.length = 0;
      zapGroup.clear();
      scene.remove(zapGroup);

      // The shell, the eye and the band are the game's shapes, let go of with its copies.
      jetGeometry.dispose();
      barGeometry.dispose();
      moteGeometry.dispose();
    },
  };
}
