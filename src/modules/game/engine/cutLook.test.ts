import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CUT_LOOK, createCutLook, PLAIN_CUT } from '@/modules/game/engine/cutLook';
import { SCAR } from '@/modules/game/engine/scars';

/** What a material's shader is before three compiles it, as `onBeforeCompile` is given it. */
interface Shader {
  vertexShader: string;
  fragmentShader: string;
  uniforms: Record<string, THREE.IUniform>;
}

/** `material`'s shaders as it changes them, from three's own for `kind`. */
function compiled(material: THREE.Material, kind: keyof typeof THREE.ShaderLib): Shader {
  const { vertexShader, fragmentShader } = THREE.ShaderLib[kind];
  const shader: Shader = { vertexShader, fragmentShader, uniforms: {} };
  material.onBeforeCompile(shader as never, undefined as never);

  return shader;
}

describe('createCutLook', () => {
  it('keeps the cut faces in one palette: the plain one first, each other once', () => {
    const { faceOf } = createCutLook().marks();
    const red = { color: '#331111', glow: '#ff2200' };

    expect(faceOf(undefined)).toBe(0);
    expect(faceOf(PLAIN_CUT)).toBe(0);
    expect(faceOf(red)).toBe(1);
    expect(faceOf({ ...red })).toBe(1);

    // Past the palette's end, a face shows as the plain one.
    const more = Array.from({ length: CUT_LOOK.faces }, (_, at) =>
      faceOf({ color: '#000000', glow: `#ff00${at.toString(16).padStart(2, '0')}` }),
    );
    expect(more.slice(0, CUT_LOOK.faces - 2)).toEqual(
      Array.from({ length: CUT_LOOK.faces - 2 }, (_, at) => at + 2),
    );
    expect(more.slice(CUT_LOOK.faces - 2)).toEqual([0, 0]);
  });

  it('gives the palette and the time to every material it makes, and the cuts cool with it', () => {
    const look = createCutLook();
    const { faceOf } = look.marks();
    const face = compiled(look.material, 'standard');
    const rim = compiled(look.scarred(new THREE.MeshStandardMaterial()), 'standard');
    faceOf({ color: '#00ff00', glow: '#0000ff' });
    look.advance(1.5);
    look.advance(0.25);

    for (const { uniforms } of [face, rim]) {
      expect(uniforms.cutNow.value).toBe(1.75);
      expect((uniforms.cutColors.value as THREE.Color[])[1].getHexString()).toBe('00ff00');
      expect((uniforms.cutGlows.value as THREE.Color[])[1].getHexString()).toBe('0000ff');
    }
    expect(look.marks().now).toBe(1.75);
  });

  it("draws a cut face in its own colour, glowing as it cools, from the scar's face", () => {
    const { vertexShader, fragmentShader } = compiled(createCutLook().material, 'standard');

    expect(vertexShader).toContain(`attribute vec3 ${SCAR.attribute};`);
    expect(vertexShader).toMatch(/#include <begin_vertex>\s+vCutDistance/);
    expect(fragmentShader).toMatch(/#include <color_fragment>\s+diffuseColor\.rgb = vCutColor;/);
    expect(fragmentShader).toMatch(
      /#include <emissivemap_fragment>\s+totalEmissiveRadiance \+= vCutGlow \* cutHeat\(\);/,
    );
  });

  it('puts the rim on any surface, lit or not, one variant a surface', () => {
    const look = createCutLook();
    const lit = [new THREE.MeshStandardMaterial(), new THREE.MeshLambertMaterial()];
    const glowing = new THREE.MeshBasicMaterial();
    const variants = [...lit, glowing].map((surface) => look.scarred(surface));

    expect(look.scarred(lit[0])).toBe(variants[0]);
    expect(new Set(variants).size).toBe(3);
    for (const [variant, kind] of [
      [variants[0], 'standard'],
      [variants[1], 'lambert'],
    ] as const) {
      const { fragmentShader } = compiled(variant, kind);
      expect(fragmentShader).toMatch(/#include <color_fragment>\s+float cutChar/);
      expect(fragmentShader).toMatch(/#include <emissivemap_fragment>\s+totalEmissiveRadiance \+=/);
    }
    // Unlit, the molten line is added to its colour.
    const { fragmentShader } = compiled(variants[2], 'basic');
    expect(fragmentShader).toMatch(/cutChar \* [\d.]+\);\s+diffuseColor\.rgb \+= vCutGlow/);
    // Each compiles apart from the surface it came from, and from the cut faces (three keeps
    // apart those of different kinds).
    variants.forEach((variant, at) => {
      const key = variant.customProgramCacheKey();
      expect(key).not.toBe([...lit, glowing][at].customProgramCacheKey());
      expect(key).not.toBe(look.material.customProgramCacheKey());
    });
  });

  it('lets go of the materials it made, and not of the surfaces it was given', () => {
    const look = createCutLook();
    const surface = new THREE.MeshStandardMaterial();
    const disposed: THREE.Material[] = [];
    for (const material of [look.material, look.scarred(surface), surface]) {
      material.addEventListener('dispose', () => disposed.push(material));
    }
    look.dispose();

    expect(disposed).toEqual([look.material, expect.any(THREE.MeshStandardMaterial)]);
    expect(disposed).not.toContain(surface);
  });
});
