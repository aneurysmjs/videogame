import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { TexturePass } from 'three/addons/postprocessing/TexturePass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  dot,
  Fn,
  max,
  mix,
  positionGeometry,
  pow,
  texture,
  toneMapping,
  toneMappingExposure,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { type Node, type NodeBuilder, NodeMaterial } from 'three/webgpu';
import { targetsOf } from '@/modules/game/engine/census';
import { expectInterface, INTERFACE_LAYER } from '@/modules/game/engine/layers';
import { displayOf, type PutsOut } from '@/modules/game/engine/nodes';
import type { Look } from '@/modules/game/lib/look';
import type { QualityPasses } from '@/modules/game/lib/quality';

/**
 * The pipeline a frame goes through on the high tier (`lib/quality.ts`), on today's
 * `WebGLRenderer`: phase 4 of the rendering plan. The world is drawn as light into a target that
 * holds more than the screen's white (half floats, four samples a pixel), and what is done to a
 * frame is done to that light, in this order:
 *
 * 1. **The world**: every material puts out light, with no curve laid on it (three.js's rule
 *    for a target that is no display; the game's node materials follow it, `displayOf`). Fog and
 *    what is see-through mix in light.
 * 2. **Ambient occlusion** (three.js's `GTAOPass`), from the world's own depth: nothing is drawn
 *    a second time for it, so what writes no depth (particles, glows, the beam's glow) leaves no
 *    mark in it, and skinned and instanced meshes are in it as they were drawn.
 * 3. **Bloom** (three.js's `UnrealBloomPass`): light past the look's threshold spreads.
 * 4. **The output**, the game's own pass, a node material: the look's grading (saturation, then
 *    contrast), then the look's tone curve and the screen's colours, laid on by the very rule
 *    every material of the game is put out with on the canvas (`drawn`, `engine/nodes.ts`: the
 *    curve is `soft`, from `SOFT`, written once). It also writes how far each pixel is, for what
 *    is drawn after.
 * 5. **The interface** (`engine/layers.ts`: health bars, markers, the aim's aids, the debug
 *    view's lines), drawn onto the canvas as it is without a pipeline, behind what hides it.
 *
 * The passes run in three.js's `EffectComposer`. A pass of the game's own is a `Pass` given what
 * it does (the project has no classes). No pass keeps anything from one frame to the next:
 * nothing trails.
 *
 * What three.js (0.187) leaves to whoever uses these passes:
 *
 * - `GTAOPass.dispose` lets go of neither its `gtaoMaterial` nor its `blendMaterial`, and
 *   `UnrealBloomPass.dispose` not of its `materialHighPassFilter`: they are let go of here.
 * - `GTAOPass` draws the scene again for normals unless it is given a depth texture: it is given
 *   the world's, and works the normals out from it.
 * - The composer has two buffers, to swap between passes that read one and write the other. No
 *   pass here swaps, so one is never drawn into: it is kept a pixel across.
 */

/** What a frame is drawn of, as the passes read it. */
interface Frame {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
}

/**
 * How the ambient occlusion is worked out. At the canvas's size with three.js's own 16 samples
 * it cost 4.2 ms a frame at 1920 × 1080 on an M1 Pro (the whole frame without it: 2.5 ms): at
 * half the size, a side, with 8 samples, 0.5 ms.
 */
const OCCLUSION = {
  /** Of the canvas's size, a side, that it is worked out at. */
  scale: 0.5,
  /** Metres round a point that can shade it. */
  radius: 0.5,
  thickness: 1,
  distanceFallOff: 1,
  /** Samples a pixel: three.js's own is 16. */
  samples: 8,
  /** The smoothing after: three.js's own numbers but for its taps (16). */
  denoise: { lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: 8 },
} as const;

/** The grey the grading's contrast turns about: light stays as it is there. */
const MIDDLE_GREY = 0.18;

/** How bright a colour is, for the grading's saturation (Rec. 709's weights, in light). */
const LUMA = [0.2126, 0.7152, 0.0722] as const;

