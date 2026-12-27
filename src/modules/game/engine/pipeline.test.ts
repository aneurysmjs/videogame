import * as THREE from 'three';
import { NodeMaterial } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { asInterface, INTERFACE_LAYER, seesInterface } from '@/modules/game/engine/layers';
import { createPipeline, holdsLight } from '@/modules/game/engine/pipeline';
import { type Look, LOOK_BEFORE } from '@/modules/game/lib/look';
import { QUALITIES, type QualityPasses } from '@/modules/game/lib/quality';

/** A look whose every pass does something, where its tier runs it. */
const LOOK: Look = {
  ...LOOK_BEFORE,
  curve: 'soft',
  bloom: 0.5,
  bloomRadius: 0.4,
  bloomThreshold: 1,
  occlusion: 0.8,
  contrast: 1.1,
  saturation: 1.1,
};

/** The high tier's passes as it ships, and with the ambient occlusion it leaves out. */
const SHIPPED = QUALITIES.high.passes as QualityPasses;
const WITH_OCCLUSION: QualityPasses = { ...SHIPPED, occlusion: true };

/** One draw the renderer was asked for: what of, into what, and how it was set as it was asked. */
interface Draw {
  scene: THREE.Object3D;
  /** The target drawn into: `null` is the canvas. */
  target: THREE.WebGLRenderTarget | null;
  /** What a pass's own quad was drawn with: `null` for a scene. */
  material: THREE.Material | null;
  /** That target's size, samples and kind of number as it was drawn into. */
  size: [number, number] | null;
  samples: number | null;
  type: THREE.TextureDataType | null;
  /** The layers the camera saw. */
  layers: number;
  autoClear: boolean;
  background: unknown;
  shadows: boolean;
  /** Whether the scene worked out where everything is again for this draw. */
  placed: boolean | null;
  /** The part of the canvas the draw could land on, where it was held to one: x, y, width, height. */
  scissor: number[] | null;
  /** The interface meshes that were hidden as it was drawn. */
  hidden: THREE.Object3D[];
}

/** Something whose programs were asked for (`renderer.compile`), and how. */
interface Compiled {
  object: THREE.Object3D;
  target: THREE.WebGLRenderTarget | null;
  layers: number;
  shadows: boolean;
}

interface FakeRendererParams {
  /** The canvas's size, in the pixels it draws. */
  size?: [number, number];
  /** The WebGL extensions the GPU has. */
  extensions?: readonly string[];
}

/** today's renderer standing in (jsdom has no GPU): it draws nothing, and says what it was asked. */
function fakeRenderer({
  size = [1920, 1080],
  extensions = ['EXT_color_buffer_float'],
}: FakeRendererParams = {}) {
  const draws: Draw[] = [];
  const compiled: Compiled[] = [];
  const buffer = new THREE.Vector2(...size);
  let target: THREE.WebGLRenderTarget | null = null;
  const scissor = new THREE.Vector4(0, 0, size[0], size[1]);
  let scissored = false;
  const fake = {
    getContextAttributes: () => ({ depth: true }),
    getScissorTest: () => scissored,
    setScissorTest(on: boolean) {
      scissored = on;
    },
    getScissor: (into: THREE.Vector4) => into.copy(scissor),
    setScissor(x: number | THREE.Vector4, ...rest: number[]) {
      if (typeof x === 'number') {
        scissor.set(x, rest[0], rest[1], rest[2]);
      } else {
        scissor.copy(x);
      }
    },
    autoClear: true,
    shadowMap: { autoUpdate: true },
    extensions: { has: (name: string) => extensions.includes(name) },
    state: { buffers: { stencil: { setTest: () => undefined } } },
    getPixelRatio: () => 1,
    getSize: (into: THREE.Vector2) => into.copy(buffer),
    getDrawingBufferSize: (into: THREE.Vector2) => into.copy(buffer),
    getRenderTarget: () => target,
    setRenderTarget(next: THREE.WebGLRenderTarget | null) {
      target = next;
    },
    getClearColor: (into: THREE.Color) => into,
    getClearAlpha: () => 1,
    setClearColor: () => undefined,
    setClearAlpha: () => undefined,
    clear: () => undefined,
    compile(object: THREE.Object3D, camera: THREE.Camera) {
      compiled.push({
        object,
        target,
        layers: camera.layers.mask,
        shadows: fake.shadowMap.autoUpdate,
      });
    },
    render(scene: THREE.Object3D, camera: THREE.Camera) {
      draws.push({
        scene,
        target,
        material: scene instanceof THREE.Mesh ? (scene.material as THREE.Material) : null,
        size: target ? [target.width, target.height] : null,
        samples: target ? target.samples : null,
        type: target ? target.texture.type : null,
        layers: camera.layers.mask,
        autoClear: fake.autoClear,
        background: scene instanceof THREE.Scene ? scene.background : undefined,
        shadows: fake.shadowMap.autoUpdate,
        placed: scene instanceof THREE.Scene ? scene.matrixWorldAutoUpdate : null,
        scissor: scissored ? scissor.toArray() : null,
        hidden: scene.children.filter(
          (child) => child.layers.mask === 1 << INTERFACE_LAYER && !child.visible,
        ),
      });
    },
  };

  return {
    renderer: fake as unknown as THREE.WebGLRenderer,
    draws,
    compiled,
    /** The canvas is drawn another size from now on. */
    resize(width: number, height: number) {
      buffer.set(width, height);
    },
  };
}

