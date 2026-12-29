import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { createTargetsKept } from '@/modules/game/engine/census';
import type {
  Drawer,
  FrameLoop,
  GameRenderer,
  MakeDrawer,
  MakeDrawerParams,
} from '@/modules/game/engine/drawer';
import { holdFades } from '@/modules/game/engine/fade';
import { createGpuTimer, type GpuTimer } from '@/modules/game/engine/gpuTimer';
import { softToneMapping } from '@/modules/game/engine/nodes';
import { type Drawable, holdLooks, isStandIn } from '@/modules/game/engine/standIn';
import type { GpuTime } from '@/modules/game/lib/stats';

/**
 * three.js's new renderer as the engine draws with it (`engine/drawer.ts`): `WebGPURenderer`,
 * on WebGPU or on its own WebGL 2 backend. **The only file that imports it**, and loaded with
 * `import()` only when an admin chooses it (`infra/loadEngine.ts`), so its code is in a chunk of
 * its own that a player's page never fetches.
 *
 * What it does another way than today's renderer (three.js 0.187):
 *
 * - **It starts after it is made** (`init()`): until then it cannot draw, nor say what it draws
 *   through. Asked for WebGPU where the browser has none, it starts on its WebGL 2 backend
 *   without a word: `drawnBy` says which.
 * - **Every material is drawn as nodes**, each putting out light: fog is mixed into the light,
 *   and the tone curve and the screen's colours are laid on after, over the whole frame (it
 *   draws the frame into a target of half floats, four samples a pixel, then that target onto
 *   the canvas).
 * - **What it makes for a draw it keeps only while something is drawn with it** (a material's
 *   shader as written from its nodes, the shader modules, the pipeline): each is counted by its
 *   users and let go of with the last. So what is made ahead (a fade, a cut's pieces, the scope)
 *   is held by something that stays (`engine/fade.ts`, `engine/fragments.ts`, `engine/scope.ts`).
 * - **A pipeline is one blending, one depth setting, one side and one layout of vertices**,
 *   where a program of today's renderer knows none of them: many more of them, most with one
 *   user. What comes into the scene hidden (a muzzle's flash, a health bar) would have its
 *   pipeline made as it first shows, in the fight: `ahead` has it made as it comes in.
 * - **It draws the shadows again for every camera**: once more for the scope's lens, unless the
 *   lights are told not to (`drawAgain`).
 * - **A frame that throws is called again**: its loop asks for the next frame first, where
 *   today's asks after and so stops. A frame is stopped here at its first throw, and told as a
 *   failure.
 * - **It has no `compile` that returns once the work is done** (`compileAsync` alone).
 * - **Its disposal waits for its start**, and takes its device or its context with it: there is
 *   no `forceContextLoss`.
 */

/** Which of the browser's APIs the new renderer is asked to draw through. */
export type NodeBackend = 'webgpu' | 'webgl2';

/** A device lost, as three.js tells of it. */
interface DeviceLoss {
  api: string;
  message: string;
  reason: string | null;
}

/** The backend's queries of the GPU's clock, one pair a pass (three.js's own, not in its types). */
interface PassTimes {
  /** Milliseconds each pass took, by its id: `r:<draw>:<context>:f<frame>`. */
  timestamps: Map<string, number>;
}

/** What of the renderer's backend this file reaches: not all of it is in three.js's typings. */
interface Backend {
  readonly isWebGPUBackend?: boolean;
  /** The WebGL 2 backend's context. */
  readonly gl?: WebGL2RenderingContext;
  /** Whether each pass is timed on the GPU: asked for as the renderer is made. */
  trackTimestamp: boolean;
  timestampQueryPool: { render: PassTimes | null };
}

/** The renderer with what this file reaches that its typings leave out. */
interface Reached {
  backend: Backend;
  onDeviceLost(info: DeviceLoss): void;
  library: { addToneMapping(curve: unknown, mapping: THREE.ToneMapping): void };
}

/** A light that casts shadows, and whether they are drawn again as it is drawn with. */
interface ShadowLight {
  shadow: { autoUpdate: boolean };
}

/**
 * The GPU's time for a frame on WebGPU: three.js marks the GPU's clock as each pass of a frame
 * begins and ends (`timestamp-query`), and a frame's time is its passes' added up (the shadows,
 * the frame, the frame onto the canvas, a scope's lens). The answers are read back a few frames
 * late. Chrome rounds each mark to a tenth of a millisecond unless it is run with
 * `--enable-webgpu-developer-features`.
 *
 * Not the same measure as today's renderer's: a WebGL timer query is the time between the
 * frame's first command and its last on the GPU, whatever else the GPU did between them.
 */
