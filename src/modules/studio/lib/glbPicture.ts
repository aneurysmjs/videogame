/**
 * The picture a .glb's first material is coloured with, as the file holds it: for the Level
 * tab, which shows a surface (`lib/surface.ts`) by its colour map beside its name. Read straight
 * from the file's own tables, so the tab loads no three.js and makes no WebGL context to show a
 * swatch. Pure.
 */

/** A picture as a file holds it: its bytes, and what they are (`image/webp`). */
export interface GlbPicture {
  type: string;
  bytes: Uint8Array;
}

/** "glTF", as a .glb's first four bytes read as a little-endian number. */
const MAGIC = 0x46546c67;
/** A chunk's kinds: the file's tables as JSON, and its bytes. */
const JSON_CHUNK = 0x4e4f534a;
const BINARY_CHUNK = 0x004e4942;

interface View {
  byteOffset?: number;
  byteLength: number;
}

/** What of a glTF's tables says where a material's colour map is. */
interface Tables {
  materials?: { pbrMetallicRoughness?: { baseColorTexture?: { index: number } } }[];
  textures?: { source?: number; extensions?: Record<string, { source?: number }> }[];
  images?: { bufferView?: number; mimeType?: string }[];
  bufferViews?: View[];
}

/**
 * The colour map of the first material in `file` (a .glb's bytes), or `null`: no .glb, no
 * material with a colour map, or a picture kept outside the file. A WebP picture is found where
 * `EXT_texture_webp` names it, as the shrunk models have theirs.
 */
export function glbPicture(file: ArrayBuffer): GlbPicture | null {
  const data = new DataView(file);
  if (file.byteLength < 20 || data.getUint32(0, true) !== MAGIC) {
    return null;
  }

  let tables: Tables | null = null;
  let binary: Uint8Array | null = null;
  for (let at = 12; at + 8 <= file.byteLength;) {
    const length = data.getUint32(at, true);
    const kind = data.getUint32(at + 4, true);
    const chunk = new Uint8Array(file, at + 8, Math.min(length, file.byteLength - at - 8));
    if (kind === JSON_CHUNK) {
      try {
        tables = JSON.parse(new TextDecoder().decode(chunk)) as Tables;
      } catch {
        return null;
      }
    } else if (kind === BINARY_CHUNK) {
      binary = chunk;
    }
    at += 8 + length;
  }

  const texture =
    tables?.textures?.[tables.materials?.[0]?.pbrMetallicRoughness?.baseColorTexture?.index ?? -1];
  const source =
    Object.values(texture?.extensions ?? {}).find((each) => each.source !== undefined)?.source ??
    texture?.source;
  const image = tables?.images?.[source ?? -1];
  const view = tables?.bufferViews?.[image?.bufferView ?? -1];
  if (!image || !view || !binary) {
    return null;
  }

  const from = view.byteOffset ?? 0;

  return {
    type: image.mimeType ?? 'image/png',
    bytes: binary.slice(from, from + view.byteLength),
  };
}
