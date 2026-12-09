import * as THREE from 'three';
import { createCharacter, setCharacterOpacity } from '@/modules/game/engine/character';
import { createEnemyView } from '@/modules/game/engine/enemies';
import { createKeyboardInput } from '@/modules/game/engine/input';
import { createMouseLook } from '@/modules/game/engine/mouseLook';
import { createShotView } from '@/modules/game/engine/shots';
import { createWorld } from '@/modules/game/engine/world';
import {
  approachDistance,
  characterOpacity,
  clearDistance,
} from '@/modules/game/lib/cameraCollision';
import { applyControls } from '@/modules/game/lib/controls';
import {
  createEnemies,
  type Enemy,
  enemyTargets,
  hitEnemies,
  stepEnemies,
  type Target,
} from '@/modules/game/lib/enemies';
import type { Level } from '@/modules/game/lib/level';
import { orbitOffset } from '@/modules/game/lib/orbit';
import {
  createPlayerState,
  playerBox,
  type PlayerState,
  stepPlayer,
} from '@/modules/game/lib/physics';
import {
  aimPoint,
  INITIAL_SHOOTING,
  muzzleFor,
  type Shot,
  type ShootingState,
  stepShooting,
} from '@/modules/game/lib/shooting';

/** Physics runs at a fixed 60 Hz whatever the display's refresh rate, so a jump is the same jump. */
const STEP = 1 / 60;
/** After a stall (a background tab, a breakpoint) skip ahead rather than replay seconds of physics. */
const MAX_FRAME_TIME = 0.25;

/** The camera orbits a point this high above the player's feet: roughly the shoulders. */
const CAMERA_LOOK_HEIGHT = 1.4;
/**
 * Fraction of the gap to the player the camera's focus closes per second (frame-rate independent).
 * Only *following* is smoothed; turning with the mouse is immediate, or aiming feels like mud.
 */
const CAMERA_FOLLOW = 0.995;
const TURN_FOLLOW = 0.9999;

export interface Game {
  dispose(): void;
}

/** How the game reports to the page (the HUD). Called from the game loop: keep them cheap. */
export interface GameEvents {
  /** An enemy went down; `total` is how many have gone down since the game started. */
  onEnemiesDown?(total: number): void;
}

/**
 * Start the game inside `container`: the canvas is appended to it, and keyboard and mouse input
 * are read from it. Browser-only (WebGL). Throws if WebGL is unavailable. Everything it creates is
 * released by `dispose()`, which the React side must call on unmount.
 */
