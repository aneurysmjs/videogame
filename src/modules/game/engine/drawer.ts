import * as THREE from 'three';
import { createGpuTimer, type GpuTimer } from '@/modules/game/engine/gpuTimer';
import { classicSurroundings, type Surroundings } from '@/modules/game/engine/look';
import { drawNodes } from '@/modules/game/engine/nodes';
import type { DrawnBy } from '@/modules/game/lib/renderer';

/**
 * What draws a game: a renderer of three.js, and what one does another way than the other
 * (phase 3 of the rendering plan). The stage is given what makes one (`MakeDrawer`), and the
 * engine asks the drawer, never a renderer by its class:
 *
 * - `classicDrawer`, here: today's `WebGLRenderer`, with its handler for the game's node
 *   materials (`engine/nodes.ts`). What a game is drawn by unless it is given another.
 * - `nodeDrawer` (`engine/nodeDrawer.ts`): three.js's `WebGPURenderer`, on WebGPU or on its own
 *   WebGL 2. Its code is in a chunk of its own, fetched only when it is chosen
 *   (`infra/loadDrawer.ts`): nothing here imports it.
 */

/** What a renderer counts, and what it is told to count a frame at a time. */
export interface RendererInfo {
  /** Whether what it counts starts over at each draw: off, a frame of several passes is one. */
  autoReset: boolean;
  /** What a frame draws is counted from none. */
  reset(): void;
}

/** Whether shadows are drawn, and how their edges are filtered. */
export interface ShadowSwitch {
  enabled: boolean;
  type: THREE.ShadowMapType | null;
}

/**
 * A renderer of three.js as the engine draws with it: what `WebGLRenderer` and
 * `WebGPURenderer` both have, by the same names and meaning the same.
 */
export interface GameRenderer {
  readonly domElement: HTMLCanvasElement;
  readonly info: RendererInfo;
  readonly shadowMap: ShadowSwitch;
  /** Whether a draw clears what it draws into first. */
  autoClear: boolean;
  toneMapping: THREE.ToneMapping;
  toneMappingExposure: number;
  setPixelRatio(value: number): void;
  getPixelRatio(): number;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  getDrawingBufferSize(target: THREE.Vector2): THREE.Vector2;
  /** Draw into `target` from now on, or into the canvas again (`null`). */
  setRenderTarget(target: THREE.RenderTarget<THREE.Texture | THREE.Texture[]> | null): void;
  getRenderTarget(): THREE.RenderTarget | null;
  /** Forget how far everything drawn so far is: what is drawn next goes over it. */
  clearDepth(): unknown;
  render(scene: THREE.Object3D, camera: THREE.Camera): unknown;
}

/** What a frame drew, and what the renderer holds on the GPU. */
export interface DrawnCounts {
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  /** Shader programs held (`WebGLRenderer`), or shader modules (`WebGPURenderer`). */
  programs: number;
}

/** The square the scope's zoomed view is drawn into (`engine/scope.ts`). */
export interface LensTarget {
  target: THREE.RenderTarget;
  /** Whether it holds colours as the screen shows them, not light: the lens turns them back. */
  encoded: boolean;
}

/** A frame of the loop: given the time it was asked for, in ms. */
export type FrameLoop = (time: number) => void;

export interface Drawer {
  readonly renderer: GameRenderer;
  /**
   * Whether every material is drawn as nodes and puts out light, the tone curve and the
   * screen's colours laid on after, over the whole frame (three.js's new renderer). A view asks
   * only where it must make ready another way (`engine/fragments.ts`: the cut's look is fogged
   * by three.js's own fog there).
   */
  readonly nodes: boolean;
  /**
   * Have `frame` called for every frame, from the moment it can draw: at once, or once it has
   * started. `null` stops it.
   */
  loop(frame: FrameLoop | null): void;
  /** What is drawing, or `null` while it has not started. */
  drawnBy(): DrawnBy | null;
  /** The surroundings as it lights and reflects with them, from their picture: its to keep. */
  surroundings(picture: THREE.DataTexture): Surroundings;
  /** The scope's square, for a look with a tone curve (`curved`) or without one. */
  lensTarget(curved: boolean): LensTarget;
  /**
   * Draw `scene` once more this frame (the scope's lens), with the shadows as the frame drew
   * them: they are not drawn again for it.
   */
  drawAgain(scene: THREE.Scene, camera: THREE.Camera): void;
  /**
   * Have made what `scene` is drawn with from `camera`, without drawing it. `false` where it
   * cannot at once: whoever asked draws it once, out of sight.
   */
  compile(scene: THREE.Scene, camera: THREE.Camera): boolean;
  /**
   * Before a frame of `scene` is drawn: have made what it has gained that does not show yet (a
   * muzzle's flash until a shot, a health bar until a hit), so that showing it makes nothing on
   * a frame of the fight. Today's renderer makes nothing ahead here: its few programs are
   * shared by nearly everything, and made as the level comes in.
   */
  ahead(scene: THREE.Scene): void;
  /** What the frame drew so far, and what is held on the GPU. */
  counts(): DrawnCounts;
  /** A timer of the GPU's own work, or `null` where there is none. Asked once it draws. */
  gpuTimer(): GpuTimer | null;
  /** Release the renderer and what it holds on the GPU. The canvas is the stage's to take away. */
  dispose(): void;
}

