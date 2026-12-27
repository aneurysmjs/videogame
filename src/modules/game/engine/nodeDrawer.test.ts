import * as THREE from 'three';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import type { Drawer, FrameLoop } from '@/modules/game/engine/drawer';
import { letFade } from '@/modules/game/engine/fade';
import { type NodeBackend, nodeDrawer } from '@/modules/game/engine/nodeDrawer';
import { softToneMapping } from '@/modules/game/engine/nodes';
import { isStandIn } from '@/modules/game/engine/standIn';
import { LOOK_BEFORE } from '@/modules/game/lib/look';
import { QUALITIES, type QualityPasses } from '@/modules/game/lib/quality';

/** What three.js's new renderer was made with. */
interface MadeWith {
  antialias?: boolean;
  forceWebGL?: boolean;
  trackTimestamp?: boolean;
}

/** three.js's new renderer, standing in (there is no GPU here): the test says how it starts. */
interface FakeRenderer {
  madeWith: MadeWith;
  highPrecision: boolean;
  samples: number;
  curves: [unknown, THREE.ToneMapping][];
  /** The loops it was given, in order. */
  loops: (FrameLoop | null)[];
  /** How often each was asked. */
  disposals: number;
  lostTold: unknown[];
  drawn: boolean[][];
  backend: {
    isWebGPUBackend?: boolean;
    gl?: unknown;
    trackTimestamp: boolean;
    timestampQueryPool: { render: { timestamps: Map<string, number> } | null };
  };
  info: {
    frame: number;
    render: { drawCalls: number; triangles: number };
    memory: { geometries: number; textures: number; programs: number };
  };
  library: { addToneMapping(curve: unknown, mapping: THREE.ToneMapping): void };
  onDeviceLost(info: unknown): void;
  init(): Promise<void>;
  setAnimationLoop(loop: FrameLoop | null): Promise<void>;
  resolveTimestampsAsync(type: string): Promise<void>;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  dispose(): Promise<void>;
}

const three = vi.hoisted(() => ({
  /** Every renderer made, in order. */
  made: [] as unknown[],
  /** How the next renderer made starts: the test settles it. */
  start: null as { resolve(): void; reject(error: unknown): void } | null,
  /** What the next renderer made draws through. */
  webgpu: true,
  /** Whether letting go of the next renderer made fails. */
  disposeFails: false,
}));

vi.mock('three/webgpu', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  // Called with `new`, as three.js's is: a function, not an arrow.
  WebGPURenderer: function WebGPURenderer(this: FakeRenderer, madeWith: MadeWith) {
    const started = new Promise<void>((resolve, reject) => {
      three.start = { resolve, reject };
    });
    const { webgpu, disposeFails } = three;
    Object.assign(this, {
      madeWith,
      highPrecision: false,
      samples: 4,
      curves: [],
      loops: [],
      disposals: 0,
      lostTold: [],
      drawn: [],
      backend: {
        isWebGPUBackend: webgpu ? true : undefined,
        gl: webgpu ? undefined : { getExtension: () => null },
        trackTimestamp: madeWith.trackTimestamp === true,
        timestampQueryPool: { render: { timestamps: new Map<string, number>() } },
      },
      info: {
        frame: 0,
        render: { drawCalls: 101, triangles: 250_000 },
        memory: { geometries: 40, textures: 12, programs: 72 },
      },
      library: {
        addToneMapping: (curve: unknown, mapping: THREE.ToneMapping) => {
          this.curves.push([curve, mapping]);
        },
      },
      init: () => started,
      resolveTimestampsAsync: () => Promise.resolve(),
    } satisfies Partial<FakeRenderer>);
    this.onDeviceLost = (info) => {
      this.lostTold.push(info);
    };
    this.setAnimationLoop = (loop) => {
      this.loops.push(loop);

      return Promise.resolve();
    };
    this.render = (scene) => {
      const lights: boolean[] = [];
      scene.traverse((object) => {
        if (object instanceof THREE.DirectionalLight) {
          lights.push(object.shadow.autoUpdate);
        }
      });
      this.drawn.push(lights);
    };
    this.dispose = () => {
      this.disposals += 1;

      return disposeFails ? Promise.reject(new Error('nothing to let go of')) : Promise.resolve();
    };
    three.made.push(this);
  },
}));

