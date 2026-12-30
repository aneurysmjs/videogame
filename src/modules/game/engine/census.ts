import * as THREE from 'three';
import {
  drawnIntoBytes,
  type Held,
  type HeldPart,
  pictureBytes,
} from '@/modules/game/lib/videoMemory';

/**
 * What a game holds on the graphics card, counted from three.js's own objects: every picture a
 * material in the scene draws with, every skeleton's bones, the surroundings, every mesh, and
 * what the frame is drawn into (the sun's shadow map, the pipeline's squares, the scope's, the
 * light of a grid of light probes, a 3D target of its layers). The
 * benchmark's record keeps it (`Game.held`), so a run says what it cost in memory as it says
 * what it cost in time.
 *
 * Counted, not measured: sizes times bytes a pixel, as `pnpm assets` counts a file's
 * (`lib/videoMemory.ts`). What three.js does not hold is not in it: the canvas's own picture,
 * the programs, and a picture a node of a material reads without the material naming it.
 */

/** Bytes one channel of a pixel takes, by how three.js stores it. */
function channelBytes(type: THREE.TextureDataType): number {
  if (type === THREE.FloatType || type === THREE.UnsignedIntType || type === THREE.IntType) {
    return 4;
  }
  if (type === THREE.HalfFloatType || type === THREE.UnsignedShortType) {
    return 2;
  }

  return 1;
}

/** Channels a pixel has, by its format. */
function channels(format: THREE.AnyPixelFormat): number {
  if (format === THREE.RedFormat || format === THREE.RedIntegerFormat) {
    return 1;
  }
  if (format === THREE.RGFormat || format === THREE.RGIntegerFormat) {
    return 2;
  }

  return 4;
}

/** Bytes a pixel of `texture` takes on the card. */
function pixelBytes(texture: THREE.Texture): number {
  // A packed type holds its whole pixel in one value.
  if (texture.type === THREE.UnsignedInt248Type || texture.format === THREE.DepthFormat) {
    return 4;
  }

  return channelBytes(texture.type) * channels(texture.format);
}

const MIPMAPPED: readonly THREE.MinificationTextureFilter[] = [
  THREE.NearestMipmapNearestFilter,
  THREE.NearestMipmapLinearFilter,
  THREE.LinearMipmapNearestFilter,
  THREE.LinearMipmapLinearFilter,
];

/** Whether `texture` is held with its smaller copies. */
function hasMipmaps(texture: THREE.Texture): boolean {
  return (
    texture.mipmaps.length > 1 || (texture.generateMipmaps && MIPMAPPED.includes(texture.minFilter))
  );
}

/** A picture's size, read from whatever three.js keeps it as. */
interface Sized {
  width?: number;
  height?: number;
}

/** The bytes `texture` takes on the card: 0 for one with no picture yet. */
export function textureBytes(texture: THREE.Texture): number {
  const image = texture.image as Sized | Sized[] | null | undefined;
  const faces = Array.isArray(image) ? image.length : 1;
  const one = Array.isArray(image) ? image[0] : image;
  const { width = 0, height = 0 } = one ?? {};

  return pictureBytes({
    width,
    height,
    pixel: pixelBytes(texture),
    mipmaps: hasMipmaps(texture),
    faces,
  });
}

/**
 * What tells one picture on the card from another. Today's renderer holds one for every texture
 * with the same source that is sampled and stored alike (`engine/sharedMaps.ts`); three.js's new
 * one holds one a texture.
 */
function pictureKey(texture: THREE.Texture, shared: boolean): string {
  return shared
    ? [
        texture.source.uuid,
        texture.wrapS,
        texture.wrapT,
        texture.magFilter,
        texture.minFilter,
        texture.anisotropy,
        texture.format,
        texture.type,
        texture.generateMipmaps,
        texture.flipY,
        texture.colorSpace,
      ].join()
    : texture.uuid;
}

/**
 * The bytes `target` takes: its colours, its samples, its depth (`drawnIntoBytes`), and as many
 * times over as it has layers (a 3D target's, as a grid of light probes holds its light in).
 */
export function targetBytes(target: THREE.RenderTarget): number {
  const [texture] = target.textures;

  return (
    Math.max(1, target.depth) *
    drawnIntoBytes({
      width: target.width,
      height: target.height,
      pixel: texture ? pixelBytes(texture) : 4,
      colours: target.textures.length,
      samples: target.samples,
      depth: target.depthBuffer,
      depthPicture: target.depthTexture !== null,
      mipmaps: texture ? hasMipmaps(texture) : false,
    })
  );
}

/** The bytes `geometry` takes: every attribute's, a shared buffer once, and its triangles'. */
function geometryBytes(geometry: THREE.BufferGeometry): number {
  const buffers = new Map<object, number>();
  const count = (attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null) => {
    if (!attribute) {
      return;
    }
    const held = 'data' in attribute ? attribute.data : attribute;
    buffers.set(held, held.array.byteLength);
  };

  for (const attribute of Object.values(geometry.attributes)) {
    count(attribute);
  }
  count(geometry.index);

  return [...buffers.values()].reduce((sum, bytes) => sum + bytes, 0);
}

