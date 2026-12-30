import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { holdFades, keepFades, letFade, showOpacity } from '@/modules/game/engine/fade';
import { isStandIn } from '@/modules/game/engine/standIn';

/** The renderer has drawn `mesh`: what it calls on every mesh once it has. */
function drawn(mesh: THREE.Mesh) {
  (mesh.onAfterRender as () => void)();
}

/** three.js's new renderer, as a hook is handed it: its own mark of itself. */
const NEW_RENDERER = { isWebGPURenderer: true };

/** Today's renderer, as a hook is handed it. */
const TODAYS = { isWebGLRenderer: true };

/** `renderer` is about to draw `mesh` into the frame: what it calls on every mesh first. */
function drawing(mesh: THREE.Mesh, renderer: object) {
  (mesh.onBeforeRender as (renderer: object) => void)(renderer);
}

/** `renderer` draws `mesh` into the shadows: the hooks before and after, and what it saw between. */
function shadowDrawn(mesh: THREE.Mesh, renderer: object): boolean[] {
  (mesh.onBeforeShadow as (renderer: object) => void)(renderer);
  const seen = [mesh.material].flat().map((material) => material.transparent);
  (mesh.onAfterShadow as (renderer: object) => void)(renderer);

  return seen;
}

/** The stand-ins the scene of `mesh` holds. */
function standInsOf(scene: THREE.Scene): THREE.Mesh[] {
  return scene.children.filter((child): child is THREE.Mesh => isStandIn(child));
}

/** A mesh made to fade, in a scene. */
function fadingInScene(material: THREE.Material = new THREE.MeshStandardMaterial()) {
  const made = fading(material);
  const scene = new THREE.Scene();
  scene.add(made.mesh);

  return { ...made, scene };
}

/** A mesh made to fade, and its material: double-sided, as the characters' are. */
function fading(material: THREE.Material = new THREE.MeshStandardMaterial()) {
  material.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  letFade(mesh);

  return { mesh, material };
}

describe('letFade', () => {
  it('draws a body see-through for its first frame, and as solid from then on', () => {
    const { mesh, material } = fading();

    expect(material.transparent).toBe(true);
    showOpacity(material, 1);
    expect(material.transparent).toBe(true);

    drawn(mesh);

    expect(material.transparent).toBe(false);
    expect(material.opacity).toBe(1);
    expect(material.depthWrite).toBe(true);
  });

  it('leaves a body that is fading at its first frame see-through', () => {
    const { mesh, material } = fading();
    showOpacity(material, 0.3);

    drawn(mesh);

    expect(material.transparent).toBe(true);
    expect(material.opacity).toBe(0.3);
  });

  it('notes the first draw once, then leaves the mesh as three.js has it', () => {
    const { mesh } = fading();

    drawn(mesh);

    expect(mesh.onAfterRender).toBe(THREE.Object3D.prototype.onAfterRender);
  });

  it('gives a copy a first frame of its own: one not drawn yet is still see-through', () => {
    const { mesh, material } = fading();
    drawn(mesh);
    const copy = fading(material.clone());

    showOpacity(copy.material, 1);
    expect(material.transparent).toBe(false);
    expect(copy.material.transparent).toBe(true);

    drawn(copy.mesh);
    expect(copy.material.transparent).toBe(false);
  });

  it('never draws glass as solid, nor a copy of it', () => {
    const { mesh, material } = fading(new THREE.MeshStandardMaterial({ transparent: true }));
    drawn(mesh);
    showOpacity(material, 1);

    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(true);

    const copy = fading(material.clone());
    drawn(copy.mesh);
    showOpacity(copy.material, 1);

    expect(copy.material.transparent).toBe(true);
  });

  it('makes a mesh of several materials fade, each of them', () => {
    const materials = [new THREE.MeshStandardMaterial(), new THREE.MeshBasicMaterial()];
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), materials);
    letFade(mesh);
    expect(materials.map(({ transparent }) => transparent)).toEqual([true, true]);

    drawn(mesh);

    expect(materials.map(({ transparent }) => transparent)).toEqual([false, false]);
  });
});

describe('showOpacity', () => {
  it('draws a faded body see-through, and leaves what is behind it in the depth buffer', () => {
    const { mesh, material } = fading();
    drawn(mesh);

    showOpacity(material, 0.4);

    expect(material.transparent).toBe(true);
    expect(material.opacity).toBe(0.4);
    expect(material.depthWrite).toBe(false);

    showOpacity(material, 1);
    expect(material.transparent).toBe(false);
    expect(material.depthWrite).toBe(true);
  });

  it('asks for the other program once, as it changes, and not every frame', () => {
    const { mesh, material } = fading();
    const before = material.version;
    drawn(mesh);
    const solid = material.version;

    showOpacity(material, 1);
    showOpacity(material, 1);

    expect(solid).toBe(before + 1);
    expect(material.version).toBe(solid);

    showOpacity(material, 0.5);
    showOpacity(material, 0.4);
    expect(material.version).toBe(solid + 1);
  });

  it('leaves a material that was never made to fade as it is drawn', () => {
    const material = new THREE.MeshStandardMaterial({ transparent: true });

    showOpacity(material, 1);

    expect(material.transparent).toBe(true);
    expect(material.opacity).toBe(1);
  });
});

