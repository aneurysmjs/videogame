import * as THREE from 'three';
import {
  classicDrawer,
  type Drawer,
  type FrameLoop,
  type GameRenderer,
  type MakeDrawer,
} from '@/modules/game/engine/drawer';
import { createPicture, SKY } from '@/modules/game/engine/look';
import { createProbes, holdsProbes, type Probes } from '@/modules/game/engine/probes';
import { createWorld, type DrawnLevel, type World, type Worn } from '@/modules/game/engine/world';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import type { PropModels } from '@/modules/game/infra/propModels';
import type { PropDefinition } from '@/modules/game/lib/content';
import type { Look } from '@/modules/game/lib/look';
import { bakedAlike, probeLayout } from '@/modules/game/lib/probes';
import { type Lighting, lightingOf, pixelRatioOf, type Quality } from '@/modules/game/lib/quality';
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
   * Whether the shade is lit by a grid of light probes where the tier has one (`Quality.probes`,
   * `engine/probes.ts`): not unless told. The online match's stage is told nothing, and has none.
   */
  probes?: boolean;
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
   * The light and shadow it is drawn with: the tier's, as what draws it keeps them
   * (`lightingOf`), and no grid of light probes where it was not asked for one or the device
   * cannot hold one.
   */
  lighting: Lighting;
  /** Its grid of light probes, baked once the level and its props are in; `null` for none. */
  probes: Probes | null;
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
   * light and are reflected, the two lights' strengths, and what the pipeline's passes do. Where
   * it changes the light a grid of light probes was baked from (`bakedAlike`), the grid is baked
   * again with it once the look has stayed as it is for `REBAKE_AFTER`.
   */
  setLook(look: Look): void;
  /**
   * Release it all: the props' models, every mesh's geometry and materials still in the scene,
   * the renderer with its GL context or its device, and the canvas.
   */
  dispose(): void;
}

/**
 * How long the editor's look stays as it is before the grid of light probes is baked again with
 * it, in milliseconds: long enough for a slider let go of, short enough to see the change.
 */
const REBAKE_AFTER = 300;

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
    probes: probesAsked = false,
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
  const asked = lightingOf(quality, drawer.nodes);
  const { sun } = asked;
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

  // The grid of light probes, where the tier has one and the game asks for it: in the scene now,
  // dark, so every program is made with it from the first frame; baked once the props are in.
  // Only today's renderer is given one (`lightingOf`), so its renderer is a `WebGLRenderer`.
  const classic = renderer as THREE.WebGLRenderer;
  const layout =
    probesAsked && asked.probes && !drawer.nodes
      ? probeLayout({
          halfExtent: level.halfExtent,
          tallest: level.blocks.reduce((top, block) => Math.max(top, block.max.y), 0),
          grid: asked.probes,
        })
      : null;
  const probes =
    layout && holdsProbes(classic, layout.counts)
      ? createProbes({ renderer: classic, scene, level: world.root, layout })
      : null;
  const lighting: Lighting = { ...asked, probes: probes ? asked.probes : null };
  /** The look the stage is drawn with now. */
  let shown = look;
  /** The look the grid's light was last baked with: `null` until the props are in. */
  let bakedWith: Look | null = null;
  /** A bake waiting for the editor's look to stop changing. */
  let rebake: ReturnType<typeof setTimeout> | null = null;
  const bake = () => {
    bakedWith = shown;
    probes?.bake(shown.bounce);
  };
  void world.ready.then(() => {
    if (!disposed) {
      bake();
    }
  });

  let resizeObserver: ResizeObserver | null = null;
  /** The container's size as last measured: reading it each frame would force a layout. */
  let viewHeight = container.clientHeight;
  let viewWidth = container.clientWidth;

  return {
    drawer,
    renderer,
    scene,
    lighting,
    probes,
    loop: drawer.loop,
    drawnBy: drawer.drawnBy,
    height: () => viewHeight,
    width: () => viewWidth,
    setLook(next) {
      picture.set(next);
      drawer.setLook(next);
      shown = next;
      // The editor changed the light the grid was baked from: bake it again once the look stops
      // changing (a bake holds the page, and a slider sends a look a frame). A game never does.
      if (probes && bakedWith && !bakedAlike(bakedWith, next)) {
        if (rebake !== null) {
          clearTimeout(rebake);
        }
        rebake = setTimeout(() => {
          rebake = null;
          if (!disposed) {
            bake();
          }
        }, REBAKE_AFTER);
      }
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
      if (rebake !== null) {
        clearTimeout(rebake);
      }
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

      // The grid and its light, while the renderer can still let go of what it holds of them.
      probes?.dispose();
      // The renderer, and its context or its device with it.
      drawer.dispose();
      renderer.domElement.remove();
    },
  };
}