/** A game's scene: a wall of the world, and a health bar of the interface, with its camera. */
function world() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#9ccbea');
  const wall = new THREE.Mesh();
  const bar = new THREE.Mesh();
  scene.add(wall, bar);
  asInterface(scene, bar);
  const camera = new THREE.PerspectiveCamera();
  seesInterface(camera);

  return { scene, camera, wall, bar };
}

const WORLD = 1;
const INTERFACE = 1 << INTERFACE_LAYER;

/** The draws of `scene` itself among `draws`: the passes' own full-screen draws left out. */
function ofScene(draws: readonly Draw[], scene: THREE.Scene): Draw[] {
  return draws.filter((draw) => draw.scene === scene);
}

describe('holdsLight', () => {
  it('holds where the GPU draws into floats, or into half floats', () => {
    expect(holdsLight(fakeRenderer({ extensions: ['EXT_color_buffer_float'] }).renderer)).toBe(
      true,
    );
    expect(holdsLight(fakeRenderer({ extensions: ['EXT_color_buffer_half_float'] }).renderer)).toBe(
      true,
    );
  });

  it('fails where it draws into neither: a game is then drawn with no pipeline', () => {
    expect(holdsLight(fakeRenderer({ extensions: [] }).renderer)).toBe(false);
    expect(holdsLight(fakeRenderer({ extensions: ['OES_texture_float_linear'] }).renderer)).toBe(
      false,
    );
  });
});

describe('createPipeline, the passes a frame goes through', () => {
  it('runs the world, the bloom and the output on the high tier as it ships', () => {
    const pipeline = createPipeline({ renderer: fakeRenderer().renderer, passes: SHIPPED });

    pipeline.setLook(LOOK);

    // The world is copied into the composer's buffer for the bloom to be added to.
    expect(pipeline.running()).toEqual(['world', 'copy', 'bloom', 'output']);
    pipeline.dispose();
  });

  it('runs no ambient occlusion on the high tier as it ships, whatever the look asks', () => {
    const pipeline = createPipeline({ renderer: fakeRenderer().renderer, passes: SHIPPED });

    pipeline.setLook({ ...LOOK, occlusion: 1 });

    expect(pipeline.running()).not.toContain('occlusion');
    pipeline.dispose();
  });

  it('runs the ambient occlusion where a tier asks for it, before the bloom', () => {
    const pipeline = createPipeline({ renderer: fakeRenderer().renderer, passes: WITH_OCCLUSION });

    pipeline.setLook(LOOK);

    // The occlusion leaves the world in the composer's buffer itself: nothing to copy.
    expect(pipeline.running()).toEqual(['world', 'occlusion', 'bloom', 'output']);
    pipeline.dispose();
  });

  it('does not run a pass the look turns down to nothing', () => {
    const pipeline = createPipeline({ renderer: fakeRenderer().renderer, passes: WITH_OCCLUSION });

    pipeline.setLook({ ...LOOK, bloom: 0 });
    expect(pipeline.running()).toEqual(['world', 'occlusion', 'output']);

    pipeline.setLook({ ...LOOK, occlusion: 0 });
    expect(pipeline.running()).toEqual(['world', 'copy', 'bloom', 'output']);

    // The picture as it was: the world as light, then the curve, and nothing between.
    pipeline.setLook(LOOK_BEFORE);
    expect(pipeline.running()).toEqual(['world', 'output']);

    pipeline.setLook(LOOK);
    expect(pipeline.running()).toEqual(['world', 'occlusion', 'bloom', 'output']);
    pipeline.dispose();
  });

  it('does not run a pass its tier leaves out, whatever the look asks', () => {
    const passes: QualityPasses = {
      bloom: false,
      occlusion: false,
      antialiasing: false,
      grading: false,
    };
    const pipeline = createPipeline({ renderer: fakeRenderer().renderer, passes });

    pipeline.setLook({ ...LOOK, bloom: 2, occlusion: 1 });

    expect(pipeline.running()).toEqual(['world', 'output']);
    pipeline.dispose();
  });

  it('says whether its tier spreads light: what glows is drawn brighter only then', () => {
    const { renderer } = fakeRenderer();
    const blooming = createPipeline({ renderer, passes: SHIPPED });
    const plain = createPipeline({ renderer, passes: { ...SHIPPED, bloom: false } });

    expect(blooming.blooms).toBe(true);
    expect(plain.blooms).toBe(false);
    blooming.dispose();
    plain.dispose();
  });
});

