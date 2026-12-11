import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { disposeObject, fitModel, loadModel } from '@/modules/game/engine/character';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import type { CharacterModel } from '@/modules/game/infra/characterModels';
import { PLAYER_SIZE } from '@/modules/game/lib/physics';

/** Seconds one animation takes to blend into the next. */
const BLEND = 0.25;
/** How fast she turns by herself until someone turns her (OrbitControls' units: ~30 s a turn at 2). */
const AUTO_TURN = 1.5;

/** A look at the player's model, on its own canvas, outside the game. */
export interface ModelPreview {
  /** Blend into the clip of that name (one of those `onLoad` gave). */
  play(clip: string): void;
  /** Turn the model as the editor's "Turn the model" does in the game, in degrees. */
  setTurn(degrees: number): void;
  dispose(): void;
}

/** A model loaded for the preview: the names of all its clips, and the one playing. */
export interface ModelPreviewLoaded {
  clips: string[];
  playing: string | null;
}

export interface CreateModelPreviewParams {
  model: CharacterModel;
  /** Where its files come from: the page's store, so what the game has is not fetched again. */
  store: AssetStore;
  turn?: number;
  onLoad?: (loaded: ModelPreviewLoaded) => void;
  onError?: (error: unknown) => void;
}

/**
 * Show `model` in `container`, turning slowly, to be turned by dragging, and playing its idle (or
 * its first clip). `onLoad` gets the names of all its clips (its own, and those in files of
 * their own: any file, by its name) and the one playing, once it has loaded; `onError` is told
 * if it doesn't. Its files come from `store`, so what the game already has is not fetched again.
 * A WebGL context of its own, separate from the game's: browser only, throws without WebGL, and
 * `dispose()` releases all of it. It draws only while it is on screen.
 */
export function createModelPreview(
  container: HTMLElement,
  { model, store, turn = 0, onLoad, onError }: CreateModelPreviewParams,
): ModelPreview {
  // Transparent, so the page's own background shows behind her.
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.domElement.style.display = 'block';
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#5d6b73', 2.2));
  const sun = new THREE.DirectionalLight('#ffffff', 2.4);
  sun.position.set(2, 4, 3);
  scene.add(sun);
  // A soft dark patch under her feet, so she stands on something.
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(0.7, 48),
    new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.25 }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const middle = PLAYER_SIZE.height / 2;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  // In front of her (+z is where she faces), a little above her middle.
  camera.position.set(0, middle + 0.4, 4.6);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, middle, 0);
  controls.enablePan = false;
  // The wheel would take over the sidebar's scrolling while the pointer is on her.
  controls.enableZoom = false;
  controls.enableDamping = true;
  // From a little below her eyes to nearly overhead: never under the floor.
  controls.minPolarAngle = 0.2;
  controls.maxPolarAngle = Math.PI / 2 + 0.05;
  controls.autoRotate = true;
  controls.autoRotateSpeed = AUTO_TURN;
  // Once someone takes hold of her, she stays where they leave her.
  const stopTurning = () => {
    controls.autoRotate = false;
  };
  controls.addEventListener('start', stopTurning);
  controls.update();

  let body: THREE.Group | null = null;
  /** What the clips animate: the mixer's root. */
  let animated: THREE.Object3D | null = null;
  let mixer: THREE.AnimationMixer | null = null;
  const actions = new Map<string, THREE.AnimationAction>();
  let playing: THREE.AnimationAction | null = null;
  let turnDegrees = turn;
  let disposed = false;

  const play = (name: string) => {
    const next = actions.get(name);
    if (!next || next === playing) {
      return;
    }

    next.reset().setEffectiveWeight(1).fadeIn(BLEND).play();
    playing?.fadeOut(BLEND);
    playing = next;
  };

  // With every animation file it has, played by the game or not.
  /** Lets go of its files in the store. */
  let release = () => {};
  loadModel(model, { store, everything: true }).then(
    (gltf) => {
      if (disposed) {
        disposeObject(gltf.scene);
        gltf.release();
        return;
      }

      release = gltf.release;
      const fitted = fitModel(gltf);
      body = fitted.body;
      body.scale.setScalar(PLAYER_SIZE.height / fitted.height);
      body.rotation.y = THREE.MathUtils.degToRad(turnDegrees);
      scene.add(body);

      // Every clip as it was made (the game's jump is changed to suit its physics; not here).
      animated = fitted.scene;
      mixer = new THREE.AnimationMixer(animated);
      // The model's own clips, then those in files of their own (each called by its file's name).
      const clips = [...gltf.animations, ...Object.values(gltf.files)];
      for (const clip of clips) {
        actions.set(clip.name, mixer.clipAction(clip));
      }
      const first = fitted.idle?.name ?? clips[0]?.name ?? null;
      if (first) {
        play(first);
      }

      onLoad?.({ clips: [...actions.keys()], playing: first });
    },
    (error: unknown) => {
      if (!disposed) {
        onError?.(error);
      }
    },
  );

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

  const timer = new THREE.Timer();
  timer.connect(document);
  const draw = (timestamp: number) => {
    timer.update(timestamp);
    mixer?.update(Math.min(timer.getDelta(), 0.1));
    controls.update();
    renderer.render(scene, camera);
  };

  // Scrolled out of the sidebar, or the sidebar closed: nothing to draw.
  const visibility = new IntersectionObserver(([entry]) => {
    renderer.setAnimationLoop(entry?.isIntersecting ? draw : null);
  });
  visibility.observe(container);

  return {
    play,

    setTurn(degrees) {
      turnDegrees = degrees;
      if (body) {
        body.rotation.y = THREE.MathUtils.degToRad(degrees);
      }
    },

    dispose() {
      disposed = true;
      release();
      renderer.setAnimationLoop(null);
      visibility.disconnect();
      resizeObserver.disconnect();
      controls.removeEventListener('start', stopTurning);
      controls.dispose();
      timer.dispose();
      mixer?.stopAllAction();
      if (animated) {
        mixer?.uncacheRoot(animated);
      }
      disposeObject(scene);
      renderer.dispose();
      // Release the GL context now: a browser allows only a few, and the game holds one too.
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
