import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Drawer,
  FrameLoop,
  GameRenderer,
  MakeDrawer,
  MakeDrawerParams,
} from '@/modules/game/engine/drawer';
import type { CreateProbesParams, Probes } from '@/modules/game/engine/probes';
import { type CreateStageParams, createStage } from '@/modules/game/engine/stage';
import { createAssetStore } from '@/modules/game/infra/assetStore';
import { TEST_LEVEL } from '@/modules/game/lib/fixtures';
import { type Look, LOOK_BEFORE } from '@/modules/game/lib/look';
import { QUALITIES, qualityOf } from '@/modules/game/lib/quality';
import type { DrawnBy } from '@/modules/game/lib/renderer';

/** A renderer and its drawer, standing in (jsdom has no GPU): what the stage did with them. */
interface FakeDrawn {
  /** Which renderer it stands in for. */
  name: string;
  params: MakeDrawerParams;
  drawer: Drawer;
  renderer: GameRenderer & { sizes: [number, number][]; pixelRatio: number };
  loops: (FrameLoop | null)[];
  pictures: THREE.Texture[];
  /** Every look it was told to take, in order (`Drawer.setLook`). */
  looks: Look[];
  disposals: number;
}

/** What makes fake drawers called `name`, and every one it made. */
function fakeDrawers(name: string, drawnBy: DrawnBy | null = null) {
  const made: FakeDrawn[] = [];
  const make: MakeDrawer = (params) => {
    const renderer: FakeDrawn['renderer'] = {
      domElement: document.createElement('canvas'),
      info: { autoReset: true, reset: () => undefined },
      shadowMap: { enabled: false, type: null },
      autoClear: true,
      toneMapping: THREE.NoToneMapping,
      toneMappingExposure: 1,
      sizes: [],
      pixelRatio: 0,
      setPixelRatio(value) {
        renderer.pixelRatio = value;
      },
      getPixelRatio: () => renderer.pixelRatio,
      setSize(width, height) {
        renderer.sizes.push([width, height]);
      },
      getDrawingBufferSize: (target) => target,
      setRenderTarget: () => undefined,
      getRenderTarget: () => null,
      clearDepth: () => undefined,
      render: () => undefined,
    };
    const drawn: FakeDrawn = {
      name,
      params,
      renderer,
      loops: [],
      pictures: [],
      looks: [],
      disposals: 0,
      drawer: {
        renderer,
        nodes: name !== 'classic',
        // As today's does: it glows where it was given passes with a bloom among them.
        glows: params.passes?.bloom ?? false,
        draw: () => undefined,
        targets: () => [],
        setLook: (look) => drawn.looks.push(look),
        passes: () => (params.passes ? ['world', 'output'] : null),
        loop: (frame) => drawn.loops.push(frame),
        drawnBy: () => drawnBy,
        surroundings(picture) {
          drawn.pictures.push(picture);

          return { texture: picture, dispose: () => picture.dispose() };
        },
        lensTarget: () => ({ target: new THREE.RenderTarget(1, 1), encoded: false }),
        drawAgain: () => undefined,
        compile: () => false,
        ahead: () => undefined,
        counts: () => ({
          drawCalls: 0,
          shadowDraws: 0,
          triangles: 0,
          geometries: 0,
          textures: 0,
          programs: 0,
        }),
        gpuTimer: () => null,
        dispose() {
          drawn.disposals += 1;
        },
      },
    };
    made.push(drawn);

    return drawn.drawer;
  };

  return { make, made };
}

/** Today's renderer stands in too: the real one needs WebGL. */
const classic = vi.hoisted(() => ({ make: null as MakeDrawer | null }));
vi.mock('@/modules/game/engine/drawer', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  classicDrawer: (params: MakeDrawerParams) => classic.make!(params),
}));

/** A grid of light probes the stage made: where it stood, and what was done with it. */
interface MadeGrid {
  level: THREE.Object3D;
  /** The shares it was baked at, in order. */
  bakes: number[];
  disposals: number;
}

