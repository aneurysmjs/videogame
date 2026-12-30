import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { holdLooks, isStandIn, keepLooks } from '@/modules/game/engine/standIn';

/** A mesh in a scene, under a group: where a weapon's flash or an enemy's part is. */
function inScene(material: THREE.Material | THREE.Material[] = new THREE.MeshBasicMaterial()) {
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  group.add(mesh);
  scene.add(group);

  return { scene, group, mesh };
}

/** The stand-ins a scene holds. */
function standInsOf(scene: THREE.Scene): THREE.Mesh[] {
  return scene.children.filter((child): child is THREE.Mesh => isStandIn(child));
}

/** The renderer has drawn `object`: what it calls on everything once it has. */
function drawn(object: THREE.Object3D) {
  (object.onAfterRender as () => void)();
}

describe('holdLooks', () => {
  it('puts a stand-in for each look at the scene’s root: the mesh’s geometry, the look’s materials', () => {
    const { scene, mesh } = inScene();
    const solid = new THREE.MeshBasicMaterial();
    const faded = new THREE.MeshBasicMaterial({ transparent: true });

    holdLooks({ mesh, looks: [[solid], [faded]] });

    const made = standInsOf(scene);
    expect(made).toHaveLength(2);
    expect(made.map((standIn) => standIn.material)).toEqual([solid, faded]);
    for (const standIn of made) {
      expect(standIn.geometry).toBe(mesh.geometry);
      expect(standIn.parent).toBe(scene);
    }
    expect(isStandIn(mesh)).toBe(false);
  });

  it('draws one once, out of every view and never left out of a frame, then hides it', () => {
    const { scene, mesh } = inScene();
    mesh.visible = false;
    holdLooks({ mesh, looks: [[new THREE.MeshBasicMaterial()]] });
    const [standIn] = standInsOf(scene);

    expect(standIn.visible).toBe(true);
    expect(standIn.frustumCulled).toBe(false);
    expect(standIn.position.y).toBeLessThan(-1000);

    drawn(standIn);

    expect(standIn.visible).toBe(false);
    expect(standIn.onAfterRender).toBe(THREE.Object3D.prototype.onAfterRender);
    // Still there: what was made for it is held for as long as it is.
    expect(standIn.parent).toBe(scene);
  });

  it('is hit by no ray: nothing aims at it, nothing cuts it', () => {
    const { scene, mesh } = inScene();
    holdLooks({ mesh, looks: [[new THREE.MeshBasicMaterial()]] });
    const [standIn] = standInsOf(scene);
    const ray = new THREE.Raycaster(
      new THREE.Vector3(0, standIn.position.y, 5),
      new THREE.Vector3(0, 0, -1),
    );
    scene.updateMatrixWorld(true);

    expect(ray.intersectObject(standIn)).toEqual([]);
  });

  it('keeps a mesh of several materials as several, one look a list of them', () => {
    const own = [new THREE.MeshBasicMaterial(), new THREE.MeshStandardMaterial()];
    const { scene, mesh } = inScene(own);
    const copies = own.map((material) => material.clone());

    holdLooks({ mesh, looks: [copies] });

    expect(standInsOf(scene)[0].material).toEqual(copies);
  });

  it('faces the way the mesh does: mirrored for a mesh drawn mirrored', () => {
    const { scene, group, mesh } = inScene();
    group.scale.set(-1, 1, 1);
    scene.updateMatrixWorld(true);

    holdLooks({ mesh, looks: [[new THREE.MeshBasicMaterial()]] });

    expect(standInsOf(scene)[0].scale.x).toBe(-1);

    const other = inScene();
    other.scene.updateMatrixWorld(true);
    holdLooks({ mesh: other.mesh, looks: [[new THREE.MeshBasicMaterial()]] });

    expect(standInsOf(other.scene)[0].scale.x).toBe(1);
  });

  it('casts a shadow only when told the mesh does', () => {
    const { scene, mesh } = inScene();

    holdLooks({ mesh, looks: [[new THREE.MeshBasicMaterial()]] });
    holdLooks({ mesh, looks: [[new THREE.MeshBasicMaterial()]], castShadow: true });

    expect(standInsOf(scene).map((standIn) => standIn.castShadow)).toEqual([false, true]);
  });

  it('places a skinned mesh’s by its own matrix, sharing the mesh’s bones', () => {
    const scene = new THREE.Scene();
    const bone = new THREE.Bone();
    const mesh = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    mesh.add(bone);
    mesh.bind(new THREE.Skeleton([bone]));
    scene.add(mesh);

    holdLooks({ mesh, looks: [[new THREE.MeshBasicMaterial()]] });

    const [standIn] = standInsOf(scene) as THREE.SkinnedMesh[];
    expect(standIn).toBeInstanceOf(THREE.SkinnedMesh);
    expect(standIn.skeleton).toBe(mesh.skeleton);
    expect(standIn.bindMode).toBe(THREE.DetachedBindMode);
    // None of the mesh's children came with it.
    expect(standIn.children).toEqual([]);
  });

  it('outlives its mesh: kept, with its own materials, once the mesh’s are disposed of', () => {
    const { scene, group, mesh } = inScene();
    const copy = new THREE.MeshBasicMaterial();
    let released = 0;
    copy.addEventListener('dispose', () => {
      released += 1;
    });
    holdLooks({ mesh, looks: [[copy]] });

    group.removeFromParent();
    (mesh.material as THREE.Material).dispose();

    expect(standInsOf(scene)).toHaveLength(1);
    expect(released).toBe(0);
  });

  it('keeps the last 256 meshes’ once they are gone, and lets go of the oldest beyond that', () => {
    const scene = new THREE.Scene();
    const released: number[] = [];
    const meshes = Array.from({ length: 258 }, (_, index) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
      scene.add(mesh);
      const copy = new THREE.MeshBasicMaterial();
      copy.addEventListener('dispose', () => released.push(index));
      holdLooks({ mesh, looks: [[copy]] });

      return mesh;
    });
    expect(standInsOf(scene)).toHaveLength(258);

    for (const mesh of meshes) {
      mesh.removeFromParent();
      (mesh.material as THREE.Material).dispose();
    }

    expect(standInsOf(scene)).toHaveLength(256);
    expect(released).toEqual([0, 1]);
  });

  it('counts a mesh gone once, however many of its materials are disposed of', () => {
    const own = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()];
    const { scene, mesh } = inScene(own);
    holdLooks({ mesh, looks: [own.map((material) => material.clone())] });

    for (const material of own) {
      material.dispose();
      material.dispose();
    }

    // Kept once: 256 more meshes gone, and it goes with the first of them.
    const released: string[] = [];
    for (const standIn of standInsOf(scene)) {
      for (const copy of [standIn.material].flat()) {
        copy.addEventListener('dispose', () => released.push('first'));
      }
    }
    for (let index = 0; index < 256; index++) {
      const next = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
      scene.add(next);
      holdLooks({ mesh: next, looks: [[new THREE.MeshBasicMaterial()]] });
      (next.material as THREE.Material).dispose();
    }

    expect(released).toEqual(['first', 'first']);
    expect(standInsOf(scene)).toHaveLength(256);
  });
});

