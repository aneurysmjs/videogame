import * as THREE from 'three';
import {
  attribute,
  int,
  materialColor,
  materialEmissive,
  mix,
  smoothstep,
  uniform,
  uniformArray,
  varying,
  vec3,
  vec4,
  vertexColor,
} from 'three/tsl';
import {
  MeshBasicNodeMaterial,
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  type Node,
} from 'three/webgpu';
import { SCAR } from '@/modules/game/engine/scars';
import type { CutFace } from '@/modules/game/lib/content';

/**
 * How what the laser cuts looks once cut: **one material draws every cut face** of every piece,
 * and **one variant of each surface** draws the scorched rim round every cut on it, however many
 * pieces there are. What differs from piece to piece is in its vertices (`engine/scars.ts`): how
 * far each is from a cut, when that cut was made, and which cut face it shows. The look holds
 * the rest: the cut faces in a palette, and the game's time, which every cut cools by.
 *
 * - **A cut face** glows its `glow` when fresh and cools to its `color` (`CUT_LOOK.cool`).
 * - **The rim** on the outside: a bright line where the cut meets the surface, as hot as the face
 *   and cooling with it, inside a band of char that stays.
 *
 * They are node materials (`engine/nodes.ts`): the face and the rim are nodes on three.js's own
 * standard and unlit ones, not text put into its shaders. Each is drawn by plain meshes only
 * (the pieces, and the specks that make their programs), as a node material must be.
 *
 * **Who fogs them is the renderer's rule** (`fogInLight`): today's renderer's handler fogs each
 * as a classic material is fogged, after the tone curve, so three.js's own node fog is left
 * off; three.js's new renderer fogs every material's light, before the curve it lays on after,
 * and there three.js's own fog is left on, as on every surface beside a piece.
 */

/** How a cut looks: its glow, how it cools, and the rim. */
export const CUT_LOOK = {
  /** How bright a fresh cut glows, and the seconds it takes to go dark. */
  hot: 2.4,
  cool: 2.5,
  /** The rim's molten line, in metres from the cut, and the char round it. */
  molten: 0.006,
  charred: 0.018,
  /** The colour of the char, and how much of the surface it hides at the cut. */
  char: '#16110e',
  charAmount: 0.85,
  /** The most cut faces at once: past it, a new one is shown as the first. */
  faces: 16,
} as const;

/** What shows on something with no cut face of its own: dark, burnt metal glowing orange. */
export const PLAIN_CUT: CutFace = { color: '#3a2420', glow: '#ff5a1f' };

/** How a cut marks what it cuts (`sliceSolid`): when it is made, and the face each part shows. */
export interface CutMarks {
  /** The game's time as it is made, in seconds: its faces and rim cool from then. */
  now: number;
  /** Where `face` is in the look's palette (`PLAIN_CUT` for none). */
  faceOf(face: CutFace | undefined): number;
}

export interface CutLook {
  /** The one material every cut face is drawn with. */
  readonly material: THREE.Material;
  /** `surface` with the rim on it: one for each surface, shared by every piece it is on. */
  scarred(surface: THREE.Material): THREE.Material;
  /** How the next cut marks what it cuts. */
  marks(): CutMarks;
  /** Game time goes by: what the cuts cool with. */
  advance(seconds: number): void;
  /** The materials it made, let go of; the surfaces it was given are not its own. */
  dispose(): void;
}

/** A surface with the rim on it: unlit, or lit (a physical one is a standard one). */
type Scarred = MeshBasicNodeMaterial | MeshStandardNodeMaterial;

/** The rim as nodes: the surface's colour under the char, and the molten line's light. */
interface Rim {
  color: Node<'vec4'>;
  /** Added to a lit surface's own light; an unlit one has it in its colour. */
  emissive: Node<'vec3'> | null;
}

/**
 * A surface as a node material: three.js's node material of its kind, given every parameter and
 * map of `surface` by that kind's own `copy`, so what is not near a cut is drawn as it was.
 * three.js's own fog is on only where the renderer fogs light (`fogInLight`).
 *
 * The kinds are those the game's surfaces are: a model's or a drawn body's (standard, or
 * physical when a model's file asks for more) and what glows (unlit). Another kind throws, as
 * the enemy that wears it comes in (`FragmentView.expect`), long before a cut.
 */
function asNodes(surface: THREE.Material, fogInLight: boolean): Scarred {
  const made =
    surface instanceof THREE.MeshBasicMaterial
      ? new MeshBasicNodeMaterial()
      : surface instanceof THREE.MeshPhysicalMaterial
        ? new MeshPhysicalNodeMaterial()
        : surface instanceof THREE.MeshStandardMaterial
          ? new MeshStandardNodeMaterial()
          : null;

  if (made === null) {
    throw new Error(`The cut's look has no node material for a ${surface.type}`);
  }

  (Object.getPrototypeOf(surface) as THREE.Material).copy.call(made, surface);
  made.fog = fogInLight;

  return made;
}