/** The grids of light probes the stage made, standing in (the real one bakes on a GPU). */
interface Grids {
  made: MadeGrid[];
  /** Whether the device holds one. */
  holds: boolean;
}

const grids = vi.hoisted((): Grids => ({ made: [], holds: true }));
vi.mock('@/modules/game/engine/probes', () => ({
  holdsProbes: () => grids.holds,
  createProbes: ({ level, layout }: CreateProbesParams): Probes => {
    const grid: MadeGrid = { level, bakes: [], disposals: 0 };
    grids.made.push(grid);

    return {
      counts: layout.counts,
      bake: (share) => grid.bakes.push(share),
      baked: () => null,
      targets: () => [],
      dispose: () => {
        grid.disposals += 1;
      },
    };
  },
}));

const LOOK: Look = {
  ...LOOK_BEFORE,
  curve: 'soft',
  exposure: 1.2,
  environment: 0.4,
  sky: 0.5,
  sun: 2.5,
  bloom: 0.5,
};

/** The containers' size, which jsdom never lays out. */
function sized(width: number, height: number): HTMLElement {
  const container = document.createElement('div');
  Object.defineProperty(container, 'clientWidth', { value: width });
  Object.defineProperty(container, 'clientHeight', { value: height });
  document.body.append(container);

  return container;
}

function stageIn(container: HTMLElement, params: Partial<CreateStageParams> = {}) {
  return createStage(container, {
    level: TEST_LEVEL,
    props: [],
    models: {},
    store: createAssetStore(),
    quality: QUALITIES.medium,
    look: LOOK_BEFORE,
    ...params,
  });
}

let todays: ReturnType<typeof fakeDrawers>;