interface MadeOptions {
  backend?: NodeBackend;
  timed?: boolean;
  /** Whether the browser has WebGPU: without it three.js draws through its WebGL 2. */
  webgpu?: boolean;
  /** The pipeline's passes its tier asks for (`lib/quality.ts`): none unless given. */
  passes?: QualityPasses | null;
}

interface Made {
  drawer: Drawer;
  renderer: FakeRenderer;
  failures: unknown[];
  /** The renderer starts, or cannot. */
  starts(): Promise<void>;
  cannotStart(error: unknown): Promise<void>;
}

/** A drawer made as the stage makes one, and its renderer. */
function made({
  backend = 'webgpu',
  timed = false,
  webgpu = true,
  passes = null,
}: MadeOptions = {}): Made {
  three.webgpu = webgpu && backend === 'webgpu';
  const failures: unknown[] = [];
  const drawer = nodeDrawer(backend)({
    timed,
    passes,
    onFailure: (error) => failures.push(error),
  });
  const start = three.start!;
  const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  return {
    drawer,
    renderer: three.made.at(-1) as FakeRenderer,
    failures,
    starts() {
      start.resolve();

      return settled();
    },
    cannotStart(error) {
      start.reject(error);

      return settled();
    },
  };
}

const LOST = { api: 'WebGPU', message: 'The GPU process went away', reason: 'unknown' };

/**
 * Whether `loop`, as three.js was given it, is `frame`: a frame comes to three.js wrapped (a
 * throw stops it), so it is known by what calling it calls.
 */
function isLoopOf(loop: FrameLoop | null | undefined, frame: Mock<FrameLoop>): boolean {
  const before = frame.mock.calls.length;
  loop?.(16);

  return frame.mock.calls.length === before + 1;
}

beforeEach(() => {
  three.made = [];
  three.start = null;
  three.webgpu = true;
  three.disposeFails = false;
});

describe('nodeDrawer, the renderer it makes', () => {
  it('asks three.js for WebGPU, or for its WebGL 2 by name, antialiased either way', () => {
    expect(made({ backend: 'webgpu' }).renderer.madeWith).toMatchObject({
      antialias: true,
      forceWebGL: false,
    });
    expect(made({ backend: 'webgl2' }).renderer.madeWith).toMatchObject({
      antialias: true,
      forceWebGL: true,
    });
  });

  it('has each pass timed on the GPU only when timed, and only on WebGPU', () => {
    expect(made({ backend: 'webgpu', timed: true }).renderer.madeWith.trackTimestamp).toBe(true);
    expect(made({ backend: 'webgpu', timed: false }).renderer.madeWith.trackTimestamp).toBe(false);
    expect(made({ backend: 'webgl2', timed: true }).renderer.madeWith.trackTimestamp).toBe(false);
  });

  it('gives it the look’s own curve, and has it place meshes as today’s renderer does', () => {
    const { renderer, drawer } = made();

    expect(renderer.curves).toEqual([[softToneMapping, THREE.CustomToneMapping]]);
    expect(renderer.highPrecision).toBe(true);
    expect(drawer.nodes).toBe(true);
    expect(drawer.renderer).toBe(renderer);
  });
});

