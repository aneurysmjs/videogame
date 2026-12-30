import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createProbes, holdsProbes } from '@/modules/game/engine/probes';
import { probeLayout } from '@/modules/game/lib/probes';

/** What the fake renderer saw while it drew. */
interface Drawn {
  /** Each time the game's scene was drawn: the names of its children that showed. */
  shown: string[][];
  /** Each time the game's scene was drawn: every light's name and strength. */
  lit: string[][];
  /** Each time the game's scene was drawn: the sky's colour, the fog's and the surroundings' strength. */
  around: string[];
  /** Every target it was asked to draw into. */
  targets: Set<THREE.RenderTarget>;
  /** Every material it drew the addon's square with. */
  materials: Set<THREE.Material>;
  /** What was let go of. */
  disposed: Set<object>;
}

/** The fake, and what it saw. */
interface FakeRenderer {
  renderer: THREE.WebGLRenderer;
  drawn: Drawn;
}

/**
 * A renderer that draws nothing and remembers what it was asked to: what three.js's grid calls
 * as it bakes, and nothing more. `extensions` are the ones the device has.
 */
function fakeRenderer(
  scene: THREE.Scene,
  extensions: string[] = [],
  tallest = 16384,
): FakeRenderer {
  const drawn: Drawn = {
    shown: [],
    lit: [],
    around: [],
    targets: new Set(),
    materials: new Set(),
    disposed: new Set(),
  };
  const watch = (thing: THREE.EventDispatcher<{ dispose: object }>) =>
    thing.addEventListener('dispose', () => drawn.disposed.add(thing));
  let current: THREE.RenderTarget | null = null;
  const renderer = {
    isWebGLRenderer: false,
    reversedDepthBuffer: false,
    coordinateSystem: THREE.WebGLCoordinateSystem,
    autoClear: true,
    xr: { enabled: false },
    shadowMap: { autoUpdate: true, needsUpdate: false },
    extensions: { has: (name: string) => extensions.includes(name) },
    capabilities: { maxTextureSize: tallest },
    getRenderTarget: () => current,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget(target: THREE.RenderTarget | null) {
      if (target && !drawn.targets.has(target)) {
        drawn.targets.add(target);
        watch(target);
      }
      current = target;
    },
    render(drawnScene: THREE.Scene) {
      if (drawnScene === scene) {
        drawn.shown.push(scene.children.filter((child) => child.visible).map(({ name }) => name));
        const lit: string[] = [];
        scene.traverse((object) => {
          const { isLight, name, intensity } = object as THREE.Light;
          if (isLight && !(object as { isLightProbeGrid?: boolean }).isLightProbeGrid) {
            lit.push(`${name} ${intensity}`);
          }
        });
        drawn.lit.push(lit);
        const colour = (of: THREE.Color) => of.toArray().map((part) => part.toFixed(3));
        drawn.around.push(
          [
            ...colour(scene.background as THREE.Color),
            ...colour((scene.fog as THREE.Fog).color),
            scene.environmentIntensity.toFixed(3),
          ].join(' '),
        );
        return;
      }
      drawnScene.traverse((object) => {
        const { material } = object as THREE.Mesh;
        for (const each of [material ?? []].flat()) {
          if (!drawn.materials.has(each)) {
            drawn.materials.add(each);
            watch(each);
          }
        }
      });
    },
    clearDepth() {},
    initRenderTarget() {},
    copyTextureToTexture() {},
  };

  return { renderer: renderer as unknown as THREE.WebGLRenderer, drawn };
}

/**
 * A scene as a game's is: the level with its sun, someone standing in it, and a light of the
 * game's pool, lit (a blast's); a sky's colour behind, fog, and surroundings that light.
 */
function gameScene(): THREE.Scene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0.4, 0.6, 0.8);
  scene.fog = new THREE.Fog(new THREE.Color(0.8, 0.6, 0.4), 30, 70);
  scene.environmentIntensity = 0.3;
  const world = new THREE.Group();
  world.name = 'world';
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.name = 'sun';
  world.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()), sun);
  const someone = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  someone.name = 'someone';
  const blast = new THREE.PointLight(0xffaa66, 30);
  blast.name = 'blast';
  scene.add(world, someone, blast);

  return scene;
}