/** What the scope's square is, where a pipeline draws the frame (`Drawer.lensTarget`). */
export interface LightSquare {
  target: THREE.WebGLRenderTarget;
  /**
   * Light as the frame's last pass would put it out, before the screen's colours: graded, then
   * through the look's curve. For the lens, which shows its square itself.
   */
  develop(light: Node<'vec3'>): Node<'vec3'>;
}

export interface Pipeline {
  /**
   * Draw a frame of `scene` from `camera` onto the canvas: the world through the passes, then
   * the interface over it. The targets follow the canvas's size.
   */
  draw(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  /** The scope's square: it holds light, which the lens develops. */
  lensSquare(): LightSquare;
  /**
   * Draw `scene` once more this frame into the target set (the scope's square), as light, the
   * shadows as the frame drew them, and bloom it as the frame is.
   */
  drawLens(scene: THREE.Scene, camera: THREE.Camera): void;
  /** Whether its tier has light spread (the bloom pass): what glows is drawn brighter for it. */
  readonly blooms: boolean;
  /** Take the passes' numbers from `look`: from the next frame on. */
  setLook(look: Look): void;
  /** The passes a frame goes through now, by name, in order (for the readout and the tests). */
  running(): string[];
  /** Every target it draws into, each once: its own, the composer's and each pass's. */
  targets(): THREE.RenderTarget[];
  /** Release the composer, its passes and every target. */
  dispose(): void;
}

export interface PipelineParams {
  renderer: THREE.WebGLRenderer;
  /** Which passes the tier runs (`lib/quality.ts`). */
  passes: QualityPasses;
}

/** A pass of the game's own: three.js's `Pass`, given what it does. */
interface OwnPass {
  name: string;
  render: Pass['render'];
  setSize?: Pass['setSize'];
  dispose?: Pass['dispose'];
}

function ownPass({ name, ...does }: OwnPass): Pass & { name: string } {
  return Object.assign(new Pass(), { name, needsSwap: false }, does);
}

/** A target that holds light: half floats, with no depth of its own unless told. */
function lightTarget(options: THREE.RenderTargetOptions = {}): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    generateMipmaps: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    ...options,
  });
}

/**
 * Whether `renderer` can draw into a target that holds light (half floats): everywhere WebGL 2
 * has `EXT_color_buffer_float` or `EXT_color_buffer_half_float`. Without, a game is drawn as it
 * is with no pipeline.
 */
export function holdsLight(renderer: THREE.WebGLRenderer): boolean {
  return (
    renderer.extensions.has('EXT_color_buffer_float') ||
    renderer.extensions.has('EXT_color_buffer_half_float')
  );
}

/** Whether `object` is drawn with a node material (`engine/nodes.ts`). */
function drawnByNodes(object: THREE.Object3D): boolean {
  const { material } = object as Partial<THREE.Mesh>;
  const materials = Array.isArray(material) ? material : [material];

  return materials.some((one) => (one as Partial<NodeMaterial> | undefined)?.isNodeMaterial);
}

/**
 * today's renderer as three.js's node materials ask of it whether the canvas has a depth buffer:
 * by `depth`, which three.js's new renderer has and today's lacks.
 */
interface CanvasDepth {
  depth?: boolean;
}

