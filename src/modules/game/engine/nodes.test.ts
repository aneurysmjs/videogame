import * as THREE from 'three';
import { WebGLNodesHandler } from 'three/addons/tsl/WebGLNodesHandler.js';
import { highpModelNormalViewMatrix, highpModelViewMatrix, vec4 } from 'three/tsl';
import type { Node, NodeBuilder } from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  displayOf,
  drawn,
  type DrawnParams,
  drawNodes,
  softToneMapping,
} from '@/modules/game/engine/nodes';
import { refersTo, walk } from '@/modules/game/engine/testNodes';

/** The sky's colour at the horizon: the stage's fog. */
const HAZE = '#9ccbea';

/** A renderer as a node material's build reads it: its curve, and what it is drawing into. */
function drawing(toneMapping: THREE.ToneMapping, target: THREE.WebGLRenderTarget | null = null) {
  return {
    toneMapping,
    outputColorSpace: THREE.SRGBColorSpace as string,
    getRenderTarget: () => target,
  };
}

/** A target marked as a display, as the scope's lens is under a curve (`engine/scope.ts`). */
const lens = () =>
  Object.assign(new THREE.WebGLRenderTarget(1, 1, { colorSpace: THREE.SRGBColorSpace }), {
    isXRRenderTarget: true,
  });

/** A colour as it is put out by a build for `renderer`, in a scene with `fog` or without. */
function put(renderer: object, fog: THREE.Fog | THREE.FogExp2 | null, params?: DrawnParams) {
  const scene = new THREE.Scene();
  scene.fog = fog;

  return walk(drawn(vec4(1, 0.5, 0.25, 1), { renderer, scene } as unknown as NodeBuilder, params));
}

/** A node that holds a colour kept up to date as frames are drawn. */
interface Tint {
  value: THREE.Color;
  update(frame: object): void;
}

