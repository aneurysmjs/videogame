import * as THREE from 'three';
import type { Vec3 } from '@/modules/game/lib/level';

/**
 * Particles drawn in one draw call, however many: one quad, instanced, each copy placed, sized,
 * tinted and faded by attributes of its own, and shaped in the shader (a soft disc, or a ring).
 * Made once by a view and filled each frame (`clear`, `add`, `show`): no geometry or material is
 * made per particle, nor per explosion.
 *
 * A layer faces the camera (flames, smoke, sparks: a spark is stretched along its streak) or lies
 * flat, facing up (a shockwave, a glow on the ground). It is added up (`add`: it glows, and order
 * does not matter) or mixed in (`mix`: smoke, drawn back to front). Fog thins it as it does
 * everything else. Unlit: no light is added (a light would recompile every material).
 */

export type ParticleBlend = 'add' | 'mix';
export type ParticleFacing = 'camera' | 'up';

export interface ParticlesParams {
  /** The most drawn at once: past it, the rest are not. */
  capacity: number;
  blend: ParticleBlend;
  facing?: ParticleFacing;
  /** Drawn after transparent things of a lower order. */
  order?: number;
}

/** One particle to draw this frame. */
export interface Particle {
  at: Vec3;
  /** Across, metres. */
  size: number;
  color: THREE.Color;
  /** 0 (not seen) to 1. */
  opacity: number;
  /** From it back to its streak's tail, metres: drawn stretched along it. None: round. */
  streak?: Vec3;
  /** Drawn as a ring, its hole this share of it across; 0, or none, a soft disc. */
  hollow?: number;
}

export interface Particles {
  /** Forget the last frame's. */
  clear(): void;
  /** One to draw this frame, its colour copied: dropped past the capacity. */
  add(particle: Particle): void;
  /** Draw what was added: mixed in, back to front as `camera` sees them. */
  show(camera: THREE.Camera): void;
  /** How many are drawn. */
  count(): number;
  /** The mesh that draws them, for tests. */
  mesh: THREE.Mesh;
  dispose(): void;
}

const VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>

attribute vec3 center;
attribute float size;
attribute vec3 tint;
attribute float alpha;
attribute vec3 streak;
attribute float hollow;

varying vec2 vCorner;
varying vec3 vTint;
varying float vAlpha;
varying float vHollow;