/** A light as the count reads it: its shadow's map, where it throws one. */
interface Shadowing {
  shadow?: { map?: THREE.RenderTarget | null };
}

/** A mesh as the count reads it: skinned, drawn in copies, or neither. */
interface Drawn {
  geometry?: THREE.BufferGeometry;
  material?: THREE.Material | THREE.Material[];
  skeleton?: { boneTexture?: THREE.Texture | null };
  instanceMatrix?: THREE.BufferAttribute;
  instanceColor?: THREE.BufferAttribute | null;
}

export interface CensusParams {
  /** The game's scene: everything it draws is in it. */
  scene: THREE.Scene;
  /** What the drawer draws into besides (`Drawer.targets`): the pipeline's squares, the scope's. */
  targets: readonly THREE.RenderTarget[];
  /** Whether the renderer holds one picture for textures of one source (`Held.shared`). */
  shared: boolean;
}

/** What the game of `scene` holds on the graphics card now. */
export function census({ scene, targets, shared }: CensusParams): Held {
  const found = new Set<THREE.Texture>();
  const meshes = new Map<object, number>();
  const drawnInto = new Map<THREE.RenderTarget, number>();
  const picture = (value: unknown) => {
    const texture = value as THREE.Texture | null | undefined;
    if (texture?.isTexture) {
      found.add(texture);
    }
  };

  picture(scene.environment);
  picture(scene.background);
  scene.traverse((object) => {
    const { geometry, material, skeleton, instanceMatrix, instanceColor } = object as Drawn;
    if (geometry) {
      meshes.set(geometry, geometryBytes(geometry));
    }
    for (const copies of [instanceMatrix, instanceColor]) {
      if (copies) {
        meshes.set(copies, copies.array.byteLength);
      }
    }
    for (const each of [material ?? []].flat()) {
      Object.values(each).forEach(picture);
    }
    picture(skeleton?.boneTexture);
    const map = (object as Shadowing).shadow?.map;
    if (map) {
      drawnInto.set(map, targetBytes(map));
    }
  });
  for (const target of targets) {
    drawnInto.set(target, targetBytes(target));
  }
  // A target's own pictures are counted with it, wherever a material reads them.
  const own = new Set(
    [...drawnInto.keys()].flatMap((target) => [...target.textures, target.depthTexture]),
  );
  const pictures = new Map<string, number>();
  for (const texture of found) {
    if (!own.has(texture)) {
      pictures.set(pictureKey(texture, shared), textureBytes(texture));
    }
  }

  const part = (bytes: Iterable<number>): HeldPart => {
    const each = [...bytes];

    return { count: each.length, bytes: each.reduce((sum, value) => sum + value, 0) };
  };
  const held = {
    maps: part(pictures.values()),
    targets: part(drawnInto.values()),
    meshes: part(meshes.values()),
  };

  return { ...held, bytes: held.maps.bytes + held.targets.bytes + held.meshes.bytes, shared };
}

/** The targets handed out and not yet let go of. */
export interface TargetsKept {
  /** Remember `target` until it is disposed; gives it back. */
  keep<T extends THREE.RenderTarget>(target: T): T;
  held(): THREE.RenderTarget[];
}

/**
 * Remembers the targets a drawer hands out for someone else to keep (the scope's square), each
 * until whoever keeps it disposes of it: so the count sees them without holding on to any.
 *
 * three.js tells of a target let go of and of one given a new size alike (`setSize` disposes of
 * what the target held of its old size, then it is drawn into again). They are told apart by the
 * size: `setSize` changes it before it tells, and nothing else does.
 */
export function createTargetsKept(): TargetsKept {
  const kept = new Map<THREE.RenderTarget, string>();
  const sizeOf = ({ width, height, depth }: THREE.RenderTarget) => `${width} ${height} ${depth}`;

  return {
    keep(target) {
      if (kept.has(target)) {
        return target;
      }
      kept.set(target, sizeOf(target));
      const told = () => {
        if (kept.get(target) !== sizeOf(target)) {
          kept.set(target, sizeOf(target));

          return;
        }
        kept.delete(target);
        target.removeEventListener('dispose', told);
      };
      target.addEventListener('dispose', told);

      return target;
    },
    held: () => [...kept.keys()],
  };
}

/**
 * Every target `holder` has, itself or in a list, one level down: how a pass of three.js's
 * keeps its own (the bloom's chain, the occlusion's squares), which no pass lists.
 */
export function targetsOf(holder: object): THREE.RenderTarget[] {
  return Object.values(holder)
    .flatMap((value: unknown) => (Array.isArray(value) ? (value as unknown[]) : [value]))
    .filter(
      (value): value is THREE.RenderTarget =>
        (value as Partial<THREE.RenderTarget> | null)?.isRenderTarget === true,
    );
}
