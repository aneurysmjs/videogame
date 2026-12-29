import * as THREE from 'three';
import {
  classicDrawer,
  type Drawer,
  type FrameLoop,
  type GameRenderer,
  type MakeDrawer,
} from '@/modules/game/engine/drawer';
import { createPicture, SKY } from '@/modules/game/engine/look';
import { createWorld, type DrawnLevel, type World, type Worn } from '@/modules/game/engine/world';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import type { PropModels } from '@/modules/game/infra/propModels';
import type { PropDefinition } from '@/modules/game/lib/content';
import type { Look } from '@/modules/game/lib/look';
import { lightingOf, pixelRatioOf, type Quality } from '@/modules/game/lib/quality';
import type { DrawnBy } from '@/modules/game/lib/renderer';

export interface CreateStageParams {
  /** The level drawn: its floor, its blocks and its decor. */
  level: DrawnLevel;
  /** Every prop there is (`content.props`): a block names one by its id. */
  props: readonly PropDefinition[];
  /** Each prop's model, by its id: a block whose prop has none is drawn as its box. */
  models: PropModels;
  /** Where the props' files come from, counted by the loading bar. */
  store: AssetStore;
  /** What the level wears (`lib/surface.ts`): nothing unless given. */
  worn?: Worn;
  /**
   * How much of the picture it is drawn with (`lib/quality.ts`): its render scale, whether the
   * sun casts shadows and from what map, whether today's renderer is kept whatever is given, and
   * the passes a frame goes through.
   */
  quality: Quality;
  /** The look it is drawn with at first (`setLook` gives it another). */
  look: Look;
  /**
   * What makes the renderer (`engine/drawer.ts`): today's `WebGLRenderer` unless given. A
   * quality that says so (the low tier's) keeps today's whatever is given.
   */
  drawer?: MakeDrawer;
  /** Whether the GPU's time is wanted (the admin's readout, a benchmark): not unless told. */
  timed?: boolean;
  /**
   * Told, once, that the stage cannot be drawn: its renderer did not start, or lost its device.
   * Its loop has stopped by then. Never told once the stage is disposed.
   */
  onFailure?(error: unknown): void;
}

/** What a game is drawn on: the renderer and its canvas, and the scene with the level in it. */
export interface Stage {
  /** What draws it: the renderer, and what one renderer does another way than the other. */
  drawer: Drawer;
  renderer: GameRenderer;
  scene: THREE.Scene;
  /**
   * Have `frame` called for every frame, from the moment the renderer can draw (three.js's new
   * one starts first): `null` stops it.
   */
  loop(frame: FrameLoop | null): void;
  /** What is drawing, or `null` while the renderer has not started. */
  drawnBy(): DrawnBy | null;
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
   * light and are reflected, the two lights' strengths, and what the pipeline's passes do.
   */
  setLook(look: Look): void;
  /**
   * Release it all: the props' models, every mesh's geometry and materials still in the scene,
   * the renderer with its GL context or its device, and the canvas.
   */
  dispose(): void;
}

/**
 * Set the stage inside `container`: a renderer whose canvas is appended to it, and a scene with
 * its sky, its fog and the level (`createWorld`, the lights with it), drawn with `look`. What
 * both engines draw on: single-player's (`createGame`) and the online match's. Browser-only:
 * throws if today's renderer is asked for and WebGL is unavailable; three.js's new renderer
 * starts after this returns, and tells `onFailure` if it cannot.
 */
export function createStage(
  container: HTMLElement,
  {
    level,
    props,
    models,
    store,
    worn,
    quality,
    look,
    drawer: makeDrawer = classicDrawer,
    timed = false,
    onFailure,
  }: CreateStageParams,
): Stage {
  let disposed = false;
  // The low tier (a phone's) keeps today's renderer: the new one is the admin's to try, on a desk.
  const drawer = (quality.classicOnly ? classicDrawer : makeDrawer)({
    timed,
    passes: quality.passes,
    onFailure(error) {
      if (!disposed) {
        onFailure?.(error);
      }
    },
  });
  const { renderer } = drawer;
  renderer.setPixelRatio(pixelRatioOf(window.devicePixelRatio, quality.renderScale));
  renderer.shadowMap.enabled = quality.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.display = 'block';
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  // The sky is its horizon's colour all over, and the fog fades the far end of the level into it.
  scene.background = new THREE.Color(SKY.horizon);
  scene.fog = new THREE.Fog(SKY.horizon, 30, 70);
  // Its props are fetched through the store, and counted by the loading bar.
  // three.js's new renderer keeps the shadows a game always had, whatever the tier asks. A tier
  // with none still has the sun set up as ever: nothing is drawn from it.
  const { sun } = lightingOf(quality, drawer.nodes);
  const world: World = createWorld(level, {
    props,
    models,
    store,
    sun: sun ?? undefined,
    worn,
  });
  scene.add(world.root);
  const picture = createPicture({
    renderer,
    scene,
    lights: world.lights,
    surroundings: drawer.surroundings,
  });
  picture.set(look);
  drawer.setLook(look);

  let resizeObserver: ResizeObserver | null = null;
  /** The container's size as last measured: reading it each frame would force a layout. */
  let viewHeight = container.clientHeight;
  let viewWidth = container.clientWidth;

  return {
    drawer,
    renderer,
    scene,
    loop: drawer.loop,
    drawnBy: drawer.drawnBy,
    height: () => viewHeight,
    width: () => viewWidth,
    setLook(next) {
      picture.set(next);
      drawer.setLook(next);
    },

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
      disposed = true;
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

      // The renderer, and its context or its device with it.
      drawer.dispose();
      renderer.domElement.remove();
    },
  };
}
