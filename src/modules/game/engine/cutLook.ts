import * as THREE from 'three';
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

/** What every cut's material reads: the time, and the palette of faces. */
interface CutUniforms {
  cutNow: THREE.IUniform<number>;
  cutColors: THREE.IUniform<THREE.Color[]>;
  cutGlows: THREE.IUniform<THREE.Color[]>;
}

/** GLSL for a number: never an integer, which GLSL would take for an `int`. */
function float(value: number): string {
  return Number.isInteger(value) ? `${value}.0` : `${value}`;
}

/** The vertex shader's share, for both: the scar passed on, its face looked up. */
const VERTEX_HEAD = `
attribute vec3 ${SCAR.attribute};
uniform float cutNow;
uniform vec3 cutColors[${CUT_LOOK.faces}];
uniform vec3 cutGlows[${CUT_LOOK.faces}];
varying float vCutDistance;
varying float vCutAge;
varying vec3 vCutColor;
varying vec3 vCutGlow;
`;
const VERTEX_BODY = `
vCutDistance = ${SCAR.attribute}.x;
vCutAge = cutNow - ${SCAR.attribute}.y;
int cutFace = int(${SCAR.attribute}.z + 0.5);
vCutColor = cutColors[cutFace];
vCutGlow = cutGlows[cutFace];
`;
const FRAGMENT_HEAD = `
varying float vCutDistance;
varying float vCutAge;
varying vec3 vCutColor;
varying vec3 vCutGlow;
float cutHeat() {
  float heat = clamp(1.0 - vCutAge / ${float(CUT_LOOK.cool)}, 0.0, 1.0);
  return heat * heat * ${float(CUT_LOOK.hot)};
}
`;
const char = new THREE.Color(CUT_LOOK.char);
/** The rim's char, on the surface's colour. */
const RIM_CHAR = `
float cutChar = 1.0 - smoothstep(${float(CUT_LOOK.molten)}, ${float(CUT_LOOK.charred)}, vCutDistance);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${float(char.r)}, ${float(char.g)}, ${float(char.b)}), cutChar * ${float(CUT_LOOK.charAmount)});
`;
/** The rim's molten line, as light. */
const RIM_GLOW = `vCutGlow * (1.0 - smoothstep(0.0, ${float(CUT_LOOK.molten)}, vCutDistance)) * cutHeat()`;

/** The shaders of `shader` with `vertex` and `fragment` put in after the chunks named. */
interface Injection {
  /** After `#include <color_fragment>`, and after `#include <emissivemap_fragment>`. */
  colour: string;
  emissive: string;
}

function inject(shader: THREE.WebGLProgramParametersWithUniforms, { colour, emissive }: Injection) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_BODY}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${colour}`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${emissive}`);
}

/** Whether `material` is lit, and so adds what it gives off to its light (`emissive`). */
function lit(material: THREE.Material): boolean {
  return 'emissive' in material;
}

/** The look of cuts for one game: one cut material, a scarred variant of each surface. */
export function createCutLook(): CutLook {
  const uniforms: CutUniforms = {
    cutNow: { value: 0 },
    cutColors: { value: Array.from({ length: CUT_LOOK.faces }, () => new THREE.Color()) },
    cutGlows: { value: Array.from({ length: CUT_LOOK.faces }, () => new THREE.Color()) },
  };
  /** The faces in the palette, by their colours. */
  const palette = new Map<string, number>();
  const variants = new Map<THREE.Material, THREE.Material>();
  let now = 0;

  function faceOf(face: CutFace = PLAIN_CUT): number {
    const key = `${face.color}/${face.glow}`;
    const known = palette.get(key);

    if (known !== undefined) {
      return known;
    }
    if (palette.size >= CUT_LOOK.faces) {
      return 0;
    }

    const index = palette.size;
    palette.set(key, index);
    uniforms.cutColors.value[index].set(face.color);
    uniforms.cutGlows.value[index].set(face.glow);

    return index;
  }

  // The plain face is the first, and what a face past the palette's end shows.
  faceOf(PLAIN_CUT);

  const material = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.2 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    inject(shader, {
      colour: 'diffuseColor.rgb = vCutColor;',
      emissive: 'totalEmissiveRadiance += vCutGlow * cutHeat();',
    });
  };
  material.customProgramCacheKey = () => 'cut-face';

  return {
    material,

    scarred(surface) {
      const known = variants.get(surface);

      if (known) {
        return known;
      }

      const variant = surface.clone();
      variant.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        // An unlit surface (a sight's glowing strip) has no light of its own to add the line to.
        inject(
          shader,
          lit(surface)
            ? { colour: RIM_CHAR, emissive: `totalEmissiveRadiance += ${RIM_GLOW};` }
            : { colour: `${RIM_CHAR}\ndiffuseColor.rgb += ${RIM_GLOW};`, emissive: '' },
        );
      };
      variant.customProgramCacheKey = () => `cut-rim:${surface.customProgramCacheKey()}`;
      variants.set(surface, variant);

      return variant;
    },

    marks: () => ({ now, faceOf }),

    advance(seconds) {
      now += seconds;
      uniforms.cutNow.value = now;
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
