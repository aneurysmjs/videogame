import * as THREE from 'three';
import { WebGLNodesHandler } from 'three/addons/tsl/WebGLNodesHandler.js';
import {
  div,
  float,
  Fn,
  highpModelNormalViewMatrix,
  highpModelViewMatrix,
  If,
  max,
  mix,
  positionView,
  reference,
  smoothstep,
  sub,
  toneMapping,
  toneMappingExposure,
  uniform,
  vec3,
  vec4,
  workingToColorSpace,
} from 'three/tsl';
import type { Node, NodeBuilder } from 'three/webgpu';
import { SOFT } from '@/modules/game/engine/look';
import { drawsLight, type KindOfRenderer } from '@/modules/game/engine/rendererKind';

/**
 * Materials written as nodes (TSL), drawn by today's `WebGLRenderer` beside its classic ones:
 * the cut's look, the particles and the scope's lens. three.js's handler builds each one's GLSL
 * (`WebGLNodesHandler`, an addon: "to prepare for migration to WebGPURenderer"), and the same
 * nodes build for the new renderer (`engine/nodeDrawer.ts`), which draws every material as one.
 *
 * **The two renderers put colours out the other way round**, and `displayOf` is where the nodes
 * here are told which: today's has each material apply the tone curve, write the screen's
 * colours and then fog them; the new one has each material fog its light, and lays the curve
 * and the screen's colours on after, over the whole frame. So `drawn` gives the first on
 * today's renderer and light, fogged, on the new one.
 *
 * **A node material here comes out as a classic one does**, so a piece of a cut body matches
 * the body beside it. The handler as it ships does not: it sends every node material through
 * the renderer's curve and colour space whatever is drawn into, and three.js's node fog mixes
 * light before the curve, where a classic material is fogged after it, on the screen's colours.
 * `drawn` is the classic rule, and the handler is given it (`drawNodes`).
 *
 * What the handler leaves to whoever uses it (three.js 0.187):
 *
 * - **No custom curve**: its library knows three.js's own curves. The game's `soft` is written
 *   here (`softToneMapping`), beside the GLSL one classic materials read (`engine/look.ts`).
 * - **A build disposes its mesh's geometry** in a microtask, to have its buffers bound again:
 *   the geometry is uploaded again at its next draw.
 * - **A build reads its mesh's `material` for the one it builds**, and on a mesh drawn with
 *   several (a cut piece: its surfaces, then its cut faces) finds the list: the material came
 *   out with no colour and no maps of its own, black. `drawNodes` shows it the one being built.
 * - **A node material is drawn by meshes of one kind only**: one shared by a skinned mesh and a
 *   plain one throws as it is drawn.
 */

/**
 * The `soft` curve (`lib/look.ts`), as three.js's node library takes a curve: the same sums in
 * the same order as the GLSL one (`engine/look.ts`), which classic materials read, from the same
 * two numbers (`SOFT`). Both stay until no classic material is left.
 */
export const softToneMapping = Fn(
  ([color, exposure]: [Node<'vec3'>, Node<'float'>]) => {
    const lit = color.mul(exposure).toVar();
    const peak = max(lit.r, max(lit.g, lit.b)).toVar();

    If(peak.lessThan(SOFT.start), () => lit);

    const d = sub(1, SOFT.start).toVar();
    const newPeak = sub(1, d.mul(d).div(peak.add(d).sub(SOFT.start))).toVar();
    lit.mulAssign(newPeak.div(peak));
    const g = sub(1, div(1, float(SOFT.paling).mul(peak.sub(newPeak)).add(1)));

    return mix(lit, vec3(newPeak), g);
  },
  { color: 'vec3', exposure: 'float', return: 'vec3' },
);

/** A render target as three.js reads it to tell whether it is drawn as a display is. */
type DrawnInto = THREE.RenderTarget & { isXRRenderTarget?: boolean };

/** What of a renderer says how it puts colours out: either of three.js's. */
export interface PutsOut extends KindOfRenderer {
  toneMapping: THREE.ToneMapping;
  outputColorSpace?: string;
  getRenderTarget(): THREE.RenderTarget | null;
}

/** How colours are put out into what a renderer is drawing now. */
export interface Display {
  /** The curve light goes through: none into a target that holds light. */
  curve: THREE.ToneMapping;
  /** The colour space they are written in. */
  space: string;
}

/**
 * How a material of `renderer` puts colours out into what it is drawing now.
 *
 * Today's renderer, by three.js's own rule for its classic materials (`WebGLPrograms`,
 * `WebGLRenderer.setProgram`): through its curve and into its colour space on the canvas, and
 * in a target marked as a display (the scope's lens under a curve, `engine/scope.ts`); as light,
 * untouched, into any other target.
 *
 * The new renderer: as light, whatever it draws into. Its curve and the screen's colours are
 * laid on after, over the whole frame (three.js draws the frame into a target that holds light,
 * then that target onto the canvas).
 */
