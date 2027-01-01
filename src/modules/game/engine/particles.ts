import * as THREE from 'three';
import {
  attribute,
  cameraProjectionMatrix,
  Discard,
  Fn,
  highpModelViewMatrix,
  max,
  min,
  positionGeometry,
  select,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { type Node, type NodeBuilder, NodeMaterial } from 'three/webgpu';
import { displayOf, drawn, type PutsOut } from '@/modules/game/engine/nodes';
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
 *
 * The shader is nodes (`engine/nodes.ts`), one of each kind of layer (`shaderOf`): layers of a
 * kind share it, and so one program.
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

/**
 * How much more of what glows there is under a tone curve, where it is screened and not added.
 * Screened, a glow fills only what is left to white of what is behind it: over sunlit ground that
 * is about half of what adding it gave, and a blast read as dust, its ring hardly seen. Half as
 * much again, a blast's flash, its ring and the laser's hit are about as they were tuned on the
 * canvas that clipped, and still never pass white: the colour of each is its own, only more of it
 * is laid on. No part of the look: without a curve nothing is screened, and nothing is raised.
 */
export const SCREENED_GLOW = 1.5;

/** One kind of layer's shader, as nodes: where a corner of a copy goes, and its colour there. */
interface Shader {
  /** On the screen (clip space). */
  vertex: Node<'vec4'>;
  fragment: Node<'vec4'>;
}

/**
 * The kinds' shaders, each made once, the first time a layer of its kind is: three.js tells two
 * node materials' programs apart by their nodes, so layers of one kind share these.
 */
const SHADERS = new Map<string, Shader>();

/**
 * The shader of a layer added up or mixed in, facing the camera or up.
 *
 * It ends as a classic material does (`drawn`): through the picture's tone curve when it has
 * one, as every lit surface goes (a glow is light like any other, and the exposure dims or
 * brightens it with the rest), into the screen's colours, then fogged. What is added up only
 * thins into the fog: added fog would glow.
 */
function shaderOf(blend: ParticleBlend, facing: ParticleFacing): Shader {
  const key = `${blend}/${facing}`;
  const known = SHADERS.get(key);

  if (known) {
    return known;
  }

  const added = blend === 'add';
  const corner = positionGeometry;
  const center = attribute<'vec3'>('center', 'vec3');
  const size = attribute<'float'>('size', 'float');
  /** A corner as the camera sees it. */
  let place: Node<'vec4'>;

  if (facing === 'up') {
    place = highpModelViewMatrix.mul(vec4(center.add(vec3(corner.x, 0, corner.y).mul(size)), 1));
  } else {
    const middle = highpModelViewMatrix.mul(vec4(center, 1));
    // Stretched along its streak as the camera sees it, from the particle back to its tail.
    const along = highpModelViewMatrix.mul(vec4(attribute<'vec3'>('streak', 'vec3'), 0)).xy;
    const stretch = along.length();
    const axis = select(stretch.greaterThan(1e-5), along.div(stretch), vec2(0, 1));
    const side = vec2(axis.y, axis.x.negate());
    const moved = along
      .mul(0.5)
      .add(side.mul(corner.x).mul(size))
      .add(axis.mul(corner.y).mul(size.add(stretch)));
    place = vec4(middle.xy.add(moved), middle.zw);
  }

  const reach = varying(corner.xy.mul(2));
  const tint = varying(attribute<'vec3'>('tint', 'vec3'));
  const alpha = varying(attribute<'float'>('alpha', 'float'));
  const hollow = varying(attribute<'float'>('hollow', 'float'));
  /** How far along the view it is, metres: what the fog goes by. */
  const away = varying(place.z.negate());

  const fragment = Fn((builder: NodeBuilder) => {
    const d = reach.length();
    // A ring is a band from the hole to the edge, brightest in its middle.
    const middle = hollow.add(1).mul(0.5);
    const half = hollow.oneMinus().mul(0.5);
    const ring = max(0, d.sub(middle).abs().div(half).oneMinus());
    const disc = max(0, d.mul(d).oneMinus());
    const shape = select(hollow.greaterThan(0), ring, disc);
    const a = alpha.mul(shape).mul(shape).toVar();

    Discard(a.lessThan(0.003));

    const out = drawn(vec4(tint, a), builder, { fog: added ? 'thin' : 'mix', depth: away });
    const curved = displayOf(builder.renderer as unknown as PutsOut).curve !== THREE.NoToneMapping;

    if (!added || !curved) {
      return out;
    }

    // Under a curve what glows is screened, not added (screened, below): the colour comes
    // already multiplied by how much of it there is. That much is raised first
    // (SCREENED_GLOW), since screened it fills only what is left to white of what is behind it.
    return vec4(out.rgb.mul(min(1, out.a.mul(SCREENED_GLOW))), out.a);
  })();

  const shader: Shader = { vertex: cameraProjectionMatrix.mul(place), fragment };
  SHADERS.set(key, shader);

  return shader;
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
  scene: THREE.Object3D,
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
  const shader = shaderOf(blend, facing);
  const material = new NodeMaterial();
  material.vertexNode = shader.vertex;
  material.fragmentNode = shader.fragment;
  // Fogged by the shader, after the curve: three.js's own node fog comes before it.
  material.fog = false;
  material.transparent = true;
  material.depthWrite = false;
  material.blending = added ? THREE.AdditiveBlending : THREE.NormalBlending;
  material.side = THREE.DoubleSide;
  // One draw, both sides, as the layers always were: three.js would draw the back of a
  // see-through two-sided node material, then its front.
  material.forceSinglePass = true;

  const mesh = new THREE.Mesh(geometry, material);
  if (added) {
    // Added up on a screen that clips, glows that overlap go white at once: a blast lost its
    // colour where its flash, its sparks and the ground it lit met. A curve cannot roll that off
    // here, for it is applied to each particle before they are added. So under a curve they are
    // screened instead (each covers what is left to white of what is behind it), which never
    // passes white and keeps a colour as it brightens. Without a curve, added as they always were.
    material.blendSrc = THREE.OneFactor;
    material.blendDst = THREE.OneMinusSrcColorFactor;
    // three.js's new renderer has each particle put out light and lays the curve on after, over
    // them all: there they are added up, as light is, and the curve rolls the sum off.
    mesh.onBeforeRender = (renderer) => {
      material.blending =
        displayOf(renderer as unknown as PutsOut).curve === THREE.NoToneMapping
          ? THREE.AdditiveBlending
          : THREE.CustomBlending;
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