describe('createPipeline, a frame', () => {
  it('draws the world as light, four samples a pixel, at the canvas’s size', () => {
    const { renderer, draws } = fakeRenderer({ size: [1280, 720] });
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: SHIPPED });
    pipeline.setLook(LOOK);

    pipeline.draw(scene, camera);

    const [first] = ofScene(draws, scene);
    expect(first.target).not.toBeNull();
    expect(first.size).toEqual([1280, 720]);
    expect(first.samples).toBe(4);
    expect(first.type).toBe(THREE.HalfFloatType);
    // How far each pixel is is kept, for the passes and for what is drawn after.
    expect(first.target?.depthTexture).toBeInstanceOf(THREE.DepthTexture);
    pipeline.dispose();
  });

  it('draws the world with one sample a pixel on a tier without the anti-aliasing', () => {
    const { renderer, draws } = fakeRenderer();
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: { ...SHIPPED, antialiasing: false } });
    pipeline.setLook(LOOK);

    pipeline.draw(scene, camera);

    expect(ofScene(draws, scene)[0].samples).toBe(0);
    pipeline.dispose();
  });

  it('draws the scene twice: the world into its target, then the interface onto the canvas', () => {
    const { renderer, draws } = fakeRenderer();
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: SHIPPED });
    pipeline.setLook(LOOK);

    pipeline.draw(scene, camera);

    const [first, second, ...more] = ofScene(draws, scene);
    expect(more).toEqual([]);
    expect(first.layers).toBe(WORLD);
    expect(second.target).toBeNull();
    expect(second.layers).toBe(INTERFACE);
    // The last thing drawn: over everything the passes did.
    expect(draws.at(-1)).toBe(second);
  });

  it('keeps the interface out of the world: no pass sees a health bar', () => {
    const { renderer, draws } = fakeRenderer();
    const { scene, camera, wall, bar } = world();
    const pipeline = createPipeline({ renderer, passes: WITH_OCCLUSION });
    pipeline.setLook(LOOK);

    pipeline.draw(scene, camera);

    const [first, second] = ofScene(draws, scene);
    const seen = (object: THREE.Object3D, { layers }: Draw) => (object.layers.mask & layers) !== 0;
    expect(seen(wall, first)).toBe(true);
    expect(seen(bar, first)).toBe(false);
    expect(seen(bar, second)).toBe(true);
    expect(seen(wall, second)).toBe(false);
  });

  it('lays the interface over the frame: nothing cleared, no background, nothing placed again', () => {
    const { renderer, draws } = fakeRenderer();
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: SHIPPED });
    pipeline.setLook(LOOK);

    pipeline.draw(scene, camera);

    const [first, second] = ofScene(draws, scene);
    // three.js clears for a scene whose background is a colour, whatever `autoClear` says.
    expect(first.background).toBe(scene.background);
    expect(second.background).toBeNull();
    expect(second.autoClear).toBe(false);
    expect(first.placed).toBe(true);
    expect(second.placed).toBe(false);
  });

  it('leaves the scene, the camera and the renderer as it found them', () => {
    const { renderer } = fakeRenderer();
    const { scene, camera } = world();
    const background = scene.background;
    const pipeline = createPipeline({ renderer, passes: SHIPPED });
    pipeline.setLook(LOOK);

    pipeline.draw(scene, camera);

    expect(camera.layers.mask).toBe(WORLD | INTERFACE);
    expect(scene.background).toBe(background);
    expect(scene.matrixWorldAutoUpdate).toBe(true);
    expect(renderer.autoClear).toBe(true);
    expect(renderer.getRenderTarget()).toBeNull();
    expect(renderer.shadowMap.autoUpdate).toBe(true);
  });

  it('puts the frame on the canvas in its output pass, before the interface', () => {
    const { renderer, draws } = fakeRenderer();
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: SHIPPED });
    pipeline.setLook(LOOK_BEFORE);

    pipeline.draw(scene, camera);

    // With nothing between: the world, the output's one triangle, the interface.
    expect(draws.map(({ target }) => target === null)).toEqual([false, true, true]);
    expect(draws[1].scene).not.toBe(scene);
    expect(draws[2].scene).toBe(scene);
  });

  it('draws more between the world and the output with a bloom, and still ends on the canvas', () => {
    const { renderer, draws } = fakeRenderer();
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: SHIPPED });
    pipeline.setLook(LOOK_BEFORE);
    pipeline.draw(scene, camera);
    const plain = draws.length;
    draws.length = 0;

    pipeline.setLook(LOOK);
    pipeline.draw(scene, camera);

    expect(draws.length).toBeGreaterThan(plain);
    expect(draws.filter(({ target }) => target === null)).toHaveLength(2);
    expect(draws.at(-1)?.scene).toBe(scene);
  });
});