describe('a body that fades, on three.js’s new renderer', () => {
  it('is drawn as it is from its first frame, with a stand-in drawn solid and one see-through', () => {
    const { mesh, material, scene } = fadingInScene();

    drawing(mesh, NEW_RENDERER);

    // No first frame see-through: three.js would keep nothing of it.
    expect(material.transparent).toBe(false);
    expect(material.depthWrite).toBe(true);
    const held = standInsOf(scene).map((standIn) => standIn.material as THREE.Material);
    expect(held.map(({ transparent, depthWrite }) => ({ transparent, depthWrite }))).toEqual([
      { transparent: false, depthWrite: true },
      { transparent: true, depthWrite: false },
    ]);
    // Copies, the same in all that makes a pipeline but how solid they are.
    for (const copy of held) {
      expect(copy).not.toBe(material);
      expect(copy.side).toBe(THREE.DoubleSide);
      expect(copy.type).toBe(material.type);
    }
  });

  it('is left to its first frame see-through by today’s renderer, with no stand-in', () => {
    const { mesh, material, scene } = fadingInScene();

    drawing(mesh, TODAYS);

    expect(material.transparent).toBe(true);
    expect(standInsOf(scene)).toEqual([]);

    drawn(mesh);
    expect(material.transparent).toBe(false);
    expect(standInsOf(scene)).toEqual([]);
  });

  it('asks which renderer draws it once, then leaves the mesh’s hooks as three.js has them', () => {
    const { mesh } = fadingInScene();

    drawing(mesh, TODAYS);

    expect(mesh.onBeforeRender).toBe(THREE.Object3D.prototype.onBeforeRender);
    expect(mesh.onBeforeShadow).toBe(THREE.Object3D.prototype.onBeforeShadow);
  });

  it('keeps a hook something else gave the mesh since', () => {
    const { mesh } = fadingInScene();
    const others = () => undefined;
    mesh.onBeforeRender = others;

    shadowDrawn(mesh, TODAYS);

    expect(mesh.onBeforeRender).toBe(others);
  });

  it('is held from its first shadow too, drawn there as solid at once', () => {
    const { mesh, material, scene } = fadingInScene();

    // The shadows are drawn before the frame: the first hook to hear of the renderer.
    expect(shadowDrawn(mesh, NEW_RENDERER)).toEqual([false]);

    expect(standInsOf(scene)).toHaveLength(2);
    expect(material.transparent).toBe(false);
  });

  it('casts its shadow as solid however faded it is, and is see-through again after', () => {
    const { mesh, material } = fadingInScene();
    drawing(mesh, NEW_RENDERER);
    showOpacity(material, 0.4);
    expect(material.transparent).toBe(true);
    const version = material.version;

    expect(shadowDrawn(mesh, NEW_RENDERER)).toEqual([false]);

    expect(material.transparent).toBe(true);
    expect(material.opacity).toBe(0.4);
    // Nothing told three.js the material changed: no program or pipeline is looked for again.
    expect(material.version).toBe(version);
  });

  it('leaves a solid body’s shadow, and its material, as they are', () => {
    const { mesh, material } = fadingInScene();
    drawing(mesh, NEW_RENDERER);

    expect(shadowDrawn(mesh, NEW_RENDERER)).toEqual([false]);

    expect(material.transparent).toBe(false);
  });

  it('holds glass as see-through both ways: it is never drawn solid', () => {
    const { mesh, scene } = fadingInScene(new THREE.MeshStandardMaterial({ transparent: true }));

    drawing(mesh, NEW_RENDERER);

    const held = standInsOf(scene).map((standIn) => standIn.material as THREE.Material);
    expect(held.map(({ transparent, depthWrite }) => ({ transparent, depthWrite }))).toEqual([
      { transparent: true, depthWrite: true },
      { transparent: true, depthWrite: false },
    ]);
  });

  it('holds each of a mesh’s several materials, both ways', () => {
    const materials = [new THREE.MeshStandardMaterial(), new THREE.MeshBasicMaterial()];
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), materials);
    const scene = new THREE.Scene();
    scene.add(mesh);
    letFade(mesh);

    drawing(mesh, NEW_RENDERER);

    const held = standInsOf(scene).map((standIn) => standIn.material as THREE.Material[]);
    expect(held.map((copies) => copies.map(({ type }) => type))).toEqual([
      ['MeshStandardMaterial', 'MeshBasicMaterial'],
      ['MeshStandardMaterial', 'MeshBasicMaterial'],
    ]);
    expect(held.map((copies) => copies.map(({ transparent }) => transparent))).toEqual([
      [false, false],
      [true, true],
    ]);
  });
});