function createPassTimer(renderer: WebGPURenderer): GpuTimer | null {
  const { backend } = renderer as unknown as Reached;

  if (!backend.trackTimestamp) {
    return null;
  }

  /** The loop's frames still waited on, by three.js's own number for each. */
  const waiting = new Map<number, number>();
  let answered: GpuTime[] = [];
  let disposed = false;

  /** Add up what three.js has read back, a frame at a time, and keep the frames waited on. */
  function read() {
    const times = backend.timestampQueryPool.render?.timestamps;

    if (disposed || !times) {
      return;
    }

    const sums = new Map<number, number>();
    for (const [id, milliseconds] of times) {
      const drawn = Number(id.slice(id.lastIndexOf(':f') + 2));
      sums.set(drawn, (sums.get(drawn) ?? 0) + milliseconds);
    }
    for (const [drawn, milliseconds] of sums) {
      const frame = waiting.get(drawn);
      if (frame !== undefined) {
        waiting.delete(drawn);
        answered.push({ frame, seconds: milliseconds / 1000 });
      }
    }
  }

  return {
    begin(frame) {
      waiting.set(renderer.info.frame, frame);
      // A frame never answered (a read given up on) must not be waited on for ever.
      if (waiting.size > 256) {
        waiting.delete(waiting.keys().next().value!);
      }
    },

    end() {
      // Read back what has been drawn so far: whole frames, since it is asked at a frame's end.
      renderer.resolveTimestampsAsync('render').then(read, () => undefined);
    },

    take() {
      const taken = answered.sort((a, b) => a.frame - b.frame);
      answered = [];

      return taken;
    },

    dispose() {
      disposed = true;
      waiting.clear();
      answered = [];
    },
  };
}

/**
 * The lights of `scene` that cast shadows. Looked for once a scene: the level's sun is there
 * from the start, and no light that comes and goes casts one.
 */
function shadowLightsOf(scene: THREE.Scene): ShadowLight[] {
  const lights: ShadowLight[] = [];
  scene.traverse((object) => {
    const light = object as Partial<THREE.Light & ShadowLight>;
    if (light.isLight && light.castShadow && light.shadow) {
      lights.push({ shadow: light.shadow });
    }
  });

  return lights;
}

function isDrawable(object: THREE.Object3D): object is Drawable {
  const { isMesh, isLine, isPoints } = object as Partial<THREE.Mesh & THREE.Line & THREE.Points>;

  return isMesh === true || isLine === true || isPoints === true;
}

/** What has what a scene gains hidden made as it comes in (`Drawer.ahead`). */
interface Keeper {
  ahead(scene: THREE.Scene): void;
}

/**
 * Looks through a scene for what it has gained since it last looked, and gives everything that
 * came in hidden (itself, or under something hidden) a stand-in (`engine/standIn.ts`): the same
 * geometry and copies of its materials, drawn once out of sight, by the frame about to be drawn.
 * What three.js made for that draw it keeps, so the thing itself shows later with nothing made.
 * A mesh made to fade is given its two instead (`holdFades`).
 *
 * What comes in showing is drawn by itself, and needs none. What shows but is out of the
 * camera's view as it comes in is made when it is first seen, as it is by today's renderer.
 */
function createKeeper(): Keeper {
  const seen = new WeakSet<THREE.Object3D>();

  /** Everything under `object` not seen before that does not show, into `hidden`. */
  function look(object: THREE.Object3D, shown: boolean, hidden: Drawable[]) {
    const shows = shown && object.visible;
    // What has no points yet is looked at again once it has some: there is nothing of it to draw
    // (lines made empty and filled later, as the studio's physics debug view's are).
    if (isDrawable(object) && !seen.has(object) && object.geometry.hasAttribute('position')) {
      seen.add(object);
      if (!shows && !isStandIn(object)) {
        hidden.push(object);
      }
    }
    for (const child of object.children) {
      look(child, shows, hidden);
    }
  }

  return {
    ahead(scene) {
      const hidden: Drawable[] = [];
      look(scene, true, hidden);
      for (const mesh of hidden) {
        if (!holdFades(mesh)) {
          const copies = [mesh.material].flat().map((material) => material.clone());
          holdLooks({ mesh, looks: [copies], castShadow: mesh.castShadow });
        }
      }
    },
  };
}

/**
 * What makes three.js's new renderer, on `backend`: asked for WebGPU, it draws through WebGL 2
 * where the browser has no WebGPU.
 */