describe('createPipeline, the canvas’s size', () => {
  it('follows the canvas when it is resized, from the next frame', () => {
    const { renderer, draws, resize } = fakeRenderer({ size: [1920, 1080] });
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: SHIPPED });
    pipeline.setLook(LOOK);

    pipeline.draw(scene, camera);
    resize(3840, 2160);
    pipeline.draw(scene, camera);
    pipeline.draw(scene, camera);
    resize(800, 600);
    pipeline.draw(scene, camera);

    const sizes = ofScene(draws, scene)
      .filter(({ target }) => target !== null)
      .map(({ size }) => size);
    expect(sizes).toEqual([
      [1920, 1080],
      [3840, 2160],
      [3840, 2160],
      [800, 600],
    ]);
  });

  it('keeps its size while the canvas has none: a page not laid out yet', () => {
    const { renderer, draws, resize } = fakeRenderer({ size: [640, 360] });
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: SHIPPED });
    pipeline.setLook(LOOK);
    pipeline.draw(scene, camera);

    resize(0, 0);
    pipeline.draw(scene, camera);

    expect(ofScene(draws, scene).at(-2)?.size).toEqual([640, 360]);
  });

  it('sizes every pass’s target with it: none is left at the size it was made', () => {
    const { renderer, draws } = fakeRenderer({ size: [1024, 512] });
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: WITH_OCCLUSION });
    pipeline.setLook(LOOK);

    pipeline.draw(scene, camera);

    const targets = draws.flatMap(({ size }) => (size ? [size] : []));
    // The world's, the occlusion's at half the size a side, the bloom's halved again and again.
    expect(targets).toContainEqual([1024, 512]);
    expect(targets).toContainEqual([512, 256]);
    for (const [width, height] of targets) {
      expect(width / height).toBeCloseTo(2, 1);
      expect(width).toBeGreaterThan(1);
    }
  });
});