export function displayOf(renderer: PutsOut): Display {
  if (drawsLight(renderer)) {
    return { curve: THREE.NoToneMapping, space: THREE.ColorManagement.workingColorSpace };
  }

  const target: DrawnInto | null = renderer.getRenderTarget();

  if (target === null) {
    return {
      curve: renderer.toneMapping,
      space: renderer.outputColorSpace ?? THREE.SRGBColorSpace,
    };
  }
  if (target.isXRRenderTarget === true) {
    return { curve: renderer.toneMapping, space: target.texture.colorSpace };
  }

  return { curve: THREE.NoToneMapping, space: THREE.ColorManagement.workingColorSpace };
}

/** How fog takes something: its colour mixed toward the fog's, or only thinned (what glows). */
export type Fogged = 'mix' | 'thin' | 'none';

export interface DrawnParams {
  /** Through the renderer's curve (a material's `toneMapped`): yes unless told. */
  toneMapped?: boolean;
  /** How the scene's fog takes it: mixed unless told. */
  fog?: Fogged;
  /** How far it is along the view, metres: the fragment's own place unless given. */
  depth?: Node<'float'>;
}

/** A build as the handler sets it up: the scene drawn is on it, though not in its typings. */
type Built = NodeBuilder & { scene?: THREE.Scene | null };

/**
 * `colour` (light, with its opacity) as a material of the renderer `builder` builds for puts one
 * out (`displayOf`). On today's, as a classic material does: through the curve, into the colour
 * space, then fogged, in that order (`tonemapping_fragment`, `colorspace_fragment`,
 * `fog_fragment`). On the new one: as light, fogged, as three.js's own node fog leaves it. The
 * fog's colour is given in the colour space written, as three.js gives a classic material its
 * own.
 */
export function drawn(
  colour: Node<'vec4'>,
  builder: NodeBuilder,
  { toneMapped = true, fog = 'mix', depth }: DrawnParams = {},
): Node<'vec4'> {
  const { curve, space } = displayOf(builder.renderer as unknown as PutsOut);
  const lit =
    toneMapped && curve !== THREE.NoToneMapping
      ? toneMapping(curve, toneMappingExposure, colour)
      : colour;
  const out = vec4(workingToColorSpace(lit, space)).toVar();
  const sceneFog = (builder as Built).scene?.fog ?? null;

  if (fog === 'none' || sceneFog === null) {
    return out;
  }

  const away = depth ?? positionView.z.negate();
  const factor =
    sceneFog instanceof THREE.FogExp2
      ? reference('density', 'float', sceneFog)
          .mul(reference('density', 'float', sceneFog))
          .mul(away)
          .mul(away)
          .negate()
          .exp()
          .oneMinus()
      : smoothstep(reference('near', 'float', sceneFog), reference('far', 'float', sceneFog), away);

  if (fog === 'thin') {
    return vec4(out.rgb, out.a.mul(factor.oneMinus()));
  }

  const tint = uniform(new THREE.Color()).onRenderUpdate((_frame, self) => {
    sceneFog.color.getRGB(self.value, space);
  });

  return vec4(mix(out.rgb, tint, factor), out.a);
}

/** A mesh as the handler builds a material for it: with one material, or a list of them. */
interface Built3D {
  material: THREE.Material | THREE.Material[];
}

/** What of three.js's handler this file reaches into: none of it is in its typings. */
interface Bridge {
  renderer: {
    library: { addToneMapping(curve: unknown, mapping: THREE.ToneMapping): void };
    contextNode: { value: Record<string, unknown> };
  };
  getOutputCallback: (output: Node<'vec4'>, builder: NodeBuilder) => Node<'vec4'>;
  build(material: THREE.Material, object: Built3D, parameters: unknown): void;
}

/**
 * Have `renderer` draw node materials, each put out as a classic one is (`drawn`), under any of
 * the look's curves. Once, as the renderer is made.
 *
 * A node material that leaves three.js's own fog on (`fog`, on as a material is made) has been
 * fogged by it already, before the curve: it is not fogged again. The game's turn it off.
 */
export function drawNodes(renderer: THREE.WebGLRenderer): void {
  const handler = new WebGLNodesHandler();
  renderer.setNodesHandler(handler);

  const bridge = handler as unknown as Bridge;
  bridge.renderer.library.addToneMapping(softToneMapping, THREE.CustomToneMapping);
  // A mesh's place as the camera sees it, worked out here and not on the card (three.js's
  // `highPrecision`), as a classic material is given it: the same outline to the pixel.
  Object.assign(bridge.renderer.contextNode.value, {
    modelViewMatrix: highpModelViewMatrix,
    modelNormalViewMatrix: highpModelNormalViewMatrix,
  });
  bridge.getOutputCallback = (output, builder) => {
    const material = builder.material as THREE.Material & { fog?: boolean };

    return drawn(output, builder, {
      toneMapped: material.toneMapped,
      fog: material.fog === true ? 'none' : 'mix',
    });
  };

  // A material of a mesh drawn with several is built as the mesh's only one: the build reads
  // the mesh's `material` for its colour and maps, and would find the list.
  const build = bridge.build.bind(handler);
  bridge.build = (material, object, parameters) => {
    const all = object.material;
    object.material = material;
    try {
      build(material, object, parameters);
    } finally {
      object.material = all;
    }
  };
}