describe('holdFades', () => {
  it('does nothing for a mesh that was not made to fade, and says so', () => {
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    scene.add(mesh, new THREE.Group());

    expect(holdFades(mesh)).toBe(false);
    expect(holdFades(scene.children[1])).toBe(false);
    expect(standInsOf(scene)).toEqual([]);
    expect(mesh.onBeforeShadow).toBe(THREE.Object3D.prototype.onBeforeShadow);
  });

  it('holds a body before it is ever drawn: one that comes into the scene hidden', () => {
    const { mesh, material, scene } = fadingInScene();
    mesh.visible = false;

    expect(holdFades(mesh)).toBe(true);

    expect(standInsOf(scene)).toHaveLength(2);
    expect(material.transparent).toBe(false);
    // Its first draw has nothing left to do.
    expect(mesh.onBeforeRender).toBe(THREE.Object3D.prototype.onBeforeRender);
    expect(mesh.onAfterRender).toBe(THREE.Object3D.prototype.onAfterRender);
  });

  it('makes a body’s stand-ins once, however often it is asked', () => {
    const { mesh, scene } = fadingInScene();

    holdFades(mesh);
    holdFades(mesh);
    drawing(mesh, NEW_RENDERER);

    expect(standInsOf(scene)).toHaveLength(2);
  });

  it('holds a material the mesh was given since', () => {
    const { mesh, scene } = fadingInScene();
    holdFades(mesh);
    const other = new THREE.MeshStandardMaterial();
    mesh.material = other;
    letFade(mesh);

    expect(holdFades(mesh)).toBe(true);

    expect(standInsOf(scene)).toHaveLength(4);
  });
});

describe('keepFades', () => {
  /** A model's body as its copies are made from it: in no scene, its materials not made to fade. */
  function model(material: THREE.Material | THREE.Material[] = new THREE.MeshStandardMaterial()) {
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
    const body = new THREE.Group().add(new THREE.Group().add(mesh));

    return { scene, body, mesh };
  }

  /** The stand-ins a scene holds. */
  function keptIn(scene: THREE.Scene): THREE.Mesh[] {
    return scene.children.filter((child): child is THREE.Mesh => isStandIn(child));
  }

  it('keeps each mesh of a model both ways, solid and see-through, with copies of its materials', () => {
    const lights = new THREE.Texture();
    const material = new THREE.MeshStandardMaterial({ lightMap: lights });
    const { scene, body, mesh } = model(material);

    keepFades({ body, scene });

    const [solid, faded] = keptIn(scene).map(
      (standIn) => standIn.material as THREE.MeshStandardMaterial,
    );
    expect(keptIn(scene)).toHaveLength(2);
    expect([solid.transparent, solid.depthWrite]).toEqual([false, true]);
    expect([faded.transparent, faded.depthWrite]).toEqual([true, false]);
    // Copies, drawn as the body is: the model's own material is left as it came.
    expect(solid).not.toBe(material);
    expect(faded).not.toBe(material);
    expect([solid.lightMap, faded.lightMap]).toEqual([lights, lights]);
    expect(material.transparent).toBe(false);
    expect(material.userData.fades).toBeUndefined();
    expect(body.parent).toBeNull();
    expect(mesh.parent?.parent).toBe(body);
  });

  it('keeps glass see-through both ways: it is never drawn solid', () => {
    const { scene, body } = model(new THREE.MeshStandardMaterial({ transparent: true }));

    keepFades({ body, scene });

    expect(
      keptIn(scene).map((standIn) => (standIn.material as THREE.Material).transparent),
    ).toEqual([true, true]);
  });

  it('keeps every mesh of a body, and every material of each', () => {
    const { scene, body } = model([
      new THREE.MeshStandardMaterial(),
      new THREE.MeshStandardMaterial(),
    ]);
    body.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));

    keepFades({ body, scene });

    expect(keptIn(scene).map((standIn) => [standIn.material].flat().length)).toEqual([2, 2, 1, 1]);
  });

  it('lets go of them all when told, and of their materials', () => {
    const { scene, body } = model();
    const letGo = keepFades({ body, scene });
    let disposed = 0;
    for (const standIn of keptIn(scene)) {
      (standIn.material as THREE.Material).addEventListener('dispose', () => {
        disposed += 1;
      });
    }

    letGo();

    expect(keptIn(scene)).toHaveLength(0);
    expect(disposed).toBe(2);
  });
});