describe('createPipeline, what the interface is drawn with', () => {
  it('has it made before the first frame, as each of its two draws needs it', () => {
    const { renderer, compiled } = fakeRenderer();
    const { scene, camera, bar } = world();
    const pipeline = createPipeline({ renderer, passes: SHIPPED });
    pipeline.setLook(LOOK);

    pipeline.draw(scene, camera);

    expect(compiled.map(({ object }) => object)).toEqual([bar, bar]);
    // Onto the canvas among no lights, and as light among the world's (the scope's square).
    expect(compiled[0]).toMatchObject({ target: null, layers: INTERFACE });
    expect(compiled[1].target).not.toBeNull();
    expect(compiled[1].layers).toBe(WORLD | INTERFACE);
    // The shadows are not drawn again for it.
    expect(compiled.map(({ shadows }) => shadows)).toEqual([false, false]);
  });

  it('has made what a scene gains later, once, the frame it comes in', () => {
    const { renderer, compiled } = fakeRenderer();
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: SHIPPED });
    pipeline.setLook(LOOK);
    pipeline.draw(scene, camera);
    pipeline.draw(scene, camera);
    compiled.length = 0;

    const marker = new THREE.Mesh();
    scene.add(marker);
    asInterface(scene, marker);
    pipeline.draw(scene, camera);
    pipeline.draw(scene, camera);

    expect(compiled.map(({ object }) => object)).toEqual([marker, marker]);
  });

  it('asks for nothing on a frame the scene gained nothing', () => {
    const { renderer, compiled } = fakeRenderer();
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: SHIPPED });
    pipeline.setLook(LOOK);
    pipeline.draw(scene, camera);
    compiled.length = 0;

    pipeline.draw(scene, camera);
    pipeline.draw(scene, camera);

    expect(compiled).toEqual([]);
  });

  it('draws a node material’s once where nothing lands, rather than ask for its programs', () => {
    const { renderer, compiled, draws } = fakeRenderer();
    const { scene, camera, bar } = world();
    // The salvo's arc: a layer of particles, hidden until it has any.
    const arc = new THREE.Mesh(new THREE.BufferGeometry(), new NodeMaterial());
    arc.visible = false;
    scene.add(arc);
    asInterface(scene, arc);
    const pipeline = createPipeline({ renderer, passes: SHIPPED });
    pipeline.setLook(LOOK);

    pipeline.draw(scene, camera);

    // three.js's handler gives a program made ahead another's uniforms: see `prime`.
    expect(compiled.map(({ object }) => object)).toEqual([bar, bar]);
    const [primed, ...frame] = draws.filter((draw) => draw.scene === scene);
    expect(primed).toMatchObject({
      target: null,
      layers: INTERFACE,
      scissor: [0, 0, 0, 0],
      autoClear: false,
      background: null,
      hidden: [],
    });
    // Then the frame, as any: nothing held to a part of the canvas, the arc hidden again.
    expect(frame.map(({ scissor }) => scissor)).toEqual([null, null]);
    expect(frame.map(({ hidden }) => hidden)).toEqual([[arc], [arc]]);
    expect(arc.visible).toBe(false);
    expect(camera.layers.mask).toBe(WORLD | INTERFACE);
  });

  it('draws a node material’s that comes in later once, the frame it comes in', () => {
    const { renderer, compiled, draws } = fakeRenderer();
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: SHIPPED });
    pipeline.setLook(LOOK);
    pipeline.draw(scene, camera);
    compiled.length = 0;
    draws.length = 0;

    const arc = new THREE.Mesh(new THREE.BufferGeometry(), new NodeMaterial());
    scene.add(arc);
    asInterface(scene, arc);
    pipeline.draw(scene, camera);
    pipeline.draw(scene, camera);

    expect(compiled).toEqual([]);
    const held = draws.filter((draw) => draw.scene === scene && draw.scissor !== null);
    expect(held).toHaveLength(1);
    expect(draws.indexOf(held[0])).toBe(0);
  });

  it('asks for nothing of the world: a wall is no part of the interface', () => {
    const { renderer, compiled } = fakeRenderer();
    const { scene, camera, wall } = world();
    const pipeline = createPipeline({ renderer, passes: SHIPPED });
    pipeline.setLook(LOOK);

    pipeline.draw(scene, camera);

    expect(compiled.map(({ object }) => object)).not.toContain(wall);
  });
});

describe('createPipeline, the scope’s square', () => {
  it('is a square of light as the world’s target is: half floats, as many samples, its own depth', () => {
    const pipeline = createPipeline({ renderer: fakeRenderer().renderer, passes: SHIPPED });

    const { target, develop } = pipeline.lensSquare();

    expect(target.texture.type).toBe(THREE.HalfFloatType);
    expect(target.samples).toBe(4);
    expect(target.depthBuffer).toBe(true);
    expect(develop).toBeTypeOf('function');
    target.dispose();
    pipeline.dispose();
  });

  it('draws the zoomed view into it without drawing the shadows again', () => {
    const { renderer, draws } = fakeRenderer();
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: { ...SHIPPED, bloom: false } });
    pipeline.setLook(LOOK);
    const { target } = pipeline.lensSquare();
    target.setSize(512, 512);

    renderer.setRenderTarget(target);
    pipeline.drawLens(scene, camera);

    expect(draws).toHaveLength(1);
    expect(draws[0]).toMatchObject({ scene, target, shadows: false });
    expect(renderer.shadowMap.autoUpdate).toBe(true);
    target.dispose();
    pipeline.dispose();
  });

  it('blooms the square as the frame is bloomed, and not where the look has no bloom', () => {
    const { renderer, draws } = fakeRenderer();
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: SHIPPED });
    const { target } = pipeline.lensSquare();
    target.setSize(512, 512);

    pipeline.setLook(LOOK);
    renderer.setRenderTarget(target);
    pipeline.drawLens(scene, camera);
    const bloomed = draws.length;
    // The bloom's last draw adds its light to the square it read.
    expect(draws.at(-1)?.target).toBe(target);
    draws.length = 0;

    pipeline.setLook(LOOK_BEFORE);
    renderer.setRenderTarget(target);
    pipeline.drawLens(scene, camera);

    expect(bloomed).toBeGreaterThan(1);
    expect(draws).toHaveLength(1);
    target.dispose();
    pipeline.dispose();
  });
});