void main() {
  vCorner = position.xy * 2.0;
  vTint = tint;
  vAlpha = alpha;
  vHollow = hollow;

#ifdef FACING_UP
  vec4 mvPosition = modelViewMatrix * vec4(center + vec3(position.x, 0.0, position.y) * size, 1.0);
#else
  vec4 mvPosition = modelViewMatrix * vec4(center, 1.0);
  // Stretched along its streak as the camera sees it, from the particle back to its tail.
  vec2 along = (modelViewMatrix * vec4(streak, 0.0)).xy;
  float stretch = length(along);
  vec2 axis = stretch > 1e-5 ? along / stretch : vec2(0.0, 1.0);
  vec2 side = vec2(axis.y, -axis.x);
  mvPosition.xy += along * 0.5 + side * position.x * size + axis * position.y * (size + stretch);
#endif

  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>

varying vec2 vCorner;
varying vec3 vTint;
varying float vAlpha;
varying float vHollow;

void main() {
  float d = length(vCorner);
  float shape;

  if (vHollow > 0.0) {
    // A band from the hole to the edge, brightest in its middle.
    float middle = (vHollow + 1.0) * 0.5;
    float half_ = (1.0 - vHollow) * 0.5;
    shape = max(0.0, 1.0 - abs(d - middle) / half_);
  } else {
    shape = max(0.0, 1.0 - d * d);
  }

  float a = vAlpha * shape * shape;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vTint, a);
  // Through the picture's tone curve when it has one, as every lit surface goes: a glow is light
  // like any other, and the exposure dims or brightens it with the rest.
  #include <tonemapping_fragment>
  #include <colorspace_fragment>

  // After the colour space, as three's own materials fog.
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #else
    float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  #ifdef ADDED
    // What is added up only thins into the fog: added fog would glow.
    gl_FragColor.a *= 1.0 - fogFactor;
  #else
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
  #endif
#endif

#if defined(ADDED) && defined(TONE_MAPPING)
  // Under a curve what glows is screened, not added (screened, below): the colour comes already
  // multiplied by how much of it there is. That much is raised first (SCREENED_GLOW), since
  // screened it fills only what is left to white of what is behind it.
  gl_FragColor.rgb *= min(1.0, gl_FragColor.a * SCREENED_GLOW);
#endif
}
`;

/**
 * How much more of what glows there is under a tone curve, where it is screened and not added.
 * Screened, a glow fills only what is left to white of what is behind it: over sunlit ground that
 * is about half of what adding it gave, and a blast read as dust, its ring hardly seen. Half as
 * much again, a blast's flash, its ring and the laser's hit are about as they were tuned on the
 * canvas that clipped, and still never pass white: the colour of each is its own, only more of it
 * is laid on. No part of the look: without a curve nothing is screened, and nothing is raised.
 */
export const SCREENED_GLOW = 1.5;

/** A render target as three.js reads it to tell whether the tone curve applies there. */
type DrawnInto = THREE.WebGLRenderTarget & { isXRRenderTarget?: boolean };

/**
 * Whether what `renderer` is drawing now goes through a tone curve, by three.js's own rule
 * (`WebGLPrograms`): the renderer has one, and it is drawing to the canvas or to a target marked
 * as a display (the scope's lens, `engine/scope.ts`). The shader is told the same by
 * `TONE_MAPPING`.
 */
function curved(renderer: THREE.WebGLRenderer): boolean {
  const target: DrawnInto | null = renderer.getRenderTarget();

  return (
    renderer.toneMapping !== THREE.NoToneMapping &&
    (target === null || target.isXRRenderTarget === true)
  );
}

/** A quad one unit across, in its own x and y. */
function quad(): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(
      new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]),
      3,
    ),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);

  return geometry;
}

/** An attribute each copy has its own of, `width` numbers long, rewritten every frame. */
function perCopy(capacity: number, width: number): THREE.InstancedBufferAttribute {
  const attribute = new THREE.InstancedBufferAttribute(new Float32Array(capacity * width), width);
  attribute.setUsage(THREE.DynamicDrawUsage);

  return attribute;
}

interface Staged {
  particle: Particle;
  /** Its colour as it was added: the caller may change its own after. */
  r: number;
  g: number;
  b: number;
  /** How far it is from the camera, squared: the furthest is drawn first. */
  depth: number;
}

/** A layer of particles in `scene`, drawn in one draw call. */
export function createParticles(
  scene: THREE.Scene,
  { capacity, blend, facing = 'camera', order = 0 }: ParticlesParams,
): Particles {
  const geometry = quad();
  const attributes = {
    center: perCopy(capacity, 3),
    size: perCopy(capacity, 1),
    tint: perCopy(capacity, 3),
    alpha: perCopy(capacity, 1),
    streak: perCopy(capacity, 3),
    hollow: perCopy(capacity, 1),
  };
  for (const [name, attribute] of Object.entries(attributes)) {
    geometry.setAttribute(name, attribute);
  }
  geometry.instanceCount = 0;

  const added = blend === 'add';
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    defines: {
      ...(added ? { ADDED: '', SCREENED_GLOW: SCREENED_GLOW.toFixed(2) } : {}),
      ...(facing === 'up' ? { FACING_UP: '' } : {}),
    },
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: added ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  if (added) {
    // Added up on a screen that clips, glows that overlap go white at once: a blast lost its
    // colour where its flash, its sparks and the ground it lit met. A curve cannot roll that off
    // here, for it is applied to each particle before they are added. So under a curve they are
    // screened instead (each covers what is left to white of what is behind it), which never
    // passes white and keeps a colour as it brightens. Without a curve, added as they always were.
    material.blendSrc = THREE.OneFactor;
    material.blendDst = THREE.OneMinusSrcColorFactor;
    mesh.onBeforeRender = (renderer) => {
      material.blending = curved(renderer) ? THREE.CustomBlending : THREE.AdditiveBlending;
    };
  }
  // They are anywhere: the quad's own bounds say nothing of where its copies are.
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  mesh.visible = false;
  scene.add(mesh);

  let staged: Staged[] = [];
  const eye = new THREE.Vector3();

  return {
    mesh,

    clear() {
      staged = [];
    },

    add(particle) {
      if (staged.length < capacity && particle.opacity > 0 && particle.size > 0) {
        const { r, g, b } = particle.color;
        staged.push({ particle, r, g, b, depth: 0 });
      }
    },

    show(camera) {
      if (!added) {
        camera.getWorldPosition(eye);
        for (const one of staged) {
          const { x, y, z } = one.particle.at;
          one.depth = (x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2;
        }
        staged.sort((a, b) => b.depth - a.depth);
      }

      staged.forEach(({ particle, r, g, b }, n) => {
        const { at, size, opacity, streak, hollow = 0 } = particle;
        attributes.center.setXYZ(n, at.x, at.y, at.z);
        attributes.size.setX(n, size);
        attributes.tint.setXYZ(n, r, g, b);
        attributes.alpha.setX(n, Math.min(1, opacity));
        attributes.streak.setXYZ(n, streak?.x ?? 0, streak?.y ?? 0, streak?.z ?? 0);
        attributes.hollow.setX(n, hollow);
      });
      for (const attribute of Object.values(attributes)) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, staged.length * attribute.itemSize);
        attribute.needsUpdate = true;
      }
      geometry.instanceCount = staged.length;
      // Nothing to draw is no draw call.
      mesh.visible = staged.length > 0;
    },

    count: () => geometry.instanceCount,

    dispose() {
      scene.remove(mesh);
      geometry.dispose();
      material.dispose();
    },
  };
}
