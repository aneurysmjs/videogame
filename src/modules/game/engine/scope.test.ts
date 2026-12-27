import * as THREE from 'three';
import { NodeMaterial } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { classicDrawerOf } from '@/modules/game/engine/drawer';
import { createScopeView, type DrawScopeParams } from '@/modules/game/engine/scope';
import { held, nodesOf } from '@/modules/game/engine/testNodes';
import { TEST_SCOPE } from '@/modules/game/lib/fixtures';
import { lensAt, lensFieldOfView, SCOPE, zoomedFieldOfView } from '@/modules/game/lib/scope';

/** What the renderer was asked to draw, and how it was set as it drew it. */
interface Pass {
  scene: THREE.Scene;
  camera: THREE.Camera;
  fov: number | null;
  target: THREE.WebGLRenderTarget | null;
  /** Whether the shadows would have been drawn again for it. */
  shadows: boolean;
  autoClear: boolean;
}

/** Programs the renderer was asked to make ahead of a draw, as it was set then. */
interface Made {
  scene: THREE.Scene;
  target: THREE.WebGLRenderTarget | null;
  /** How many passes it had drawn by then. */
  after: number;
  /** What of the scene would be drawn: programs are made for nothing hidden. */
  meshes: THREE.Mesh[];
}

/** The view: 1280 × 800 CSS pixels, at twice that on the screen. */
const WIDTH = 1280;
const HEIGHT = 800;
const PIXEL_RATIO = 2;

/** A renderer that draws nothing: it keeps each pass it is asked for, as it was set then. */
function recordingRenderer() {
  const passes: Pass[] = [];
  const made: Made[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  const clearDepth = vi.fn<() => void>();
  const renderer = {
    autoClear: true,
    /** No curve, unless a test gives the picture one. */
    toneMapping: THREE.NoToneMapping as THREE.ToneMapping,
    shadowMap: { autoUpdate: true },
    getPixelRatio: () => PIXEL_RATIO,
    getDrawingBufferSize: (size: THREE.Vector2) =>
      size.set(WIDTH * PIXEL_RATIO, HEIGHT * PIXEL_RATIO),
    setRenderTarget: (next: THREE.WebGLRenderTarget | null) => {
      target = next;
    },
    clearDepth,
    compile: (scene: THREE.Scene) => {
      const meshes: THREE.Mesh[] = [];
      scene.traverseVisible((object) => {
        if (object instanceof THREE.Mesh) {
          meshes.push(object);
        }
      });
      made.push({ scene, target, after: passes.length, meshes });
    },
    render: (scene: THREE.Scene, camera: THREE.Camera) => {
      passes.push({
        scene,
        camera,
        fov: camera instanceof THREE.PerspectiveCamera ? camera.fov : null,
        target,
        shadows: renderer.shadowMap.autoUpdate,
        autoClear: renderer.autoClear,
      });
    },
  };

  return { renderer, passes, clearDepth, made };
}

/** The game's camera, behind her and looking ahead. */
function gameCamera(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(60, WIDTH / HEIGHT, 0.1, 200);
  camera.position.set(1, 1.6, -3);
  camera.lookAt(1, 1.6, 10);
  camera.updateMatrixWorld();

  return camera;
}

const COLOURS = { body: '#596070', accent: '#ffe066' };

/** A frame drawn with the scope `share` of the way up. */
function frame(share: number) {
  const recording = recordingRenderer();
  const scene = new THREE.Scene();
  const camera = gameCamera();
  const params: DrawScopeParams = {
    drawer: classicDrawerOf(recording.renderer as unknown as THREE.WebGLRenderer),
    scene,
    camera,
    share,
    zoom: TEST_SCOPE.zoom,
    colours: COLOURS,
    width: WIDTH,
    height: HEIGHT,
    real: 1 / 60,
  };

  return { ...recording, scene, camera, params };
}

/** The colours of the solid parts of what the scope draws. */
function coloursIn(scene: THREE.Scene): string[] {
  const found: string[] = [];
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial) {
      found.push(`#${object.material.color.getHexString()}`);
    }
  });

  return found;
}

/** What a frame gives the lens's shader, in the scene the scope is drawn from. */
interface Lens {
  material: THREE.Material;
  /** Whether the zoomed view it is given holds colours as the screen shows them, not light. */
  encoded: number;
  /** The zoomed view it shows. */
  view: THREE.Texture;
  /** The middle of the screen and the lens's radius, in device pixels. */
  center: THREE.Vector2;
  radius: number;
  /** How much of it shows, 0 to 1. */
  shown: number;
  /** How far the scope's shadow has slid, in lens radii. */
  shadow: THREE.Vector2;
}

