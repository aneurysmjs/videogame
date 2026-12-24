import * as THREE from 'three';

/**
 * A depth material of their own for shadow casters of one kind: `meshes` all skinned, or all
 * instanced. Returned so that whoever made the meshes releases it with them.
 *
 * three.js draws every shadow caster with one depth material of its own, shared by them all, and
 * which program a material runs depends on what it draws: a plain mesh, a skinned one or an
 * instanced one. So each time the shadow pass goes from one kind to another it looks the program
 * up again (`getProgram`: every parameter of the material gathered into an object, then joined
 * into a key), a dozen times a frame with characters and their weapons among a level's blocks. A
 * material that only ever draws one kind keeps its program: the skinned meshes of a model share
 * one, the instanced meshes of a level another, and three.js's own is left with the plain ones.
 *
 * It is three.js's own material again (a `MeshDepthMaterial` as it comes), and three.js sets it up
 * for each mesh as it does its own (the side, the map), so the shadows are the same.
 */
export function shadowDepthFor(meshes: Iterable<THREE.Mesh>): THREE.MeshDepthMaterial {
  const depth = new THREE.MeshDepthMaterial();
  for (const mesh of meshes) {
    mesh.customDepthMaterial = depth;
  }

  return depth;
}