export interface CutLookParams {
  /**
   * Whether what draws it fogs every material's light (three.js's new renderer): three.js's own
   * fog is then left on. Not unless told: today's renderer's handler fogs it (`engine/nodes.ts`).
   */
  fogInLight?: boolean;
}

/** The look of cuts for one game: one cut material, a scarred variant of each surface. */
export function createCutLook({ fogInLight = false }: CutLookParams = {}): CutLook {
  const cutNow = uniform(0).setName('cutNow');
  const colors = Array.from({ length: CUT_LOOK.faces }, () => new THREE.Color());
  const glows = Array.from({ length: CUT_LOOK.faces }, () => new THREE.Color());
  /** The faces in the palette, by their colours. */
  const palette = new Map<string, number>();
  const variants = new Map<THREE.Material, Scarred>();
  let now = 0;

  // A vertex's scar, read once a vertex and carried to its triangle's pixels: how far it is
  // from a cut, how long ago that was, and the colours of the cut face it shows.
  const scar = attribute<'vec3'>(SCAR.attribute, 'vec3');
  const face = int(scar.z.add(0.5));
  const distance = varying(scar.x);
  const age = varying(cutNow.sub(scar.y));
  const faceColor = varying(uniformArray<'vec3'>(colors).setName('cutColors').element(face));
  const faceGlow = varying(uniformArray<'vec3'>(glows).setName('cutGlows').element(face));
  /** How hot a cut still is: `CUT_LOOK.hot` as it is made, nothing once cooled. */
  const cooling = age.div(CUT_LOOK.cool).oneMinus().clamp(0, 1);
  const heat = cooling.mul(cooling).mul(CUT_LOOK.hot);
  /** The rim's molten line, as light, and how much of the surface its char hides. */
  const molten = faceGlow.mul(smoothstep(0, CUT_LOOK.molten, distance).oneMinus()).mul(heat);
  const charred = smoothstep(CUT_LOOK.molten, CUT_LOOK.charred, distance)
    .oneMinus()
    .mul(CUT_LOOK.charAmount);
  const { r, g, b } = new THREE.Color(CUT_LOOK.char);
  const char = vec3(r, g, b);

  function faceOf(cut: CutFace = PLAIN_CUT): number {
    const key = `${cut.color}/${cut.glow}`;
    const known = palette.get(key);

    if (known !== undefined) {
      return known;
    }
    if (palette.size >= CUT_LOOK.faces) {
      return 0;
    }

    const index = palette.size;
    palette.set(key, index);
    colors[index].set(cut.color);
    glows[index].set(cut.glow);

    return index;
  }

  // The plain face is the first, and what a face past the palette's end shows.
  faceOf(PLAIN_CUT);

  const material = new MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0.2 });
  material.fog = fogInLight;
  material.colorNode = faceColor;
  material.emissiveNode = faceGlow.mul(heat);

  /**
   * The rim for one kind of surface, made once: three.js tells two node materials' programs
   * apart by their nodes, so surfaces alike share these, and one program, as they did.
   */
  const rims = new Map<string, Rim>();

  function rimOf(lit: boolean, tinted: boolean): Rim {
    const key = `${lit}/${tinted}`;
    const known = rims.get(key);

    if (known) {
      return known;
    }

    // The surface's whole colour, its map's and its vertices' with it: the char goes on that,
    // as it did. three.js would tint a colour node by the vertices' after, so that is left off.
    const whole = vec4(materialColor as unknown as Node<'vec4'>);
    const own = tinted ? whole.mul(vertexColor()) : whole;
    const burnt = mix(own.rgb, char, charred);
    // An unlit surface (a sight's glowing strip) has no light of its own to add the line to.
    const rim: Rim = lit
      ? { color: vec4(burnt, own.a), emissive: materialEmissive.add(molten) }
      : { color: vec4(burnt.add(molten), own.a), emissive: null };
    rims.set(key, rim);

    return rim;
  }

  return {
    material,

    scarred(surface) {
      const known = variants.get(surface);

      if (known) {
        return known;
      }

      const variant = asNodes(surface, fogInLight);
      const rim = rimOf(variant instanceof MeshStandardNodeMaterial, surface.vertexColors);
      variant.vertexColors = false;
      variant.colorNode = rim.color;
      if (variant instanceof MeshStandardNodeMaterial) {
        variant.emissiveNode = rim.emissive;
      }
      variants.set(surface, variant);

      return variant;
    },

    marks: () => ({ now, faceOf }),

    advance(seconds) {
      now += seconds;
      cutNow.value = now;
    },

    dispose() {
      material.dispose();
      for (const variant of variants.values()) {
        variant.dispose();
      }
      variants.clear();
    },
  };
}
