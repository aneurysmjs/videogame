import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createScopeView, type DrawScopeParams } from '@/modules/game/engine/scope';
import { TEST_SCOPE } from '@/modules/game/lib/fixtures';
import { lensFieldOfView, SCOPE, zoomedFieldOfView } from '@/modules/game/lib/scope';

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

/** The view: 1280 × 800 CSS pixels, at twice that on the screen. */
const WIDTH = 1280;
const HEIGHT = 800;
const PIXEL_RATIO = 2;

/** A renderer that draws nothing: it keeps each pass it is asked for, as it was set then. */
function recordingRenderer() {
  const passes: Pass[] = [];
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

  return { renderer, passes, clearDepth };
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
    renderer: recording.renderer as unknown as THREE.WebGLRenderer,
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

/** The lens's material, in the scene the scope is drawn from. */
function lensOf(sight: THREE.Scene): THREE.ShaderMaterial {
  let found: THREE.ShaderMaterial | null = null;
  sight.traverse((object) => {
    if (object instanceof THREE.Mesh && object.material instanceof THREE.ShaderMaterial) {
      found = object.material;
    }
  });
  if (!found) {
    throw new Error('The scope has no lens.');
  }

  return found;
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
    expect(lensOf(passes[2].scene).uniforms.encoded.value).toBe(0);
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
    expect(lens.uniforms.encoded.value).toBe(1);
    expect(lens.uniforms.view.value).toBe(target.texture);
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
    expect(lensOf(passes[11].scene).uniforms.encoded.value).toBe(0);
    scope.dispose();
  });

  it('lets go of its lens and its parts', () => {
    const scope = createScopeView();
    const { params, passes } = frame(1);
    scope.draw(params);
    const target = passes[1].target!;
    const released = vi.spyOn(target, 'dispose');

    scope.dispose();

    expect(released).toHaveBeenCalled();
  });
});