beforeEach(() => {
  grids.made.length = 0;
  grids.holds = true;
  todays = fakeDrawers('classic', { renderer: 'WebGLRenderer', backend: 'WebGL 2' });
  classic.make = todays.make;
  vi.stubGlobal(
    'ResizeObserver',
    vi.fn(function ResizeObserver() {
      return { observe: () => undefined, disconnect: () => undefined };
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('createStage, the renderer it is drawn by', () => {
  it('is today’s unless it is given another', () => {
    const container = sized(800, 600);

    const stage = stageIn(container);

    expect(todays.made).toHaveLength(1);
    expect(stage.drawer).toBe(todays.made[0].drawer);
    expect(stage.renderer).toBe(todays.made[0].renderer);
    expect(container.firstElementChild).toBe(todays.made[0].renderer.domElement);
    expect(stage.drawnBy()).toEqual({ renderer: 'WebGLRenderer', backend: 'WebGL 2' });
    stage.dispose();
  });

  it('is the one it is given: its canvas in the page, today’s never made', () => {
    const others = fakeDrawers('new');
    const container = sized(800, 600);

    const stage = stageIn(container, { drawer: others.make });

    expect(others.made).toHaveLength(1);
    expect(todays.made).toEqual([]);
    expect(stage.drawer).toBe(others.made[0].drawer);
    expect(container.firstElementChild).toBe(others.made[0].renderer.domElement);
    // Still starting: the stage says so as its drawer does.
    expect(stage.drawnBy()).toBeNull();
    stage.dispose();
  });

  it('stays today’s on the low tier (a phone’s), whatever it is given', () => {
    const others = fakeDrawers('new');

    const stage = stageIn(sized(400, 800), { drawer: others.make, quality: QUALITIES.low });

    expect(others.made).toEqual([]);
    expect(todays.made).toHaveLength(1);
    expect(stage.drawer.nodes).toBe(false);
    stage.dispose();
  });

  it('is timed on the GPU only when told', () => {
    const others = fakeDrawers('new');

    stageIn(sized(800, 600), { drawer: others.make }).dispose();
    stageIn(sized(800, 600), { drawer: others.make, timed: true }).dispose();

    expect(others.made.map(({ params }) => params.timed)).toEqual([false, true]);
  });

  it('draws shadows with the same filter on either, and none on the low tier', () => {
    const others = fakeDrawers('new');

    stageIn(sized(800, 600), { drawer: others.make }).dispose();
    stageIn(sized(800, 600)).dispose();
    stageIn(sized(400, 800), { quality: QUALITIES.low }).dispose();

    expect(others.made[0].renderer.shadowMap).toEqual({ enabled: true, type: THREE.PCFShadowMap });
    expect(todays.made[0].renderer.shadowMap).toEqual({ enabled: true, type: THREE.PCFShadowMap });
    expect(todays.made[1].renderer.shadowMap.enabled).toBe(false);
  });

  it('hands the loop to its drawer, which begins it when it can draw', () => {
    const others = fakeDrawers('new');
    const stage = stageIn(sized(800, 600), { drawer: others.make });
    const frame: FrameLoop = () => undefined;

    stage.loop(frame);
    stage.loop(null);

    expect(others.made[0].loops).toEqual([frame, null]);
    stage.dispose();
  });

  it('sizes the renderer it was given to the container, and the camera with it', () => {
    const others = fakeDrawers('new');
    const stage = stageIn(sized(800, 600), { drawer: others.make });
    const camera = new THREE.PerspectiveCamera();

    stage.fit(camera);

    expect(others.made[0].renderer.sizes).toEqual([[800, 600]]);
    expect(camera.aspect).toBeCloseTo(800 / 600);
    expect(stage.width()).toBe(800);
    expect(stage.height()).toBe(600);
    stage.dispose();
  });
});

describe('createStage, the tier it is drawn with', () => {
  it('asks its drawer for no pipeline on the low and the medium tiers', () => {
    stageIn(sized(800, 600), { quality: QUALITIES.low }).dispose();
    stageIn(sized(800, 600), { quality: QUALITIES.medium }).dispose();

    expect(todays.made.map(({ params }) => params.passes)).toEqual([null, null]);
    expect(todays.made.map(({ drawer }) => drawer.passes())).toEqual([null, null]);
  });

  it('asks its drawer for the high tier’s passes, the very ones the tier names', () => {
    const stage = stageIn(sized(800, 600), { quality: QUALITIES.high });

    expect(todays.made[0].params.passes).toBe(QUALITIES.high.passes);
    expect(stage.drawer.passes()).toEqual(['world', 'output']);
    stage.dispose();
  });

  it('asks the renderer it was given for them too: what it does with them is its own', () => {
    const others = fakeDrawers('new');

    stageIn(sized(800, 600), { drawer: others.make, quality: QUALITIES.high }).dispose();

    expect(others.made[0].params.passes).toBe(QUALITIES.high.passes);
  });

  it('draws at the device’s pixel ratio up to 2, times the tier’s render scale', () => {
    vi.stubGlobal('devicePixelRatio', 2);
    stageIn(sized(800, 600)).dispose();
    stageIn(sized(800, 600), { quality: qualityOf('medium', 0.75) }).dispose();
    stageIn(sized(800, 600), { quality: qualityOf('high', 0.5) }).dispose();
    // Never past 2, the scale and the screen together.
    stageIn(sized(800, 600), { quality: qualityOf('high', 1.5) }).dispose();
    vi.stubGlobal('devicePixelRatio', 3);
    stageIn(sized(800, 600)).dispose();
    vi.stubGlobal('devicePixelRatio', 1);
    stageIn(sized(800, 600), { quality: qualityOf('medium', 1.5) }).dispose();

    expect(todays.made.map(({ renderer }) => renderer.pixelRatio)).toEqual([2, 1.5, 1, 2, 2, 1.5]);
  });

  it('gives its drawer the look as it is made, and every look after', () => {
    const stage = stageIn(sized(800, 600), { quality: QUALITIES.high, look: LOOK });

    stage.setLook(LOOK_BEFORE);

    expect(todays.made[0].looks).toEqual([LOOK, LOOK_BEFORE]);
    stage.dispose();
  });
});

describe('createStage, the look on the renderer it is given', () => {
  it('puts the look’s curve and exposure on it, and has it make the surroundings', () => {
    const others = fakeDrawers('new');

    const stage = stageIn(sized(800, 600), { drawer: others.make, look: LOOK });

    const [{ renderer, pictures }] = others.made;
    expect(renderer.toneMapping).toBe(THREE.CustomToneMapping);
    expect(renderer.toneMappingExposure).toBe(1.2);
    expect(pictures).toHaveLength(1);
    expect(stage.scene.environment).toBe(pictures[0]);
    expect(stage.scene.environmentIntensity).toBe(0.4);
    stage.dispose();
  });

  it('follows a look given in the middle of a game: the curve, the exposure, the surroundings', () => {
    const others = fakeDrawers('new');
    const stage = stageIn(sized(800, 600), { drawer: others.make, look: LOOK_BEFORE });
    const [{ renderer, pictures }] = others.made;
    expect(renderer.toneMapping).toBe(THREE.NoToneMapping);
    expect(stage.scene.environment).toBeNull();
    expect(pictures).toEqual([]);

    stage.setLook(LOOK);

    expect(renderer.toneMapping).toBe(THREE.CustomToneMapping);
    expect(renderer.toneMappingExposure).toBe(1.2);
    expect(stage.scene.environment).toBe(pictures[0]);

    // And back, then on again: the surroundings are made once.
    stage.setLook(LOOK_BEFORE);
    expect(renderer.toneMapping).toBe(THREE.NoToneMapping);
    expect(stage.scene.environment).toBeNull();
    stage.setLook({ ...LOOK, environment: 0.8 });
    expect(pictures).toHaveLength(1);
    expect(stage.scene.environmentIntensity).toBe(0.8);
    stage.dispose();
  });
});

describe('createStage, the grid of light probes', () => {
  /** A look that keeps a quarter of the grid's light, as the shipped one does. */
  const BOUNCED: Look = { ...LOOK, bounce: 0.25 };

  it('stands in the level’s group, and is baked once the props are in, at the look’s share', async () => {
    const stage = stageIn(sized(800, 600), {
      quality: QUALITIES.high,
      look: BOUNCED,
      probes: true,
    });

    expect(grids.made).toHaveLength(1);
    expect(stage.scene.children).toContain(grids.made[0].level);
    expect(stage.probes).not.toBeNull();
    expect(stage.lighting.probes).toEqual(QUALITIES.high.probes);
    await vi.waitFor(() => expect(grids.made[0].bakes).toEqual([0.25]));
    stage.dispose();
    expect(grids.made[0].disposals).toBe(1);
  });

  it('is baked again once the editor’s look stops changing the light it was baked from', async () => {
    const stage = stageIn(sized(800, 600), {
      quality: QUALITIES.high,
      look: BOUNCED,
      probes: true,
    });
    const [grid] = grids.made;
    await vi.waitFor(() => expect(grid.bakes).toEqual([0.25]));
    vi.useFakeTimers();
    try {
      // A slider dragged: a look a frame.
      stage.setLook({ ...BOUNCED, bounce: 0.4 });
      vi.advanceTimersByTime(100);
      stage.setLook({ ...BOUNCED, bounce: 0.5 });
      vi.advanceTimersByTime(299);
      expect(grid.bakes).toEqual([0.25]);
      vi.advanceTimersByTime(1);
      expect(grid.bakes).toEqual([0.25, 0.5]);

      // What is laid on the frame after (the curve, the exposure, the passes) bakes nothing.
      stage.setLook({ ...BOUNCED, bounce: 0.5, curve: 'aces', exposure: 2, bloom: 1 });
      vi.advanceTimersByTime(1000);
      expect(grid.bakes).toEqual([0.25, 0.5]);
      // The sun does: the grid sees the level lit by it.
      stage.setLook({ ...BOUNCED, bounce: 0.5, sun: 3 });
      vi.advanceTimersByTime(300);
      expect(grid.bakes).toEqual([0.25, 0.5, 0.5]);

      // And nothing once the stage is let go of.
      stage.setLook({ ...BOUNCED, bounce: 0.75 });
      stage.dispose();
      vi.advanceTimersByTime(1000);
      expect(grid.bakes).toEqual([0.25, 0.5, 0.5]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is never made where it is not asked for, on a tier without one, on three.js’s new renderer, or where the device cannot hold it', () => {
    const asked = [
      { quality: QUALITIES.high },
      { quality: QUALITIES.medium, probes: true },
      { quality: QUALITIES.low, probes: true },
      { quality: QUALITIES.high, probes: true, drawer: fakeDrawers('new').make },
    ];
    for (const params of asked) {
      const stage = stageIn(sized(800, 600), { look: BOUNCED, ...params });

      expect(stage.probes).toBeNull();
      expect(stage.lighting.probes).toBeNull();
      stage.dispose();
    }
    grids.holds = false;
    const stage = stageIn(sized(800, 600), {
      quality: QUALITIES.high,
      look: BOUNCED,
      probes: true,
    });

    expect(stage.probes).toBeNull();
    expect(stage.lighting.probes).toBeNull();
    expect(grids.made).toEqual([]);
    stage.dispose();
  });
});

describe('createStage, a renderer that cannot draw', () => {
  it('tells whoever made the stage, with what the drawer said', () => {
    const others = fakeDrawers('new');
    const onFailure = vi.fn<(error: unknown) => void>();
    const stage = stageIn(sized(800, 600), { drawer: others.make, onFailure });
    const error = new Error('The WebGPU device was lost');

    others.made[0].params.onFailure(error);

    expect(onFailure).toHaveBeenCalledExactlyOnceWith(error);
    stage.dispose();
  });

  it('tells no one once it is disposed of', () => {
    const others = fakeDrawers('new');
    const onFailure = vi.fn<(error: unknown) => void>();
    const stage = stageIn(sized(800, 600), { drawer: others.make, onFailure });

    stage.dispose();
    others.made[0].params.onFailure(new Error('its device went with it'));

    expect(onFailure).not.toHaveBeenCalled();
  });

  it('needs no one to tell: a stage made with nothing to call', () => {
    const others = fakeDrawers('new');
    const stage = stageIn(sized(800, 600), { drawer: others.make });

    expect(() => others.made[0].params.onFailure(new Error('lost'))).not.toThrow();
    stage.dispose();
  });
});

describe('createStage, letting go', () => {
  it('lets go of its drawer, its surroundings and its canvas', () => {
    const others = fakeDrawers('new');
    const container = sized(800, 600);
    const stage = stageIn(container, { drawer: others.make, look: LOOK });
    const [{ pictures }] = others.made;
    const released = vi.fn<() => void>();
    pictures[0].addEventListener('dispose', released);

    stage.dispose();

    expect(others.made[0].disposals).toBe(1);
    expect(released).toHaveBeenCalledOnce();
    expect(stage.scene.environment).toBeNull();
    expect(container.childElementCount).toBe(0);
  });

  it('lets go of every mesh’s geometry and materials still in its scene', () => {
    const others = fakeDrawers('new');
    const stage = stageIn(sized(800, 600), { drawer: others.make });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), [
      new THREE.MeshBasicMaterial(),
      new THREE.MeshBasicMaterial(),
    ]);
    stage.scene.add(mesh);
    const released: string[] = [];
    mesh.geometry.addEventListener('dispose', () => released.push('geometry'));
    for (const material of mesh.material) {
      material.addEventListener('dispose', () => released.push('material'));
    }

    stage.dispose();

    expect(released).toEqual(['geometry', 'material', 'material']);
  });

  it('made twice in a row in the same place, each lets go of its own: a page mounted twice', () => {
    const others = fakeDrawers('new');
    const container = sized(800, 600);

    const first = stageIn(container, { drawer: others.make });
    first.dispose();
    const second = stageIn(container, { drawer: others.make });

    expect(container.childElementCount).toBe(1);
    expect(container.firstElementChild).toBe(others.made[1].renderer.domElement);

    second.dispose();

    expect(others.made.map(({ disposals }) => disposals)).toEqual([1, 1]);
    expect(container.childElementCount).toBe(0);
  });
});