describe('nodeDrawer, its start', () => {
  it('says nothing of what draws until it has started, then names the backend', async () => {
    const { drawer, starts } = made({ backend: 'webgpu' });

    expect(drawer.drawnBy()).toBeNull();
    await starts();

    expect(drawer.drawnBy()).toEqual({ renderer: 'WebGPURenderer', backend: 'WebGPU' });
  });

  it('names WebGL 2 when that was asked for', async () => {
    const { drawer, starts } = made({ backend: 'webgl2' });
    await starts();

    expect(drawer.drawnBy()).toEqual({ renderer: 'WebGPURenderer', backend: 'WebGL 2' });
  });

  it('names WebGL 2 where WebGPU was asked for and the browser has none', async () => {
    const { drawer, renderer, starts } = made({ backend: 'webgpu', webgpu: false, timed: true });
    await starts();

    expect(drawer.drawnBy()).toEqual({ renderer: 'WebGPURenderer', backend: 'WebGL 2' });
    // Nothing times each pass there.
    expect(renderer.backend.trackTimestamp).toBe(false);
  });

  it('draws no frame before it has started: the loop asked for begins then', async () => {
    const { drawer, renderer, starts } = made();
    const frame = vi.fn<FrameLoop>();

    drawer.loop(frame);
    expect(renderer.loops).toEqual([]);

    await starts();
    expect(renderer.loops).toHaveLength(1);
    expect(isLoopOf(renderer.loops[0], frame)).toBe(true);
  });

  it('begins the last loop asked for, and none if the last word was to stop', async () => {
    const first = made();
    const frame = vi.fn<FrameLoop>();
    first.drawer.loop(() => undefined);
    first.drawer.loop(frame);
    await first.starts();
    expect(first.renderer.loops).toHaveLength(1);
    expect(isLoopOf(first.renderer.loops[0], frame)).toBe(true);

    const second = made();
    second.drawer.loop(frame);
    second.drawer.loop(null);
    await second.starts();
    expect(second.renderer.loops).toEqual([]);
  });

  it('once started, gives three.js each loop as it is asked', async () => {
    const { drawer, renderer, starts } = made();
    await starts();
    const frame = vi.fn<FrameLoop>();

    drawer.loop(frame);
    drawer.loop(null);

    expect(renderer.loops).toHaveLength(2);
    expect(isLoopOf(renderer.loops[0], frame)).toBe(true);
    expect(renderer.loops[1]).toBeNull();
  });
});