export function createPipeline({ renderer, passes }: PipelineParams): Pipeline {
  // three.js (0.187) leaves a node material's depth out of what it draws onto the canvas unless
  // the renderer says its canvas has a depth buffer (`NodeMaterial.setup` reads `renderer.depth`,
  // a property of its new renderer; through `WebGLNodesHandler` it reads today's, which has
  // none). Without it the output pass wrote its triangle's own depth, in front of everything,
  // and nothing of the interface that the world can hide was drawn at all: no health bar, no
  // collider of the debug view. So today's renderer is given the property, saying what its
  // canvas has, for as long as the pipeline lives. No other node material sets a depth.
  const canvas = renderer as CanvasDepth;
  canvas.depth = renderer.getContextAttributes().depth === true;
  const samples = passes.antialiasing ? 4 : 0;
  /** The world as light, and how far each pixel of it is. */
  const depth = new THREE.DepthTexture(1, 1);
  const world = lightTarget({ samples, depthBuffer: true, depthTexture: depth });
  /** What the frame is of: the passes read it as they run. */
  const frame: Frame = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() };

  const composer = new EffectComposer(renderer, lightTarget());

  const worldPass = ownPass({
    name: 'world',
    setSize: (width, height) => world.setSize(width, height),
    render(drawing) {
      drawing.setRenderTarget(world);
      drawing.render(frame.scene, frame.camera);
    },
  });

  // Ambient occlusion: three.js's pass, given the world's depth, so it draws nothing again. It
  // reads the world and writes it shaded into the composer's buffer.
  const gtao = new GTAOPass(frame.scene, frame.camera, 1, 1, { depthTexture: depth });
  gtao.updateGtaoMaterial({
    radius: OCCLUSION.radius,
    thickness: OCCLUSION.thickness,
    distanceFallOff: OCCLUSION.distanceFallOff,
    samples: OCCLUSION.samples,
  });
  gtao.updatePdMaterial(OCCLUSION.denoise);
  const occlusionPass = ownPass({
    name: 'occlusion',
    setSize: (width, height) =>
      gtao.setSize(Math.ceil(width * OCCLUSION.scale), Math.ceil(height * OCCLUSION.scale)),
    render(drawing, _write, read) {
      gtao.camera = frame.camera;
      // It reads the world and writes it, shaded, into the composer's buffer. No pass here
      // masks, and it takes no time step.
      gtao.render(drawing, read, world, 0, false);
    },
    dispose() {
      gtao.dispose();
      // Which three.js's own `dispose` leaves (0.187).
      gtao.gtaoMaterial.dispose();
      gtao.blendMaterial.dispose();
    },
  });

  // With no occlusion the world still has to be in the composer's buffer for the bloom to be
  // added to: copied there.
  const copyPass = Object.assign(new TexturePass(world.texture), { name: 'copy' });

  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0, 0, 1);
  const bloomPass = Object.assign(bloom, { name: 'bloom' });
  /** The same over the scope's square, which is drawn apart. */
  const lensBloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0, 0, 1);
  const lensSize = new THREE.Vector2(0, 0);

  const contrast = uniform(1).setName('gradeContrast');
  const saturation = uniform(1).setName('gradeSaturation');

  /** The look's grading, on light: saturation, then contrast about middle grey. */
  function graded(light: Node<'vec3'>): Node<'vec3'> {
    if (!passes.grading) {
      return light;
    }
    const grey = dot(light, vec3(...LUMA));
    const coloured = max(mix(vec3(grey), light, saturation), 0);

    return pow(coloured.div(MIDDLE_GREY), vec3(contrast)).mul(MIDDLE_GREY) as Node<'vec3'>;
  }

  // The output: one triangle over the whole canvas. Graded here; the curve and the screen's
  // colours are laid on by the rule every material of the game ends with on the canvas.
  const blank = new THREE.Texture();
  const source = texture(blank).setName('pipelineLight');
  const far = texture(depth).setName('pipelineDepth');
  // Where a pixel is in the frame, from the top left: three.js's nodes read a target's picture
  // from the top down, whichever renderer draws them.
  const uv = varying(
    vec2(positionGeometry.x.mul(0.5).add(0.5), positionGeometry.y.mul(-0.5).add(0.5)),
  );
  const outputMaterial = new NodeMaterial();
  outputMaterial.vertexNode = vec4(positionGeometry.xy, 0, 1);
  outputMaterial.colorNode = vec4(graded(source.sample(uv).rgb), 1);
  // How far the world is at each pixel, for the interface and the scope drawn after.
  outputMaterial.depthNode = far.sample(uv);
  outputMaterial.depthFunc = THREE.AlwaysDepth;
  outputMaterial.fog = false;
  const triangle = new THREE.BufferGeometry();
  triangle.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
  );
  const screen = new THREE.Mesh(triangle, outputMaterial);
  screen.frustumCulled = false;
  const outputScene = new THREE.Scene();
  outputScene.add(screen);
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const outputPass = ownPass({
    name: 'output',
    render(drawing, _write, read) {
      // Whatever ran before left the frame in the composer's buffer; with nothing before, it is
      // the world's own.
      source.value = occlusionPass.enabled || bloomPass.enabled ? read.texture : world.texture;
      drawing.setRenderTarget(null);
      drawing.render(outputScene, flat);
    },
  });

  const all = [worldPass, occlusionPass, copyPass, bloomPass, outputPass];
  for (const pass of all) {
    composer.addPass(pass);
  }

  /** The canvas's size the targets were last sized for. */
  const size = new THREE.Vector2(0, 0);
  const buffer = new THREE.Vector2();

  /** Have the targets as large as the canvas is drawn. */
  function fit() {
    renderer.getDrawingBufferSize(buffer);
    if (buffer.equals(size) || buffer.x === 0 || buffer.y === 0) {
      return;
    }
    size.copy(buffer);
    composer.setSize(size.x, size.y);
    // Never drawn into (no pass swaps): not kept as large as the canvas.
    composer.writeBuffer.setSize(1, 1);
  }

  let fresh: ReturnType<typeof expectInterface> | null = null;
  let expecting: THREE.Scene | null = null;

  /**
   * Have made what draws the interface `scene` gained, before it first shows: as the frame's
   * last step draws it (onto the canvas, no light on its layer), and as the scope's square does
   * (as light, among the world's lights). A health bar comes in hidden, and shows in the fight.
   */
  function makeReady(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    if (expecting !== scene) {
      expecting = scene;
      fresh = expectInterface(scene);
      // What came in before the first frame was drawn.
      const before: THREE.Object3D[] = [];
      scene.traverse((object) => {
        if (object.layers.mask === 1 << INTERFACE_LAYER) {
          before.push(object);
        }
      });
      ready(before, scene, camera);

      return;
    }
    ready(fresh?.take() ?? [], scene, camera);
  }

  /** `objects` came into `scene`'s interface: have what draws each made now. */
  function ready(objects: THREE.Object3D[], scene: THREE.Scene, camera: THREE.Camera) {
    compile(
      objects.filter((object) => !drawnByNodes(object)),
      scene,
      camera,
    );
    prime(
      objects.filter((object) => drawnByNodes(object)),
      scene,
      camera,
    );
  }

  function compile(objects: THREE.Object3D[], scene: THREE.Scene, camera: THREE.Camera) {
    if (objects.length === 0) {
      return;
    }
    const mask = camera.layers.mask;
    const shadowsWere = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    for (const object of objects) {
      camera.layers.set(INTERFACE_LAYER);
      renderer.setRenderTarget(null);
      renderer.compile(object, camera, scene);
      camera.layers.mask = mask;
      renderer.setRenderTarget(world);
      renderer.compile(object, camera, scene);
    }
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = shadowsWere;
  }

  /** The interface, over the frame on the canvas: as it is drawn without a pipeline. */
  function drawInterface(scene: THREE.Scene, camera: THREE.Camera) {
    const clearedWas = renderer.autoClear;
    const updatedWas = scene.matrixWorldAutoUpdate;
    const background = scene.background;
    renderer.autoClear = false;
    // three.js clears what it draws into for a scene whose background is a colour, whatever
    // `autoClear` says: the frame is there already, so this draw is given no background.
    scene.background = null;
    // Everything is where the world's draw left it: not worked out a second time.
    scene.matrixWorldAutoUpdate = false;
    camera.layers.set(INTERFACE_LAYER);
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
    scene.matrixWorldAutoUpdate = updatedWas;
    scene.background = background;
    renderer.autoClear = clearedWas;
  }

  const scissorWas = new THREE.Vector4();

  /**
   * Have the programs of `objects`, each drawn with a node material, made by drawing them: the
   * interface once more onto the canvas, where nothing of it lands (a scissor of no size), the
   * hidden ones shown for it.
   *
   * Not by asking for them ahead (`compile`). three.js's handler of node materials (0.187)
   * takes a program's uniforms to be those of the material's last build when the program is
   * first drawn with. Two programs of one node material made before either is drawn leave the
   * first with the second's numbers: the salvo's arc threw on its first frame, a number given
   * where its program has a colour. Drawn the moment it is made, a program gets its own. The
   * one it is drawn with in the scope's square is made the first time it shows there.
   */
  function prime(objects: THREE.Object3D[], scene: THREE.Scene, camera: THREE.Camera) {
    if (objects.length === 0) {
      return;
    }
    const hidden = objects.filter((object) => !object.visible);
    for (const object of hidden) {
      object.visible = true;
    }
    const mask = camera.layers.mask;
    const testedWas = renderer.getScissorTest();
    renderer.getScissor(scissorWas);
    renderer.setScissorTest(true);
    renderer.setScissor(0, 0, 0, 0);
    drawInterface(scene, camera);
    renderer.setScissor(scissorWas);
    renderer.setScissorTest(testedWas);
    camera.layers.mask = mask;
    for (const object of hidden) {
      object.visible = false;
    }
  }

  let disposed = false;

  return {
    blooms: passes.bloom,

    draw(scene, camera) {
      frame.scene = scene;
      frame.camera = camera;
      fit();
      makeReady(scene, camera);

      const mask = camera.layers.mask;
      camera.layers.disable(INTERFACE_LAYER);
      composer.render(0);
      drawInterface(scene, camera);
      camera.layers.mask = mask;
    },

    lensSquare() {
      return {
        target: lightTarget({ samples, depthBuffer: true }),
        develop: (light) =>
          Fn((builder: NodeBuilder) => {
            const { curve } = displayOf(builder.renderer as unknown as PutsOut);
            const lit = graded(light);

            // three.js's curve node takes a colour with its opacity, and gives one back.
            return curve === THREE.NoToneMapping
              ? lit
              : (toneMapping(curve, toneMappingExposure, vec4(lit, 1)) as unknown as Node<'vec4'>)
                  .rgb;
          })() as Node<'vec3'>,
      };
    },

    drawLens(scene, camera) {
      const shadowsWere = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      renderer.render(scene, camera);
      renderer.shadowMap.autoUpdate = shadowsWere;

      const target = renderer.getRenderTarget();
      if (!bloomPass.enabled || !(target instanceof THREE.WebGLRenderTarget)) {
        return;
      }
      if (lensSize.x !== target.width || lensSize.y !== target.height) {
        lensSize.set(target.width, target.height);
        lensBloom.setSize(target.width, target.height);
      }
      // Added to the square it was read from.
      lensBloom.render(renderer, target, target, 0, false);
    },

    setLook(look) {
      for (const pass of [bloom, lensBloom]) {
        pass.strength = look.bloom;
        pass.radius = look.bloomRadius;
        pass.threshold = look.bloomThreshold;
      }
      gtao.blendIntensity = look.occlusion;
      contrast.value = look.contrast;
      saturation.value = look.saturation;
      // A pass that would change nothing is not run.
      bloomPass.enabled = passes.bloom && look.bloom > 0;
      occlusionPass.enabled = passes.occlusion && look.occlusion > 0;
      copyPass.enabled = bloomPass.enabled && !occlusionPass.enabled;
    },

    running: () => all.filter((pass) => pass.enabled).map((pass) => pass.name),

    targets: () => [
      ...new Set([
        world,
        composer.renderTarget1,
        composer.renderTarget2,
        ...[...composer.passes, lensBloom].flatMap(targetsOf),
      ]),
    ],

    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const pass of all) {
        pass.dispose();
      }
      lensBloom.dispose();
      // Which three.js's own `dispose` leaves (0.187).
      bloom.materialHighPassFilter.dispose();
      lensBloom.materialHighPassFilter.dispose();
      composer.dispose();
      world.dispose();
      depth.dispose();
      blank.dispose();
      triangle.dispose();
      outputMaterial.dispose();
      delete canvas.depth;
    },
  };
}