describe('createPipeline, letting go', () => {
  it('lets go of the world’s target and its depth', () => {
    const { renderer, draws } = fakeRenderer();
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: WITH_OCCLUSION });
    pipeline.setLook(LOOK);
    pipeline.draw(scene, camera);
    const released: string[] = [];
    const target = ofScene(draws, scene)[0].target as THREE.WebGLRenderTarget;
    target.addEventListener('dispose', () => released.push('world'));
    target.depthTexture?.addEventListener('dispose', () => released.push('depth'));

    pipeline.dispose();

    expect(released.sort()).toEqual(['depth', 'world']);
  });

  it('lets go of every target a pass drew into', () => {
    const { renderer, draws } = fakeRenderer();
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: WITH_OCCLUSION });
    pipeline.setLook(LOOK);
    pipeline.draw(scene, camera);
    const targets = new Set(draws.flatMap(({ target }) => (target ? [target] : [])));
    const released = new Set<THREE.WebGLRenderTarget>();
    for (const target of targets) {
      target.addEventListener('dispose', () => released.add(target));
    }

    pipeline.dispose();

    // The world's, the occlusion's two, the composer's, the bloom's five sizes twice over.
    expect(targets.size).toBeGreaterThan(10);
    expect(released).toEqual(targets);
  });

  it('lets go of every material a pass drew with, those three.js’s passes leave too', () => {
    const { renderer, draws } = fakeRenderer();
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: WITH_OCCLUSION });
    pipeline.setLook(LOOK);
    pipeline.draw(scene, camera);
    const target = pipeline.lensSquare().target;
    renderer.setRenderTarget(target);
    pipeline.drawLens(scene, camera);
    const materials = new Set(draws.flatMap(({ material }) => (material ? [material] : [])));
    const released = new Set<THREE.Material>();
    for (const material of materials) {
      material.addEventListener('dispose', () => released.add(material));
    }

    pipeline.dispose();

    // The occlusion's, the copy's, the bloom's high pass, blurs and sum (the scope's bloom's
    // too), and the output's.
    expect(materials.size).toBeGreaterThan(8);
    expect([...materials].filter((material) => !released.has(material))).toEqual([]);
  });

  it('tells three.js’s node materials the canvas has a depth buffer, for as long as it lives', () => {
    const { renderer } = fakeRenderer();
    const asked = renderer as unknown as { depth?: boolean };
    expect('depth' in asked).toBe(false);

    // Without it the output pass's depth is left out on the canvas, and the world hides all of
    // the interface: see `createPipeline`.
    const pipeline = createPipeline({ renderer, passes: SHIPPED });
    expect(asked.depth).toBe(true);

    pipeline.dispose();
    expect('depth' in asked).toBe(false);
  });

  it('is let go of twice in a row without a word: a page mounted twice', () => {
    const { renderer, draws } = fakeRenderer();
    const { scene, camera } = world();
    const pipeline = createPipeline({ renderer, passes: SHIPPED });
    pipeline.setLook(LOOK);
    pipeline.draw(scene, camera);
    let released = 0;
    ofScene(draws, scene)[0].target?.addEventListener('dispose', () => {
      released += 1;
    });

    pipeline.dispose();

    expect(() => pipeline.dispose()).not.toThrow();
    expect(released).toBe(1);
  });

  it('lets two in a row go, each its own', () => {
    const { renderer } = fakeRenderer();
    const first = createPipeline({ renderer, passes: SHIPPED });
    first.dispose();
    const second = createPipeline({ renderer, passes: SHIPPED });
    second.setLook(LOOK);
    const { scene, camera } = world();

    expect(() => second.draw(scene, camera)).not.toThrow();
    second.dispose();
  });
});