export function createGame(container: HTMLElement, level: Level, events: GameEvents = {}): Game {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.display = 'block';
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#9ccbea');
  scene.fog = new THREE.Fog('#9ccbea', 30, 70);
  scene.add(createWorld(level));

  const character = createCharacter();
  scene.add(character);

  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);

  const input = createKeyboardInput(container);
  const mouse = createMouseLook(container);
  const shots = createShotView(scene);
  let shooting: ShootingState = INITIAL_SHOOTING;
  const enemyView = createEnemyView(scene);
  let enemies: Enemy[] = createEnemies(level.enemies);
  let previousEnemies = enemies;
  let enemiesDown = 0;

  let player: PlayerState = createPlayerState(level.spawn);
  /** Where the character points. It turns to face the camera's direction whenever it moves. */
  let heading = player.facing;
  // The previous step's position, so rendering can interpolate between the last two steps.
  let previous = { ...player.position };

  /** The smoothed point the camera orbits and looks at. */
  const focus = new THREE.Vector3();
  /** The camera's actual distance: the orbit's, or closer when a block is in the way. */
  let cameraDistance = mouse.orbit().distance;
  const aimRay = new THREE.Vector3();

  /**
   * The shot the cursor asks for: a ray from the camera through the cursor finds what it points
   * at beyond the character, and the shot flies from the character's muzzle to that point. With
   * no cursor over the game, aim at the middle of the view.
   */
  function aimShot(targets: readonly Target[]): Shot {
    const cursor = mouse.cursor() ?? { x: 0, y: 0 };
    // Normalised device coordinates have +y up; the cursor has +y down.
    aimRay.set(cursor.x, -cursor.y, 0.5).unproject(camera).sub(camera.position).normalize();
    const target = aimPoint(camera.position, aimRay, level, cameraDistance, targets);

    return { origin: muzzleFor(player.position, target), target };
  }

  function placeCharacter(alpha: number, frameTime: number) {
    character.position.set(
      previous.x + (player.position.x - previous.x) * alpha,
      previous.y + (player.position.y - previous.y) * alpha,
      previous.z + (player.position.z - previous.z) * alpha,
    );

    // Turn smoothly, the short way round.
    const turn = Math.atan2(
      Math.sin(player.facing - character.rotation.y),
      Math.cos(player.facing - character.rotation.y),
    );
    character.rotation.y += turn * (1 - Math.pow(1 - TURN_FOLLOW, frameTime));
  }

  function placeCamera(frameTime: number, snap = false) {
    const { x, y, z } = character.position;
    focus.lerp(
      { x, y: y + CAMERA_LOOK_HEIGHT, z },
      snap ? 1 : 1 - Math.pow(1 - CAMERA_FOLLOW, frameTime),
    );

    const orbit = mouse.orbit();
    // A unit vector from the character toward the camera.
    const direction = orbitOffset({ ...orbit, distance: 1 });
    const clear = clearDistance(focus, direction, orbit.distance, level.blocks);
    cameraDistance = snap ? clear : approachDistance(cameraDistance, clear, frameTime);

    camera.position.set(
      focus.x + direction.x * cameraDistance,
      focus.y + direction.y * cameraDistance,
      focus.z + direction.z * cameraDistance,
    );
    camera.lookAt(focus);
    setCharacterOpacity(character, characterOpacity(cameraDistance));
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = container;

    if (width === 0 || height === 0) {
      return;
    }

    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  resize();

  character.rotation.y = player.facing;
  placeCharacter(1, 0);
  placeCamera(0, true);

  const timer = new THREE.Timer();
  // Page Visibility: a hidden tab resumes with a zero delta instead of one huge frame.
  timer.connect(document);
  let accumulator = 0;

  renderer.setAnimationLoop((timestamp) => {
    timer.update(timestamp);
    const frameTime = Math.min(timer.getDelta(), MAX_FRAME_TIME);
    accumulator += frameTime;

    while (accumulator >= STEP) {
      previous = player.position;
      const orbit = mouse.orbit();
      // A/D turn the camera like the mouse does; moving turns the character to face it.
      const controlled = applyControls(input.read(), { cameraYaw: orbit.yaw, heading }, STEP);
      mouse.setOrbit({ ...orbit, yaw: controlled.cameraYaw });
      heading = controlled.heading;

      // Enemies move first and never into the player, so the player can treat them as solid.
      previousEnemies = enemies;
      enemies = stepEnemies(enemies, level.enemies, playerBox(player.position), STEP);
      const targets = enemyTargets(enemies);
      player = stepPlayer(
        player,
        controlled.move,
        { halfExtent: level.halfExtent, blocks: [...level.blocks, ...targets] },
        STEP,
      );

      const trigger = mouse.readTrigger();
      const wantsToFire = trigger.held || trigger.pressed || shooting.pending;
      const shot = stepShooting(
        shooting,
        { trigger, shot: wantsToFire ? aimShot(targets) : null },
        level,
        STEP,
        targets,
      );
      shooting = shot.state;

      const hit = hitEnemies(enemies, shot.hits);
      enemies = hit.enemies;
      if (hit.downed > 0) {
        enemiesDown += hit.downed;
        events.onEnemiesDown?.(enemiesDown);
      }

      // Face where you shoot (unless the shot is near-vertical, which has no clear heading).
      if (shot.fired && Math.hypot(shot.fired.x, shot.fired.z) > 0.1) {
        heading = Math.atan2(shot.fired.x, shot.fired.z);
      }

      accumulator -= STEP;
    }

    mouse.tick(frameTime);
    placeCharacter(accumulator / STEP, frameTime);
    placeCamera(frameTime);
    enemyView.sync(previousEnemies, enemies, accumulator / STEP, frameTime, camera);
    shots.sync(shooting, accumulator);
    renderer.render(scene, camera);
  });

  return {
    dispose() {
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      input.dispose();
      mouse.dispose();
      shots.dispose();
      enemyView.dispose();
      timer.dispose();

      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
          object.geometry.dispose();
          for (const material of [object.material].flat()) {
            material.dispose();
          }
        }
      });

      renderer.dispose();
      // Release the GL context now: StrictMode mounts twice in dev, and browsers cap live contexts.
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