describe('nodeDrawer, a failure', () => {
  it('tells of a start that failed, once, and never draws', async () => {
    const { drawer, renderer, failures, cannotStart } = made();
    const error = new Error('No adapter, and no WebGL 2 either');
    drawer.loop(() => undefined);

    await cannotStart(error);

    expect(failures).toEqual([error]);
    expect(renderer.loops).toEqual([]);
    expect(drawer.drawnBy()).toBeNull();

    // A loop asked for after is not begun either.
    drawer.loop(() => undefined);
    expect(renderer.loops).toEqual([]);
  });

  it('tells of a device lost after it started, stops its loop, and lets three.js answer first', async () => {
    const { drawer, renderer, failures, starts } = made();
    const frame = vi.fn<FrameLoop>();
    drawer.loop(frame);
    await starts();

    renderer.onDeviceLost(LOST);

    expect(renderer.lostTold).toEqual([LOST]);
    expect(failures).toHaveLength(1);
    expect(String(failures[0])).toContain('The WebGPU device was lost');
    expect(String(failures[0])).toContain('The GPU process went away');
    expect(renderer.loops).toHaveLength(2);
    expect(isLoopOf(renderer.loops[0], frame)).toBe(true);
    expect(renderer.loops[1]).toBeNull();
  });

  it('tells of a frame that throws, once, stops its loop and lets the error through', async () => {
    const { drawer, renderer, failures, starts } = made();
    const error = new Error('The canvas gave no context');
    drawer.loop(() => {
      throw error;
    });
    await starts();
    const [given] = renderer.loops;

    expect(() => given?.(16)).toThrow(error);
    expect(failures).toEqual([error]);
    expect(renderer.loops.at(-1)).toBeNull();

    // three.js had asked for the next frame before this one: called again, it is told no more.
    expect(() => given?.(32)).toThrow(error);
    expect(failures).toHaveLength(1);
  });

  it('tells of a failure once: a device lost twice, or lost after a failed start', async () => {
    const lostTwice = made();
    await lostTwice.starts();
    lostTwice.renderer.onDeviceLost(LOST);
    lostTwice.renderer.onDeviceLost(LOST);
    expect(lostTwice.failures).toHaveLength(1);

    const neverStarted = made();
    await neverStarted.cannotStart(new Error('no'));
    neverStarted.renderer.onDeviceLost(LOST);
    expect(neverStarted.failures).toHaveLength(1);
  });

  it('tells of a loop three.js could not begin', async () => {
    const { drawer, renderer, failures, starts } = made();
    await starts();
    const error = new Error('no loop');
    renderer.setAnimationLoop = () => Promise.reject(error);

    drawer.loop(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(failures).toEqual([error]);
  });

  it('tells nothing once it is disposed of: a start that fails after, a device lost by letting go', async () => {
    const failedLate = made();
    failedLate.drawer.dispose();
    await failedLate.cannotStart(new Error('too late to matter'));
    expect(failedLate.failures).toEqual([]);

    const lostLate = made();
    await lostLate.starts();
    lostLate.drawer.dispose();
    lostLate.renderer.onDeviceLost(LOST);
    expect(lostLate.failures).toEqual([]);
  });
});

describe('nodeDrawer, letting go', () => {
  it('disposes of the renderer, its device or context with it, and begins no loop after', async () => {
    const { drawer, renderer, starts } = made();
    drawer.loop(() => undefined);

    drawer.dispose();
    await starts();

    expect(renderer.disposals).toBe(1);
    expect(renderer.loops).toEqual([]);
    drawer.loop(() => undefined);
    expect(renderer.loops).toEqual([]);
  });

  it('is let go of while still starting without a word, even if three.js cannot let go', async () => {
    three.disposeFails = true;
    const { drawer, renderer, failures, cannotStart } = made();
    const unhandled = vi.fn<(reason: unknown) => void>();
    process.on('unhandledRejection', unhandled);

    drawer.dispose();
    await cannotStart(new Error('never started'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off('unhandledRejection', unhandled);

    expect(renderer.disposals).toBe(1);
    expect(failures).toEqual([]);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('lets two in a row go, each its own: a page mounted twice', async () => {
    const first = made();
    first.drawer.dispose();
    const second = made();
    await first.starts();
    await second.starts();
    second.drawer.dispose();

    expect(first.renderer.disposals).toBe(1);
    expect(second.renderer.disposals).toBe(1);
    expect(first.renderer).not.toBe(second.renderer);
  });
});

describe('nodeDrawer, what it counts and times', () => {
  it('reads a frame’s counts from the new renderer’s own, the shadow maps’ draws not apart', () => {
    expect(made().drawer.counts()).toEqual({
      drawCalls: 101,
      shadowDraws: 0,
      triangles: 250_000,
      geometries: 40,
      textures: 12,
      programs: 72,
    });
  });

  it('has no GPU timer on WebGPU unless timed', async () => {
    const { drawer, starts } = made({ timed: false });
    await starts();

    expect(drawer.gpuTimer()).toBeNull();
  });

  it('times a frame on WebGPU as its passes added up, by three.js’s own number for the frame', async () => {
    const { drawer, renderer, starts } = made({ timed: true });
    await starts();
    const timer = drawer.gpuTimer()!;
    const times = renderer.backend.timestampQueryPool.render!.timestamps;

    // The loop's frame 7 is three.js's frame 3, and its frame 8 three.js's 4.
    renderer.info.frame = 3;
    timer.begin(7);
    timer.end();
    renderer.info.frame = 4;
    timer.begin(8);
    // The shadows, the frame, and the frame onto the canvas: read back a frame late.
    times.set('r:0:1:f3', 0.5);
    times.set('r:1:2:f3', 1.25);
    times.set('r:2:3:f3', 0.25);
    timer.end();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(timer.take()).toEqual([{ frame: 7, seconds: 0.002 }]);
    // Taken once.
    expect(timer.take()).toEqual([]);

    times.set('r:3:1:f4', 3);
    timer.end();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(timer.take()).toEqual([{ frame: 8, seconds: 0.003 }]);

    timer.dispose();
  });

  it('asks its WebGL 2 backend’s context for a timer round the whole frame, as today’s renderer', async () => {
    const { drawer, renderer, starts } = made({ backend: 'webgl2', timed: true });
    const asked: string[] = [];
    renderer.backend.gl = {
      getExtension: (name: string) => {
        asked.push(name);

        return null;
      },
    };
    await starts();

    // This context has no timer: none, and never three.js's pass times.
    expect(drawer.gpuTimer()).toBeNull();
    expect(asked).toEqual(['EXT_disjoint_timer_query_webgl2']);
  });
});

describe('nodeDrawer, a tier with a pipeline', () => {
  it('has no pipeline, whatever passes its tier asks for: a frame is one draw, and nothing glows', () => {
    const { drawer, renderer } = made({ passes: QUALITIES.high.passes });

    drawer.draw(new THREE.Scene(), new THREE.PerspectiveCamera());

    expect(drawer.passes()).toBeNull();
    expect(drawer.glows).toBe(false);
    expect(renderer.drawn).toHaveLength(1);
  });

  it('takes a look’s passes’ numbers without a word: it has nothing to set them on', () => {
    const { drawer } = made({ passes: QUALITIES.high.passes });

    expect(() => drawer.setLook({ ...LOOK_BEFORE, bloom: 1, occlusion: 1 })).not.toThrow();
    expect(drawer.passes()).toBeNull();
  });
});

describe('nodeDrawer, what it does another way', () => {
  it('keeps the surroundings’ picture as it is: three.js blurs it itself', () => {
    const picture = new THREE.DataTexture(new Uint16Array(4), 1, 1);
    const released = vi.fn<() => void>();
    picture.addEventListener('dispose', released);

    const surroundings = made().drawer.surroundings(picture);

    expect(surroundings.texture).toBe(picture);
    expect(released).not.toHaveBeenCalled();
    surroundings.dispose();
    expect(released).toHaveBeenCalledOnce();
  });

  it('gives the scope a square of light as the frame’s own target: half floats, as many samples', () => {
    const { drawer, renderer } = made();
    renderer.samples = 4;

    for (const curved of [true, false]) {
      const { target, encoded } = drawer.lensTarget(curved);

      expect(encoded).toBe(false);
      expect(target.texture.type).toBe(THREE.HalfFloatType);
      expect(target.texture.colorSpace).toBe(THREE.LinearSRGBColorSpace);
      expect(target.samples).toBe(4);
      target.dispose();
    }
  });

  it('cannot have a scene made ready without drawing it: whoever asks draws it once', () => {
    expect(made().drawer.compile(new THREE.Scene(), new THREE.PerspectiveCamera())).toBe(false);
  });

  it('draws a scene again without drawing its shadows again, and leaves the lights as they were', () => {
    const { drawer, renderer } = made();
    const scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    const fill = new THREE.DirectionalLight();
    scene.add(sun, fill);

    drawer.drawAgain(scene, new THREE.PerspectiveCamera());

    // The sun's shadows were not to be drawn; the light that casts none was left alone.
    expect(renderer.drawn).toEqual([[false, true]]);
    expect(sun.shadow.autoUpdate).toBe(true);
  });
});

describe('nodeDrawer, what comes into a scene hidden', () => {
  /** The stand-ins at a scene's root. */
  function standInsOf(scene: THREE.Scene): THREE.Mesh[] {
    return scene.children.filter((child): child is THREE.Mesh => isStandIn(child));
  }

  function mesh(material: THREE.Material = new THREE.MeshBasicMaterial()): THREE.Mesh {
    return new THREE.Mesh(new THREE.BoxGeometry(), material);
  }

  it('gives a hidden mesh a stand-in, with a copy of its material, before the frame is drawn', () => {
    const { drawer } = made();
    const scene = new THREE.Scene();
    const flash = mesh(new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    flash.visible = false;
    flash.castShadow = false;
    scene.add(flash);

    drawer.ahead(scene);

    const [standIn] = standInsOf(scene);
    const copy = standIn.material as THREE.MeshBasicMaterial;
    expect(standIn.geometry).toBe(flash.geometry);
    expect(copy).not.toBe(flash.material);
    expect(copy.transparent).toBe(true);
    expect(copy.depthWrite).toBe(false);
    expect(standIn.visible).toBe(true);
    expect(standIn.castShadow).toBe(false);
    // The mesh itself stays as it came.
    expect(flash.visible).toBe(false);
  });

  it('gives what shows none: it is drawn by itself', () => {
    const { drawer } = made();
    const scene = new THREE.Scene();
    scene.add(mesh(), new THREE.Group().add(mesh()));

    drawer.ahead(scene);

    expect(standInsOf(scene)).toEqual([]);
  });

  it('counts what is under something hidden as hidden, lines and points too', () => {
    const { drawer } = made();
    const scene = new THREE.Scene();
    const bar = new THREE.Group();
    bar.visible = false;
    const inner = new THREE.Group();
    inner.add(
      mesh(),
      new THREE.Line(new THREE.BoxGeometry(), new THREE.LineBasicMaterial()),
      new THREE.Points(new THREE.BoxGeometry(), new THREE.PointsMaterial()),
    );
    bar.add(inner);
    scene.add(bar);

    drawer.ahead(scene);

    expect(standInsOf(scene).map(({ type }) => type)).toEqual(['Mesh', 'Line', 'Points']);
  });

  it('looks at each thing once: nothing more for what it has seen, hidden since or not', () => {
    const { drawer } = made();
    const scene = new THREE.Scene();
    const hidden = mesh();
    hidden.visible = false;
    const shown = mesh();
    scene.add(hidden, shown);
    drawer.ahead(scene);
    expect(standInsOf(scene)).toHaveLength(1);

    shown.visible = false;
    drawer.ahead(scene);
    drawer.ahead(scene);

    expect(standInsOf(scene)).toHaveLength(1);
  });

  it('finds what a scene gains later', () => {
    const { drawer } = made();
    const scene = new THREE.Scene();
    drawer.ahead(scene);
    const later = mesh();
    later.visible = false;
    later.castShadow = true;
    scene.add(new THREE.Group().add(later));

    drawer.ahead(scene);

    expect(standInsOf(scene)).toHaveLength(1);
    expect(standInsOf(scene)[0].castShadow).toBe(true);
  });

  it('leaves what has no points yet, and gives it a stand-in once it has some', () => {
    const { drawer } = made();
    const scene = new THREE.Scene();
    const lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial());
    lines.visible = false;
    scene.add(lines);

    drawer.ahead(scene);
    expect(standInsOf(scene)).toEqual([]);

    lines.geometry = new THREE.BufferGeometry().setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(6), 3),
    );
    drawer.ahead(scene);

    expect(standInsOf(scene)).toHaveLength(1);
    expect(standInsOf(scene)[0].geometry).toBe(lines.geometry);
  });

  it('gives a hidden body that fades its two, solid and see-through, and it is solid at once', () => {
    const { drawer } = made();
    const scene = new THREE.Scene();
    const body = mesh(new THREE.MeshStandardMaterial());
    letFade(body);
    body.visible = false;
    scene.add(body);

    drawer.ahead(scene);

    expect(
      standInsOf(scene).map((standIn) => (standIn.material as THREE.Material).transparent),
    ).toEqual([false, true]);
    expect((body.material as THREE.Material).transparent).toBe(false);
  });

  it('keeps what each drawer has seen to itself: a new game’s scene is looked through afresh', () => {
    const scene = new THREE.Scene();
    const hidden = mesh();
    hidden.visible = false;
    scene.add(hidden);

    made().drawer.ahead(scene);
    made().drawer.ahead(scene);

    expect(standInsOf(scene)).toHaveLength(2);
  });
});
