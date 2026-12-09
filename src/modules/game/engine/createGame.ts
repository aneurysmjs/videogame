import * as THREE from 'three';
import { createCharacter } from '@/modules/game/engine/character';
import { KeyboardInput } from '@/modules/game/engine/input';
import { MouseLook } from '@/modules/game/engine/mouseLook';
import { createWorld } from '@/modules/game/engine/world';
import type { Level } from '@/modules/game/lib/level';
import { cameraRelative, orbitOffset } from '@/modules/game/lib/orbit';
import { createPlayerState, type PlayerState, stepPlayer } from '@/modules/game/lib/physics';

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

/**
 * Start the game inside `container`: the canvas is appended to it, and keyboard and mouse input
 * are read from it. Browser-only (WebGL). Throws if WebGL is unavailable. Everything it creates is
 * released by `dispose()`, which the React side must call on unmount.
 */
export function createGame(container: HTMLElement, level: Level): Game {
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

  const input = new KeyboardInput(container);
  const mouse = new MouseLook(container);

  let player: PlayerState = createPlayerState(level.spawn);
  // The previous step's position, so rendering can interpolate between the last two steps.
  let previous = { ...player.position };

  /** The smoothed point the camera orbits and looks at. */
  const focus = new THREE.Vector3();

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

    const offset = orbitOffset(mouse.orbit);
    camera.position.set(focus.x + offset.x, focus.y + offset.y, focus.z + offset.z);
    camera.lookAt(focus);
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
      // The keyboard says "forward"; the camera's yaw says which way that is in the world.
      player = stepPlayer(player, cameraRelative(input.read(), mouse.orbit.yaw), level, STEP);
      accumulator -= STEP;
    }

    placeCharacter(accumulator / STEP, frameTime);
    placeCamera(frameTime);
    renderer.render(scene, camera);
  });

  return {
    dispose() {
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      input.dispose();
      mouse.dispose();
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