/** The level's own group in a scene of `gameScene`. */
function levelOf(scene: THREE.Scene): THREE.Object3D {
  return scene.getObjectByName('world') as THREE.Object3D;
}

/** The grid in a scene, wherever it stands. */
function gridIn(scene: THREE.Scene): (THREE.Object3D & { texture: THREE.Data3DTexture }) | null {
  let found: THREE.Object3D | null = null;
  scene.traverse((object) => {
    if ((object as { isLightProbeGrid?: boolean }).isLightProbeGrid) {
      found = object;
    }
  });

  return found;
}

/** A small grid over a small level: 2 x 1 x 2 probes. */
const LAYOUT = probeLayout({ halfExtent: 2, tallest: 0, grid: { spacing: 2, rise: 6 } });

describe('createProbes', () => {
  it('puts the grid in the level’s group from the first frame, dark until it is baked', () => {
    const scene = gameScene();
    const { renderer } = fakeRenderer(scene);
    const probes = createProbes({ renderer, scene, level: levelOf(scene), layout: LAYOUT });

    const grid = gridIn(scene)!;

    expect(probes.counts).toEqual({ x: 2, y: 1, z: 2 });
    // The level's light, beside its sun: not among what a frame counts as lights thrown.
    expect(grid.parent).toBe(levelOf(scene));
    // One dark pixel: every program made before the bake is the one drawn after it.
    expect(grid.texture.isData3DTexture).toBe(true);
    expect([grid.texture.image.width, grid.texture.image.height, grid.texture.image.depth]).toEqual(
      [1, 1, 1],
    );
    expect(probes.baked()).toBeNull();
    expect(probes.targets()).toEqual([]);
  });

  it('bakes from the level alone: who is in it is hidden while it is drawn, and shown after', () => {
    const scene = gameScene();
    const { renderer, drawn } = fakeRenderer(scene);
    const probes = createProbes({ renderer, scene, level: levelOf(scene), layout: LAYOUT });
    const { render, setRenderTarget } = renderer;

    probes.bake(1);

    // Six faces round each of the four probes.
    expect(drawn.shown).toHaveLength(24);
    for (const shown of drawn.shown) {
      expect(shown).toEqual(['world', 'blast']);
    }
    expect(scene.children.every((child) => child.visible)).toBe(true);
    // The renderer is as it was.
    expect(renderer.render).toBe(render);
    expect(renderer.setRenderTarget).toBe(setRenderTarget);
    expect(probes.baked()).toBeGreaterThanOrEqual(0);
  });

  it('bakes with the lights a game throws dark and the level’s light at its share, and gives them back after', () => {
    const scene = gameScene();
    const { renderer, drawn } = fakeRenderer(scene);
    const probes = createProbes({ renderer, scene, level: levelOf(scene), layout: LAYOUT });

    probes.bake(0.25);

    expect(drawn.lit).toHaveLength(24);
    for (const lit of drawn.lit) {
      // A blast lit as the level is baked would light its shade for the rest of the game.
      expect(lit).toEqual(['sun 0.5', 'blast 0']);
    }
    // The sky's colour, the fog's and the surroundings at a quarter: light adds up.
    for (const around of drawn.around) {
      expect(around).toBe('0.100 0.150 0.200 0.200 0.150 0.100 0.075');
    }
    expect((scene.getObjectByName('blast') as THREE.PointLight).intensity).toBe(30);
    expect((scene.getObjectByName('sun') as THREE.DirectionalLight).intensity).toBe(2);
    expect((scene.background as THREE.Color).toArray()).toEqual([0.4, 0.6, 0.8]);
    expect((scene.fog as THREE.Fog).color.toArray()).toEqual([0.8, 0.6, 0.4]);
    expect(scene.environmentIntensity).toBe(0.3);
  });

  it('keeps its light in a target of its own, and lets go of whatever else the bake drew into or with', () => {
    const scene = gameScene();
    const { renderer, drawn } = fakeRenderer(scene);
    const probes = createProbes({ renderer, scene, level: levelOf(scene), layout: LAYOUT });

    probes.bake(1);

    const [own, ...others] = probes.targets();
    expect(others).toEqual([]);
    expect(own).toBeInstanceOf(THREE.WebGL3DRenderTarget);
    // Seven volumes of the grid's depth, with a slice more at either end of each.
    expect([own.width, own.height, own.depth]).toEqual([2, 1, 7 * (2 + 2)]);
    expect(drawn.disposed.has(own)).toBe(false);
    expect(drawn.targets.size).toBeGreaterThan(1);
    for (const target of drawn.targets) {
      if (target !== own) {
        expect(drawn.disposed.has(target)).toBe(true);
      }
    }
    expect(drawn.materials.size).toBeGreaterThan(0);
    for (const material of drawn.materials) {
      expect(drawn.disposed.has(material)).toBe(true);
    }
  });

  it('bakes again when asked, into the same target, at the share asked', () => {
    const scene = gameScene();
    const { renderer, drawn } = fakeRenderer(scene);
    const probes = createProbes({ renderer, scene, level: levelOf(scene), layout: LAYOUT });
    probes.bake(1);
    const [own] = probes.targets();
    const times = drawn.shown.length;

    const took = probes.bake(0.5);

    expect(drawn.shown).toHaveLength(2 * times);
    expect(drawn.lit.at(-1)).toEqual(['sun 1', 'blast 0']);
    expect(probes.targets()).toEqual([own]);
    expect(drawn.disposed.has(own)).toBe(false);
    expect(probes.baked()).toBe(took);
  });

  it('takes the grid out of the scene and lets go of its light, safely twice', () => {
    const scene = gameScene();
    const { renderer, drawn } = fakeRenderer(scene);
    const probes = createProbes({ renderer, scene, level: levelOf(scene), layout: LAYOUT });
    probes.bake(1);
    const [own] = probes.targets();

    probes.dispose();
    probes.dispose();

    expect(gridIn(scene)).toBeNull();
    expect(drawn.disposed.has(own)).toBe(true);
    expect(probes.targets()).toEqual([]);
  });

  it('bakes nothing once it has been let go of', () => {
    const scene = gameScene();
    const { renderer, drawn } = fakeRenderer(scene);
    const probes = createProbes({ renderer, scene, level: levelOf(scene), layout: LAYOUT });

    probes.dispose();
    probes.bake(1);

    expect(drawn.shown).toEqual([]);
    expect(probes.baked()).toBeNull();
  });
});

describe('holdsProbes', () => {
  const both = ['EXT_color_buffer_float', 'OES_texture_float_linear'];
  /** The yard's grid at 2 m. */
  const yard = { x: 30, y: 5, z: 30 };

  it('holds where the device draws into floats and reads them smoothly, not otherwise', () => {
    const scene = new THREE.Scene();

    expect(holdsProbes(fakeRenderer(scene, both).renderer, yard)).toBe(true);
    expect(holdsProbes(fakeRenderer(scene, both.slice(0, 1)).renderer, yard)).toBe(false);
    expect(holdsProbes(fakeRenderer(scene, both.slice(1)).renderer, yard)).toBe(false);
  });

  it('holds no grid of more probes than the device’s largest picture is tall', () => {
    const scene = new THREE.Scene();

    // 4,500 probes.
    expect(holdsProbes(fakeRenderer(scene, both, 4500).renderer, yard)).toBe(true);
    expect(holdsProbes(fakeRenderer(scene, both, 4096).renderer, yard)).toBe(false);
    // The yard at 1 m: 36,000 probes, more than 16,384.
    expect(holdsProbes(fakeRenderer(scene, both).renderer, { x: 60, y: 10, z: 60 })).toBe(false);
  });
});