export function nodeDrawer(backend: NodeBackend): MakeDrawer {
  return ({ timed, onFailure }: MakeDrawerParams): Drawer => {
    const renderer = new WebGPURenderer({
      antialias: true,
      forceWebGL: backend === 'webgl2',
      // Its WebGL 2 backend is timed as today's renderer is, round the whole frame (`gpuTimer`).
      trackTimestamp: timed && backend === 'webgpu',
    });
    const reached = renderer as unknown as Reached;
    // The look's own curve (`lib/look.ts`), which three.js's library does not know.
    reached.library.addToneMapping(softToneMapping, THREE.CustomToneMapping);
    // A mesh's place as the camera sees it worked out here and not on the card, as today's
    // renderer does: the same outlines.
    renderer.highPrecision = true;

    let disposed = false;
    let failed = false;
    let started = false;
    let wanted: FrameLoop | null = null;
    const shadowLights = new WeakMap<THREE.Scene, ShadowLight[]>();
    const keeper = createKeeper();

    /** It cannot draw: stop, and say so once. */
    function fail(error: unknown) {
      if (disposed || failed) {
        return;
      }
      failed = true;
      if (started) {
        renderer.setAnimationLoop(null).catch(() => undefined);
      }
      onFailure(error);
    }

    /**
     * `frame`, stopped at its first throw. three.js asks for the next frame before it calls this
     * one, so a draw that throws (a canvas that gives no context, though the device was given)
     * would throw again sixty times a second, and nobody would be told.
     */
    function guarded(frame: FrameLoop): FrameLoop {
      return (time) => {
        try {
          frame(time);
        } catch (error) {
          fail(error);
          throw error;
        }
      };
    }

    // three.js's own answer first (it stops drawing, and says why in the console).
    const lost = reached.onDeviceLost.bind(renderer);
    reached.onDeviceLost = (info) => {
      lost(info);
      fail(new Error(`The ${info.api} device was lost: ${info.message}`));
    };

    renderer.init().then(
      () => {
        started = true;
        // Where WebGPU was asked for and WebGL 2 draws, nothing times each pass.
        if (reached.backend.isWebGPUBackend !== true) {
          reached.backend.trackTimestamp = false;
        }
        if (!disposed && !failed && wanted !== null) {
          renderer.setAnimationLoop(wanted).catch(fail);
        }
      },
      (error: unknown) => fail(error),
    );

    const handed = createTargetsKept();

    return {
      renderer: renderer as unknown as GameRenderer,
      nodes: true,
      // No pipeline here: the passes are today's renderer's (phase 4 of the plan), and this one
      // draws a frame as phase 3 left it, whatever the tier asks for.
      glows: false,

      loop(frame) {
        wanted = frame === null ? null : guarded(frame);
        if (started && !disposed && !failed) {
          renderer.setAnimationLoop(wanted).catch(fail);
        }
      },

      drawnBy: () =>
        started
          ? {
              renderer: 'WebGPURenderer',
              backend: reached.backend.isWebGPUBackend === true ? 'WebGPU' : 'WebGL 2',
            }
          : null,

      // The picture itself: three.js blurs it for every roughness as a scene is first drawn
      // with it, and keeps the result for as long as the picture is.
      surroundings: (picture) => ({ texture: picture, dispose: () => picture.dispose() }),

      // As the target three.js draws the frame into (`Renderer._getFrameBufferTarget`): light, in
      // half floats, as many samples. What draws the frame then draws the lens, with nothing
      // new made, and the lens is given the light a highlight really has.
      lensTarget: () => ({
        target: handed.keep(
          new THREE.RenderTarget(1, 1, {
            type: THREE.HalfFloatType,
            format: THREE.RGBAFormat,
            colorSpace: THREE.LinearSRGBColorSpace,
            samples: renderer.samples,
            generateMipmaps: false,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
          }),
        ),
        encoded: false,
      }),
      targets: handed.held,

      draw(scene, camera) {
        renderer.render(scene, camera);
      },

      setLook: () => undefined,
      passes: () => null,

      drawAgain(scene, camera) {
        let lights = shadowLights.get(scene);
        if (!lights) {
          lights = shadowLightsOf(scene);
          shadowLights.set(scene, lights);
        }
        // three.js draws a light's shadows once a frame for each camera: not for this one.
        const were = lights.map(({ shadow }) => shadow.autoUpdate);
        for (const { shadow } of lights) {
          shadow.autoUpdate = false;
        }
        renderer.render(scene, camera);
        lights.forEach(({ shadow }, index) => {
          shadow.autoUpdate = were[index];
        });
      },

      compile: () => false,
      ahead: keeper.ahead,

      counts() {
        const { render, memory } = renderer.info;

        return {
          drawCalls: render.drawCalls,
          // Not counted apart from the frame's by this renderer.
          shadowDraws: 0,
          triangles: render.triangles,
          geometries: memory.geometries,
          textures: memory.textures,
          programs: memory.programs,
        };
      },

      gpuTimer() {
        const { gl } = reached.backend;

        return gl ? createGpuTimer({ getContext: () => gl }) : createPassTimer(renderer);
      },

      dispose() {
        disposed = true;
        wanted = null;
        // Waits for its start if it is still starting, then lets go of everything: its device
        // (WebGPU) or its context (WebGL 2) with it. A start that failed has nothing to let go of.
        renderer.dispose().catch(() => undefined);
      },
    };
  };
}
