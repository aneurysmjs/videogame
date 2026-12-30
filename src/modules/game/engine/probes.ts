import * as THREE from 'three';
import { LightProbeGridWebGL } from 'three/addons/lighting/LightProbeGridWebGL.js';
import { type ProbeCounts, probeCount, type ProbeLayout } from '@/modules/game/lib/probes';

/**
 * A grid of light probes in a game's scene (phase 9 of the rendering plan, `lib/probes.ts`):
 * three.js's own `LightProbeGridWebGL`, which today's renderer reads in the shaders of its classic
 * lit materials (standard, physical: every level's, prop's, character's, enemy's and drone's, and
 * the copies drawn of a shape). No shader of ours: three.js adds a probe's light to what the
 * surroundings and the sky's light give, where a surface is in the grid's box.
 *
 * What does not read it: a material drawn as nodes (`engine/nodes.ts`), lit by three.js's node
 * lighting, which is given the scene's lights but never a grid: on today's renderer that is the
 * pieces of a cut, their faces and their rims. And whatever is unlit.
 *
 * **In the scene from the first frame, dark until baked.** three.js makes another program of
 * every material for a scene with a grid. With the grid there from the start, holding a picture
 * of one dark pixel, every program a game makes is made once, with it; the bake then only gives
 * it its light. It is the level's light, so it stands in the level's own group beside the sun and
 * the sky's light, never among what the views put in the scene (whose lights a frame counts as
 * thrown: `sceneCounts`). Baked once the level and its props are in (`Stage`), from the level
 * alone: who is in the scene besides is hidden while it is drawn round every probe. Nothing moves
 * the level, so a game bakes it once; the editor bakes it again when it changes the light it was
 * baked from (`bakedAlike`, `lib/probes.ts`).
 */

/** How the light round each probe is drawn: three.js's own defaults, no bounce of its own. */
const BAKE = { cubemapSize: 8, near: 0.1, far: 100, bounces: 0 } as const;

/**
 * Whether `renderer` can hold the light of a grid of `counts` probes: it is drawn into pictures of
 * 32-bit floats, read smoothly between probes, and three.js's addon draws every probe's light
 * into one picture a probe a row, so no grid has more probes than the device's largest picture
 * is tall (16,384 on the machine it was measured on; a grid of more bakes black). A device that
 * cannot draws the game with none.
 */
export function holdsProbes(renderer: THREE.WebGLRenderer, counts: ProbeCounts): boolean {
  return (
    renderer.extensions.has('EXT_color_buffer_float') &&
    renderer.extensions.has('OES_texture_float_linear') &&
    probeCount(counts) <= renderer.capabilities.maxTextureSize
  );
}

/** A grid of light probes in a scene. */
export interface Probes {
  /** Probes along each way. */
  readonly counts: ProbeCounts;
  /**
   * Draw the level round every probe at `share` of its light (the look's `bounce`), from its own
   * group alone (`litForBake`), and keep the light each sees. Each time it is asked: a game asks
   * once its props are in, the editor again when it changes the light the grid was baked from.
   * The milliseconds it took.
   */
  bake(share: number): number;
  /** The milliseconds the last bake took, or `null` while none has been made. */
  baked(): number | null;
  /** What the grid's light is held in on the graphics card once baked (`engine/census.ts`). */
  targets(): THREE.RenderTarget[];
  /** Take the grid out of the scene and let go of what it holds. Safe to call twice. */
  dispose(): void;
}

export interface CreateProbesParams {
  renderer: THREE.WebGLRenderer;
  /** The scene the probes see the level in. */
  scene: THREE.Scene;
  /** Where in it the grid stands: the level's own group. */
  level: THREE.Object3D;
  layout: ProbeLayout;
}

export interface LitForBakeParams {
  scene: THREE.Scene;
  /** The level's own group, the one thing the probes see. */
  level: THREE.Object3D;
  /** The share of the level's light the probes see, from 0 (none) to 1 (as it is drawn). */
  share: number;
}

/** What puts a scene back as it was. */
type Restore = () => void;

/**
 * Light `scene` as the probes are to see it, until what this gives back is called. Only the level
 * shows: who stands in it, what flies and what is shown over it are hidden. The lights a game
 * throws (the pool's, in the scene beside the level) are made dark, not hidden, which would make
 * other programs: a game can be played while its props come in, and a blast lit as it bakes would
 * light the shade for the rest of it. And the level's light is at `share` of its strength: its own
 * lights (the sun, the sky's), the surroundings, the sky's colour behind it and the fog's. Light
 * adds up, so the grid then holds that share of the light the level reflects, and nothing is drawn
 * otherwise.
 */