/** The fog's colour as the nodes are given it, once a frame has been drawn. */
function tintOf(nodes: Node[]): THREE.Color | null {
  const tint = nodes.find((node) => (node as unknown as Tint).value instanceof THREE.Color) as
    | Tint
    | undefined;
  tint?.update({});

  return tint?.value ?? null;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('displayOf', () => {
  it('puts colours on the canvas through the renderer’s curve, in its colour space', () => {
    expect(displayOf(drawing(THREE.NeutralToneMapping) as never)).toEqual({
      curve: THREE.NeutralToneMapping,
      space: THREE.SRGBColorSpace,
    });
    expect(displayOf(drawing(THREE.NoToneMapping) as never).curve).toBe(THREE.NoToneMapping);
  });

  it('does the same into a target marked as a display: the scope’s lens under a curve', () => {
    expect(displayOf(drawing(THREE.CustomToneMapping, lens()) as never)).toEqual({
      curve: THREE.CustomToneMapping,
      space: THREE.SRGBColorSpace,
    });
  });

  it('leaves light as it is into any other target, as three.js’s own materials do', () => {
    const target = new THREE.WebGLRenderTarget(1, 1, { colorSpace: THREE.SRGBColorSpace });

    expect(displayOf(drawing(THREE.ACESFilmicToneMapping, target) as never)).toEqual({
      curve: THREE.NoToneMapping,
      space: THREE.LinearSRGBColorSpace,
    });
  });
});

describe('drawn', () => {
  it('fogs by the scene’s fog, by its near and far or by its density, and not without one', () => {
    const renderer = drawing(THREE.NeutralToneMapping);
    const linear = new THREE.Fog(HAZE, 30, 70);
    const thick = new THREE.FogExp2(HAZE, 0.02);

    expect(refersTo(put(renderer, linear), linear)).toBe(true);
    expect(refersTo(put(renderer, thick), thick)).toBe(true);
    expect(tintOf(put(renderer, null))).toBeNull();
  });

  it('leaves the fog out when told: a material three.js has fogged already', () => {
    const fog = new THREE.Fog(HAZE, 30, 70);
    const nodes = put(drawing(THREE.NeutralToneMapping), fog, { fog: 'none' });

    expect(refersTo(nodes, fog)).toBe(false);
    expect(tintOf(nodes)).toBeNull();
  });

  it('mixes toward the fog’s colour as the colours written have it, after the curve', () => {
    const fog = new THREE.Fog(HAZE, 30, 70);
    const written = (target: THREE.WebGLRenderTarget | null) =>
      tintOf(put(drawing(THREE.NeutralToneMapping, target), fog))!;

    // On the canvas and in the lens the colours are the screen's: the fog's as it was typed.
    expect(written(null).getHexString(THREE.LinearSRGBColorSpace)).toBe(HAZE.slice(1));
    expect(written(lens()).getHexString(THREE.LinearSRGBColorSpace)).toBe(HAZE.slice(1));
    // Into a target that holds light, the fog's colour as light.
    const light = written(new THREE.WebGLRenderTarget(1, 1));
    expect(light.getHexString(THREE.SRGBColorSpace)).toBe(HAZE.slice(1));
    expect(light.r).toBeCloseTo(fog.color.r);

    // The fog's colour changes: the next frame has the new one.
    const nodes = put(drawing(THREE.NoToneMapping), fog);
    fog.color.set('#102030');
    expect(tintOf(nodes)!.getHexString(THREE.LinearSRGBColorSpace)).toBe('102030');
  });

  it('only thins what glows into the fog: no colour of the fog’s is added to it', () => {
    const fog = new THREE.Fog(HAZE, 30, 70);
    const nodes = put(drawing(THREE.NeutralToneMapping), fog, { fog: 'thin' });

    expect(refersTo(nodes, fog)).toBe(true);
    expect(tintOf(nodes)).toBeNull();
  });
});

/** A renderer as three.js's handler takes one, with no WebGL behind it. */
function bareRenderer() {
  const renderer = {
    extensions: {},
    getContext: () => ({}),
    handler: null as WebGLNodesHandler | null,
    setNodesHandler(handler: WebGLNodesHandler) {
      handler.setRenderer(renderer as unknown as THREE.WebGLRenderer);
      renderer.handler = handler;
    },
  };

  return renderer;
}

/** What `drawNodes` sets on three.js's handler: none of it is in its typings. */
interface Handler {
  renderer: {
    library: { getToneMappingFunction(mapping: THREE.ToneMapping): unknown };
    contextNode: { value: Record<string, unknown> };
  };
  build(material: THREE.Material, object: THREE.Mesh, parameters: object): void;
}

/** A renderer given its handler by `drawNodes`, and the handler as it was set. */
function drawingNodes(): Handler {
  const renderer = bareRenderer();
  drawNodes(renderer as unknown as THREE.WebGLRenderer);

  return renderer.handler as unknown as Handler;
}

describe('drawNodes', () => {
  it('gives the renderer three.js’s handler, with the game’s own curve among its curves', () => {
    const handler = drawingNodes();

    expect(handler).toBeInstanceOf(WebGLNodesHandler);
    // three.js's library knows its own curves alone: `soft` is the look's custom one.
    expect(handler.renderer.library.getToneMappingFunction(THREE.CustomToneMapping)).toBe(
      softToneMapping,
    );
  });

  it('places a mesh as a classic material does, worked out before the card', () => {
    const { contextNode } = drawingNodes().renderer;

    expect(contextNode.value.modelViewMatrix).toBe(highpModelViewMatrix);
    expect(contextNode.value.modelNormalViewMatrix).toBe(highpModelNormalViewMatrix);
  });

  it('builds a material of a mesh drawn with several as the mesh’s only one, then gives the list back', () => {
    const seen: (THREE.Material | THREE.Material[])[] = [];
    const built = vi
      .spyOn(WebGLNodesHandler.prototype as unknown as Handler, 'build')
      .mockImplementation((_material, object) => {
        seen.push(object.material);
      });
    const handler = drawingNodes();
    const [surface, face] = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()];
    const piece = new THREE.Mesh(new THREE.BufferGeometry(), [surface, face]);
    const list = piece.material;
    const parameters = {};

    handler.build(face, piece, parameters);

    // three.js reads the mesh's material for the colour and the maps of the one it builds.
    expect(seen).toEqual([face]);
    expect(built).toHaveBeenCalledWith(face, piece, parameters);
    expect(piece.material).toBe(list);

    // And when the build fails.
    built.mockImplementation(() => {
      throw new Error('no shader');
    });
    expect(() => handler.build(surface, piece, parameters)).toThrow('no shader');
    expect(piece.material).toBe(list);
  });
});
