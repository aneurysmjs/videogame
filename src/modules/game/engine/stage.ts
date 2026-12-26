import * as THREE from 'three';
import { createPicture, SKY } from '@/modules/game/engine/look';
import { drawNodes } from '@/modules/game/engine/nodes';
import { createWorld, type DrawnLevel, type World } from '@/modules/game/engine/world';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import type { PropModels } from '@/modules/game/infra/propModels';
import type { PropDefinition } from '@/modules/game/lib/content';
import type { Look } from '@/modules/game/lib/look';

export interface CreateStageParams {
  /** The level drawn: its floor, its blocks and its decor. */
  level: DrawnLevel;
  /** Every prop there is (`content.props`): a block names one by its id. */
  props: readonly PropDefinition[];
  /** Each prop's model, by its id: a block whose prop has none is drawn as its box. */
  models: PropModels;
  /** Where the props' files come from, counted by the loading bar. */
  store: AssetStore;
  /** Draw as a phone can: no shadows at all. */
  lowTier: boolean;
  /** The look it is drawn with at first (`setLook` gives it another). */
  look: Look;
}

/** What a game is drawn on: the renderer and its canvas, and the scene with the level in it. */
export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  /**
   * Size the canvas to the container, and `camera`'s aspect with it: now, and whenever the
   * container is resized.
   */
  fit(camera: THREE.PerspectiveCamera): void;
  /**
   * How tall the view is, in CSS pixels: the container's height as it was last measured (as it
   * was made, at `fit`, and at each resize since), so asking costs the frame no layout.
   */
  height(): number;
  /** How wide the view is, in CSS pixels: measured as `height` is, so asking costs no layout. */
  width(): number;
  /**
   * Draw with `look` from the next frame on: its curve and exposure, how much the surroundings
   * light and are reflected, and the two lights' strengths.
   */
  setLook(look: Look): void;
  /**
   * Release it all: the props' models, every mesh's geometry and materials still in the scene,
   * the renderer and its GL context, and the canvas.
   */
  dispose(): void;
}

/**
 * Set the stage inside `container`: a renderer whose canvas is appended to it, and a scene with
 * its sky, its fog and the level (`createWorld`, the lights with it), drawn with `look`. What
 * both engines draw on: single-player's (`createGame`) and the online match's. Browser-only
 * (WebGL): throws if WebGL is unavailable.
 */
export function createStage(
  container: HTMLElement,
  { level, props, models, store, lowTier, look }: CreateStageParams,
): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  // The cut's look, the particles and the scope's lens are node materials (`engine/nodes.ts`).
  drawNodes(renderer);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = !lowTier;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.display = 'block';
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  // The sky is its horizon's colour all over, and the fog fades the far end of the level into it.
  scene.background = new THREE.Color(SKY.horizon);
  scene.fog = new THREE.Fog(SKY.horizon, 30, 70);
  // Its props are fetched through the store, and counted by the loading bar.
  const world: World = createWorld(level, { props, models, store });
  scene.add(world.root);
  const picture = createPicture({ renderer, scene, lights: world.lights });
  picture.set(look);

  let resizeObserver: ResizeObserver | null = null;
  /** The container's size as last measured: reading it each frame would force a layout. */
  let viewHeight = container.clientHeight;
  let viewWidth = container.clientWidth;

  return {
    renderer,
    scene,
    height: () => viewHeight,
    width: () => viewWidth,
    setLook: picture.set,

    fit(camera) {
      function resize() {
        const { clientWidth: width, clientHeight: height } = container;
        viewHeight = height;
        viewWidth = width;

        if (width === 0 || height === 0) {
          return;
        }

        renderer.setSize(width, height, false);
        renderer.domElement.style.width = '100%';
        renderer.domElement.style.height = '100%';
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      }

      resizeObserver?.disconnect();
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(container);
      resize();
    },

    dispose() {
      resizeObserver?.disconnect();
      world.dispose();
      picture.dispose();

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