export function litForBake({ scene, level, share }: LitForBakeParams): Restore {
  const hidden = scene.children.filter(
    (child) => child !== level && child.visible && !(child as THREE.Light).isLight,
  );
  const thrown = scene.children.filter(
    (child): child is THREE.Light => (child as THREE.Light).isLight === true,
  );
  const own: THREE.Light[] = [];
  level.traverse((object) => {
    const light = object as THREE.Light & { isLightProbeGrid?: boolean };
    if (light.isLight && !light.isLightProbeGrid) {
      own.push(light);
    }
  });
  const lights = [...thrown, ...own];
  const strengths = lights.map(({ intensity }) => intensity);
  const background = (scene.background as THREE.Color | null)?.isColor
    ? (scene.background as THREE.Color)
    : null;
  const backgroundWas = background?.clone() ?? null;
  const fogWas = scene.fog?.color.clone() ?? null;
  const environmentWas = scene.environmentIntensity;

  for (const child of hidden) {
    child.visible = false;
  }
  for (const light of thrown) {
    light.intensity = 0;
  }
  for (const light of own) {
    light.intensity *= share;
  }
  background?.multiplyScalar(share);
  scene.fog?.color.multiplyScalar(share);
  scene.environmentIntensity *= share;

  return () => {
    for (const child of hidden) {
      child.visible = true;
    }
    lights.forEach((light, at) => {
      light.intensity = strengths[at];
    });
    if (background && backgroundWas) {
      background.copy(backgroundWas);
    }
    if (fogWas) {
      scene.fog?.color.copy(fogWas);
    }
    scene.environmentIntensity = environmentWas;
  };
}

/** What a bake drew into and with that is not the grid's own: three.js's addon keeps it. */
interface BakeMade {
  targets: Set<THREE.RenderTarget>;
  materials: Set<THREE.Material>;
  geometries: Set<THREE.BufferGeometry>;
  textures: Set<THREE.Texture>;
}

/** The renderer's two calls a bake goes through, as a bake is watched through them. */
type SetTarget = THREE.WebGLRenderer['setRenderTarget'];
type Render = THREE.WebGLRenderer['render'];

/**
 * A picture of one dark pixel, the grid's until it is baked: what keeps every program made before
 * the bake the one drawn after it.
 */
function darkPicture(): THREE.Data3DTexture {
  const picture = new THREE.Data3DTexture(new Uint16Array(4), 1, 1, 1);
  picture.type = THREE.HalfFloatType;
  picture.minFilter = THREE.LinearFilter;
  picture.magFilter = THREE.LinearFilter;
  picture.needsUpdate = true;

  return picture;
}

/**
 * Put a grid of light probes laid out as `layout` into `scene`, dark until it is baked. For
 * today's renderer (`holdsProbes` says whether the device can hold it); three.js's new one has a
 * grid of its own, which is not built.
 */
export function createProbes({ renderer, scene, level, layout }: CreateProbesParams): Probes {
  const { center, size, counts } = layout;
  const grid = new LightProbeGridWebGL(size.x, size.y, size.z, counts.x, counts.y, counts.z);
  grid.position.set(center.x, center.y, center.z);
  grid.updateBoundingBox();
  const dark = darkPicture();
  grid.texture = dark;
  level.add(grid);

  let baked: number | null = null;
  let own: THREE.RenderTarget | null = null;
  let disposed = false;

  /**
   * Watch what a bake draws into and with, through `renderer`'s own two calls, until `stop`:
   * three.js's addon makes them the first time and keeps them in its own module for the next bake,
   * so nothing else would ever let go of them. Changes nothing drawn.
   */
  function watch(made: BakeMade): () => void {
    const before = renderer.getRenderTarget();
    const setTarget: SetTarget = renderer.setRenderTarget;
    const render: Render = renderer.render;

    renderer.setRenderTarget = function (target, ...rest) {
      if (target && target !== before) {
        made.targets.add(target as THREE.RenderTarget);
      }
      return setTarget.call(this, target, ...rest);
    };
    renderer.render = function (drawn, camera) {
      if (drawn === scene) {
        // What the grid is drawn with while its light is drawn: a black picture of the addon's.
        if (grid.texture && grid.texture !== dark) {
          made.textures.add(grid.texture);
        }
      } else {
        // The addon's square, drawn with its own materials.
        drawn.traverse((object) => {
          const { geometry, material } = object as Partial<THREE.Mesh>;
          if (geometry) {
            made.geometries.add(geometry);
          }
          for (const each of [material ?? []].flat()) {
            made.materials.add(each);
          }
        });
      }
      return render.call(this, drawn, camera);
    };

    return () => {
      renderer.setRenderTarget = setTarget;
      renderer.render = render;
    };
  }

  return {
    counts: { ...counts },

    bake(share) {
      if (disposed) {
        return baked ?? 0;
      }
      const restore = litForBake({ scene, level, share });
      const made: BakeMade = {
        targets: new Set(),
        materials: new Set(),
        geometries: new Set(),
        textures: new Set(),
      };
      const stop = watch(made);
      const started = performance.now();
      try {
        grid.bake(renderer, scene, BAKE);
      } finally {
        stop();
        restore();
      }
      baked = performance.now() - started;

      // The grid's light is kept in its own target, the same one bake after bake; whatever else
      // the bake drew into or with is let go of now (three.js makes it again for the next).
      own = [...made.targets].find((target) => target.texture === grid.texture) ?? own;
      for (const target of made.targets) {
        if (target !== own) {
          target.dispose();
        }
      }
      for (const material of made.materials) {
        material.dispose();
      }
      for (const geometry of made.geometries) {
        geometry.dispose();
      }
      for (const texture of made.textures) {
        if (texture !== grid.texture) {
          texture.dispose();
        }
      }
      dark.dispose();

      return baked;
    },

    baked: () => baked,
    targets: () => (own && !disposed ? [own] : []),

    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      grid.removeFromParent();
      grid.dispose();
      dark.dispose();
      own = null;
    },
  };
}
