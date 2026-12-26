import * as THREE from 'three';

/**
 * Bodies that fade: a character, an enemy, a drone, and the weapon each carries. One is drawn as
 * solid (opaque) for as long as it is all there, and as see-through only while it fades (the
 * camera pushed up against her, a drone flying between the camera and her, an enemy coming in).
 *
 * Solid things are drawn first, nearest first, and hide what is behind them before it is shaded;
 * see-through things are drawn after them, farthest first. A body that was see-through from the
 * start was drawn in that second lot for the whole game: in among the smoke and the glows, in
 * the order of their middles, and never hiding anything from the work of shading it.
 *
 * A fade needs programs of its own: three.js draws a see-through material with another program
 * than a solid one, and one that is double-sided as well twice, its back faces then its front,
 * with a program each. So a body's first frame is drawn see-through (`letFade`), and the programs
 * a fade needs are made while the body comes in, not at its first fade in the middle of a fight.
 */

/** The materials whose mesh has been drawn once already, see-through (`letFade`). */
const fadeReady = new WeakSet<THREE.Material>();

/**
 * Whether `material` is see-through as it was made (glass in a model), so never drawn as solid.
 * Kept on the material itself (`userData`), which a copy of it takes along.
 */
function isGlass(material: THREE.Material): boolean {
  return material.userData.glass === true;
}

/**
 * Make `mesh` one that fades (`showOpacity`): drawn see-through for its first frame, and as solid
 * from then on, until it fades. For a mesh whose materials are its own or shared with others
 * that fade as it does.
 */
export function letFade(mesh: THREE.Mesh) {
  for (const material of [mesh.material].flat()) {
    // Told once, of the material as it was made: a copy of one already made to fade knows.
    if (material.userData.fades !== true) {
      material.userData.fades = true;
      material.userData.glass = material.transparent;
    }
    if (!fadeReady.has(material)) {
      material.transparent = true;
    }
  }
  mesh.onAfterRender = () => {
    for (const material of [mesh.material].flat()) {
      fadeReady.add(material);
      showOpacity(material, material.opacity);
    }
    mesh.onAfterRender = THREE.Object3D.prototype.onAfterRender;
  };
}

/**
 * Draw `material` as solid as `opacity` says (0 invisible, 1 solid): of a body made to fade
 * (`letFade`). All there, it is drawn as opaque, once its mesh has been drawn see-through; faded,
 * as see-through, with the programs that first frame made.
 */
export function showOpacity(material: THREE.Material, opacity: number) {
  material.opacity = opacity;
  // A faded body shouldn't hide what is behind it from the depth buffer.
  material.depthWrite = opacity >= 1;
  const solid = opacity >= 1 && fadeReady.has(material) && !isGlass(material);
  if (material.transparent === solid) {
    material.transparent = !solid;
    // Solid and see-through are two programs, and three.js looks for the right one only when
    // told the material changed. It also never checks a material's side: a body last drawn
    // see-through was drawn with its front faces' program alone, and left with that one, the
    // back faces of a solid body were lit as if seen from the other side.
    material.needsUpdate = true;
  }
}