/** The lens: the one thing the scope draws as nodes. */
function lensOf(sight: THREE.Scene): Lens {
  let found: THREE.Material | null = null;
  sight.traverse((object) => {
    if (object instanceof THREE.Mesh && object.material instanceof NodeMaterial) {
      found = object.material;
    }
  });
  if (!found) {
    throw new Error('The scope has no lens.');
  }

  const nodes = nodesOf(found);

  return {
    material: found,
    encoded: held(nodes, 'lensEncoded'),
    view: held(nodes, 'lensView'),
    center: held(nodes, 'lensCenter'),
    radius: held(nodes, 'lensRadius'),
    shown: held(nodes, 'lensShown'),
    shadow: held(nodes, 'lensShadow'),
  };
}

describe('createScopeView', () => {
  it('draws the frame as it always was while the scope is down: one pass, nothing over it', () => {
    const scope = createScopeView();
    const { params, passes, scene, camera } = frame(0);

    scope.draw(params);

    expect(passes).toHaveLength(1);
    expect(passes[0]).toMatchObject({ scene, camera, target: null, shadows: true });
    scope.dispose();
  });

  it('has its programs made with the game’s first frame, once, long before it comes up', () => {
    const scope = createScopeView();
    const { params, passes, scene, made } = frame(0);

    scope.draw(params);
    scope.draw(params);

    // After the frame, for the canvas, and never again. three.js writes the lens's shader from
    // its nodes the first time its program is asked for: on the scope's first frame it was felt.
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ target: null, after: 1 });
    expect(made[0].scene).not.toBe(scene);
    // The lens among them, and the eyepiece and the weapon's rear it is drawn with.
    expect(made[0].meshes.map((mesh) => mesh.material)).toContain(lensOf(made[0].scene).material);
    expect(coloursIn(made[0].scene).length).toBeGreaterThan(1);
    expect(made[0].meshes).toHaveLength(coloursIn(made[0].scene).length + 1);
    expect(passes).toHaveLength(2);
    scope.dispose();
  });

  it('draws the eyepiece and the weapon over the frame as it comes up, before the lens shows', () => {
    const scope = createScopeView();
    const { params, passes, scene, clearDepth, renderer } = frame(SCOPE.lensFrom / 2);

    scope.draw(params);

    expect(passes.map((pass) => pass.scene === scene)).toEqual([true, false]);
    // Over everything in the world: drawn after it, on a depth of its own, the frame kept.
    expect(passes[1]).toMatchObject({ target: null, autoClear: false });
    expect(clearDepth).toHaveBeenCalledTimes(1);
    expect(renderer.autoClear).toBe(true);
    scope.dispose();
  });

  it('draws the zoomed view into the lens once it is up: the scene again, square, the lens’s size', () => {
    const scope = createScopeView();
    const { params, passes, scene, camera, renderer } = frame(1);

    scope.draw(params);

    expect(passes).toHaveLength(3);
    const [, lens, sight] = passes;
    expect(lens.scene).toBe(scene);
    expect(lens.target).not.toBeNull();
    expect(lens.target?.width).toBe(Math.round(2 * SCOPE.lens * HEIGHT * PIXEL_RATIO));
    expect(lens.target?.height).toBe(lens.target?.width);
    // From where the frame was drawn, facing as it did, zoomed and cut to the lens.
    expect(lens.camera.position.distanceTo(camera.position)).toBeCloseTo(0);
    expect(lens.camera.quaternion.angleTo(camera.quaternion)).toBeCloseTo(0);
    expect(lens.fov).toBeCloseTo(lensFieldOfView(zoomedFieldOfView(camera.fov, TEST_SCOPE.zoom)));
    // The shadows as the frame drew them: not drawn again for the lens, and on again after.
    expect(lens.shadows).toBe(false);
    expect(renderer.shadowMap.autoUpdate).toBe(true);
    expect(sight.target).toBeNull();
    expect(sight.scene).not.toBe(scene);
    scope.dispose();
  });

  it('draws the weapon’s rear in its colours, under a black eyepiece', () => {
    const scope = createScopeView();
    const { params, passes } = frame(1);

    scope.draw(params);

    const colours = coloursIn(passes[2].scene);
    expect(colours).toContain(COLOURS.body);
    expect(colours).toContain(COLOURS.accent);
    expect(colours).toContain('#17191d');
    scope.dispose();
  });

  it('brings the scope up from below as it comes up, to the middle of the view', () => {
    const scope = createScopeView();
    const low = frame(0.3);
    scope.draw(low.params);
    const rig = () => low.passes.at(-1)!.scene.children.find((child) => child.type === 'Group')!;
    const lowY = rig().position.y;

    scope.draw({ ...low.params, share: 1 });

    expect(lowY).toBeLessThan(-HEIGHT / 4);
    expect(rig().position.y).toBeCloseTo(0);
    expect(rig().scale.x).toBeCloseTo(SCOPE.lens * HEIGHT);
    scope.dispose();
  });

  it('draws the lens as it always was while the picture has no curve', () => {
    const scope = createScopeView();
    const { params, passes } = frame(1);

    scope.draw(params);

    const target = passes[1].target as THREE.WebGLRenderTarget & { isXRRenderTarget?: boolean };
    expect(target.isXRRenderTarget).toBeUndefined();
    expect(target.texture.internalFormat).toBeNull();
    expect(target.texture.colorSpace).toBe(THREE.SRGBColorSpace);
    const lens = lensOf(passes[2].scene);
    expect(lens.encoded).toBe(0);
    expect(lens.view).toBe(target.texture);
    scope.dispose();
  });

  it('draws the lens through the curve when the picture has one, as the canvas is drawn', () => {
    const scope = createScopeView();
    const { params, passes, renderer } = frame(1);
    renderer.toneMapping = THREE.NeutralToneMapping;

    scope.draw(params);

    // Marked as a display, so three.js draws into it with the curve and the screen's colours;
    // plain 8 bits, so the card does not encode them again; the lens turns them back into light.
    const target = passes[1].target as THREE.WebGLRenderTarget & { isXRRenderTarget?: boolean };
    expect(target.isXRRenderTarget).toBe(true);
    expect(target.texture.internalFormat).toBe('RGBA8');
    expect(target.texture.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(target.samples).toBe(4);
    const lens = lensOf(passes[2].scene);
    expect(lens.encoded).toBe(1);
    expect(lens.view).toBe(target.texture);
    scope.dispose();
  });

  it('makes the lens again when the picture gains a curve or loses it, and lets the old one go', () => {
    const scope = createScopeView();
    const { params, passes, renderer } = frame(1);
    scope.draw(params);
    const plain = passes[1].target!;
    const released = vi.spyOn(plain, 'dispose');

    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    scope.draw(params);
    const curved = passes[4].target!;

    expect(curved).not.toBe(plain);
    expect(released).toHaveBeenCalledOnce();
    expect(curved.width).toBe(plain.width);

    // Another curve is still a curve: the same lens.
    renderer.toneMapping = THREE.AgXToneMapping;
    scope.draw(params);
    expect(passes[7].target).toBe(curved);

    renderer.toneMapping = THREE.NoToneMapping;
    scope.draw(params);
    expect(passes[10].target).not.toBe(curved);
    expect(lensOf(passes[11].scene)).toMatchObject({
      encoded: 0,
      view: passes[10].target!.texture,
    });
    scope.dispose();
  });

  it('lays the lens out on the screen each frame: its middle, its radius and how much of it shows', () => {
    const scope = createScopeView();
    const share = (SCOPE.lensFrom + 1) / 2;
    const { params, passes } = frame(share);

    scope.draw(params);

    // In the screen's own pixels, where the zoomed view was drawn: each pixel of the lens takes
    // what landed on it there.
    const lens = lensOf(passes[2].scene);
    expect(lens.center.toArray()).toEqual([(WIDTH * PIXEL_RATIO) / 2, (HEIGHT * PIXEL_RATIO) / 2]);
    expect(lens.radius).toBeCloseTo(SCOPE.lens * HEIGHT * PIXEL_RATIO);
    expect(lens.radius * 2).toBeCloseTo(passes[1].target!.width, 0);
    expect(lens.shown).toBeCloseTo(lensAt(share));
    expect(lens.shown).toBeGreaterThan(0);
    expect(lens.shown).toBeLessThan(1);
    // Still, its shadow sits in its middle.
    expect(lens.shadow.toArray()).toEqual([0, 0]);
    scope.dispose();
  });

  it('slides the lens’s shadow the other way as she turns, and no further than it may', () => {
    const scope = createScopeView();
    const { params, passes, camera } = frame(1);
    scope.draw(params);

    camera.rotateY(-0.2);
    camera.updateMatrixWorld();
    scope.draw(params);

    // She turned right: the dark edge comes in from the left.
    const { shadow } = lensOf(passes[5].scene);
    expect(shadow.x).toBeLessThan(0);
    expect(shadow.x).toBeGreaterThanOrEqual(-0.3);
    expect(shadow.y).toBeCloseTo(0);
    scope.dispose();
  });

  it('puts the lens out as it is: the view in it has been through the curve, and nothing fogs it', () => {
    const scope = createScopeView();
    const { params, passes } = frame(1);

    scope.draw(params);

    expect(lensOf(passes[2].scene).material).toMatchObject({
      toneMapped: false,
      fog: false,
      transparent: true,
      depthWrite: false,
    });
    scope.dispose();
  });

  it('lets go of its lens and its parts', () => {
    const scope = createScopeView();
    const { params, passes } = frame(1);
    scope.draw(params);
    const target = passes[1].target!;
    const released = vi.spyOn(target, 'dispose');
    const lens = vi.spyOn(lensOf(passes[2].scene).material, 'dispose');

    scope.dispose();

    expect(released).toHaveBeenCalled();
    expect(lens).toHaveBeenCalled();
  });
});