export interface MakeDrawerParams {
  /** Whether the GPU's time is wanted (the admin's readout, a benchmark): timed only then. */
  timed: boolean;
  /**
   * Told, once, that it cannot draw: it did not start, or it lost its device. It has stopped
   * its loop by then. Never told once disposed.
   */
  onFailure(error: unknown): void;
}

/** What makes a drawer, as the stage is given it. */
export type MakeDrawer = (params: MakeDrawerParams) => Drawer;

/**
 * The scope's square on today's renderer, for a look with a tone curve (`curved`) or without
 * one.
 *
 * Without one it is as it always was: sRGB, so 8 bits a colour band no darker than the screen,
 * the scene drawn into it in linear light and the graphics card encoding it.
 *
 * With one, the view must go through the curve as the frame round it does, and three.js (0.187)
 * leaves the curve out of whatever is drawn into a render target, with one exception: a target
 * marked as a headset's display (`isXRRenderTarget`) is drawn as the canvas is, the curve applied
 * and the colours encoded by each material. So the square is marked as one, and holds plain 8-bit
 * colours as the screen shows them (`RGBA8`: the card must not encode them a second time), which
 * the lens's shader turns back into light. Every material is then drawn into it by the very
 * program that draws it on the canvas: a blast seen through the scope is the blast seen beside
 * it, and looking through a scope for the first time makes no second set of programs (the long
 * frame it cost without a curve).
 */
function classicLensTarget(curved: boolean): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    samples: 4,
    colorSpace: THREE.SRGBColorSpace,
    generateMipmaps: false,
    minFilter: THREE.LinearFilter,
  });
  if (curved) {
    Object.assign(target, { isXRRenderTarget: true });
    target.texture.internalFormat = 'RGBA8';
  }

  return target;
}

/** `WebGLRenderer` as the engine draws with it. */
const DRAWN_BY: DrawnBy = { renderer: 'WebGLRenderer', backend: 'WebGL 2' };

/**
 * `renderer`, today's, as the engine draws with it: every answer is what the engine did with a
 * `WebGLRenderer` before it had a choice. It can draw from the start, and tells of no failure
 * (three.js takes a lost context back by itself).
 */
export function classicDrawerOf(renderer: THREE.WebGLRenderer): Drawer {
  return {
    renderer,
    nodes: false,

    loop(frame) {
      renderer.setAnimationLoop(frame);
    },

    drawnBy: () => DRAWN_BY,
    surroundings: classicSurroundings(renderer),
    lensTarget: (curved) => ({ target: classicLensTarget(curved), encoded: curved }),

    drawAgain(scene, camera) {
      const shadowsWere = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      renderer.render(scene, camera);
      renderer.shadowMap.autoUpdate = shadowsWere;
    },

    compile(scene, camera) {
      renderer.compile(scene, camera);

      return true;
    },

    ahead: () => undefined,

    counts() {
      const { render, memory, programs } = renderer.info;

      return {
        drawCalls: render.calls,
        triangles: render.triangles,
        geometries: memory.geometries,
        textures: memory.textures,
        programs: programs?.length ?? 0,
      };
    },

    gpuTimer: () => createGpuTimer(renderer),

    dispose() {
      renderer.dispose();
      // Release the GL context now: StrictMode mounts twice in dev, and browsers cap live contexts.
      renderer.forceContextLoss();
    },
  };
}

/**
 * Today's renderer: `WebGLRenderer`, with its handler for what is drawn as nodes (the cut's
 * look, the particles and the scope's lens, `engine/nodes.ts`). Throws if WebGL is unavailable.
 */
export const classicDrawer: MakeDrawer = () => {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  drawNodes(renderer);

  return classicDrawerOf(renderer);
};