describe('keepLooks', () => {
  it('gives the scene a stand-in for each look of a mesh that is in no scene', () => {
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    const solid = new THREE.MeshBasicMaterial();
    const faded = new THREE.MeshBasicMaterial({ transparent: true });

    keepLooks({ mesh, scene, looks: [[solid], [faded]] });

    const made = standInsOf(scene);
    expect(made.map((standIn) => standIn.material)).toEqual([solid, faded]);
    for (const standIn of made) {
      expect(standIn.geometry).toBe(mesh.geometry);
      expect(standIn.parent).toBe(scene);
      expect(standIn.castShadow).toBe(false);
      expect(standIn.position.y).toBeLessThan(-1000);
    }
    expect(mesh.parent).toBeNull();
  });

  it('keeps them whatever becomes of the mesh’s own materials, hidden once drawn', () => {
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    keepLooks({ mesh, scene, looks: [[new THREE.MeshBasicMaterial()]] });
    const [standIn] = standInsOf(scene);

    drawn(standIn);
    mesh.material.dispose();

    expect(standIn.visible).toBe(false);
    expect(standIn.parent).toBe(scene);
  });

  it('lets go of them, and of their materials, when told: once', () => {
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    const looks = [[new THREE.MeshBasicMaterial()], [new THREE.MeshBasicMaterial()]];
    let disposed = 0;
    for (const [copy] of looks) {
      copy.addEventListener('dispose', () => {
        disposed += 1;
      });
    }
    const letGo = keepLooks({ mesh, scene, looks });

    letGo();
    letGo();

    expect(standInsOf(scene)).toHaveLength(0);
    expect(disposed).toBe(2);
  });
});
