import { z } from 'zod';
import {
  cameraDefinitionSchema,
  characterDefinitionSchema,
  droneDefinitionSchema,
  enemyDefinitionSchema,
  levelDefinitionSchema,
  soundsDefinitionSchema,
  squadDefinitionSchema,
  weaponDefinitionSchema,
} from '@/modules/game/infra/content.schema';
import { lookDefinitionSchema } from '@/modules/game/infra/look.schema';
import { levelDressSchema } from '@/modules/game/infra/surfaces.schema';
import { stableJson } from '@/modules/game/lib/stableJson';
import type { ContentAddress } from '@/modules/studio/infra/contentRoute';

/**
 * What the dev server's Save does with a request (`config/vite/contentSave.ts` only reads the
 * request and writes the file): which file it is for, and the text to write there. Pure, so it is
 * tested without a server, and it decides everything: what may be written, and only valid content.
 */

/** Where content lives, from the project's root. */
export const CONTENT_DIR = 'src/modules/game/content';

/**
 * A kind of definition: the schema it must pass, whether there are many (a file each, by name),
 * and which of the definition's keys each file is named for (a level's, a weapon's or a drone's
 * `id`, a dress's `level`; an enemy's and a character's files are named for neither).
 */
interface ContentKind {
  schema: z.ZodType;
  many: boolean;
  namedFor?: 'id' | 'level';
}

/** Each kind of definition the dev server writes. */
const KINDS: Record<string, ContentKind> = {
  enemies: { schema: enemyDefinitionSchema, many: true },
  characters: { schema: characterDefinitionSchema, many: true },
  levels: { schema: levelDefinitionSchema, many: true, namedFor: 'id' },
  weapons: { schema: weaponDefinitionSchema, many: true, namedFor: 'id' },
  drones: { schema: droneDefinitionSchema, many: true, namedFor: 'id' },
  // What a level wears (`lib/surface.ts`): beside the levels, never in them.
  dress: { schema: levelDressSchema, many: true, namedFor: 'level' },
  squad: { schema: squadDefinitionSchema, many: false },
  camera: { schema: cameraDefinitionSchema, many: false },
  sounds: { schema: soundsDefinitionSchema, many: false },
  look: { schema: lookDefinitionSchema, many: false },
};

/** What a definition has under `key`, if anything. */
function named(data: unknown, key: string): unknown {
  return typeof data === 'object' && data !== null && key in data
    ? (data as Record<string, unknown>)[key]
    : undefined;
}

/** A file's name: lowercase letters, digits and dashes, so it can't leave its folder. */
const NAME = /^[a-z0-9][a-z0-9-]*$/;

/**
 * The file `address` is, from the project's root (`src/modules/game/content/enemies/soldier.json`),
 * or `null` for one that may not be written: an unknown kind, a name where there are not many or
 * none where there are, a name that could reach outside `content/`.
 */
export function contentPath({ kind, name }: ContentAddress): string | null {
  const known = Object.hasOwn(KINDS, kind) ? KINDS[kind] : null;
  if (!known) {
    return null;
  }
  if (!known.many) {
    return name === null ? `${CONTENT_DIR}/${kind}.json` : null;
  }

  return name !== null && NAME.test(name) ? `${CONTENT_DIR}/${kind}/${name}.json` : null;
}

export interface ContentWriteParams {
  address: ContentAddress;
  /** What was sent: a definition, not yet trusted. */
  body: unknown;
  /** The file's text as it is now, or `null` for a new file: its keys keep their order. */
  current: string | null;
}

/** What to write, and where. */
export interface ContentWritten {
  ok: true;
  path: string;
  text: string;
}

/** Why nothing is written: an HTTP status and a sentence. */
export interface ContentRefused {
  ok: false;
  status: number;
  error: string;
}

export type ContentWrite = ContentWritten | ContentRefused;

/** The JSON in `text`, or `undefined` when it isn't any. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * What saving `body` at `address` writes: the definition, checked by its kind's schema, as the text
 * of its file with its keys in the order the file has them now (`stableJson`). So a file saved
 * with one value changed differs from before in that value alone. Refused, with what is wrong:
 * an address that is not a content file, and a body that is not a valid definition.
 */
export function contentWrite({ address, body, current }: ContentWriteParams): ContentWrite {
  const path = contentPath(address);
  if (path === null) {
    return {
      ok: false,
      status: 404,
      error: `There is no content file at ${JSON.stringify(address)}.`,
    };
  }

  const parsed = KINDS[address.kind].schema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: `Not a valid definition for ${path}: \n${z.prettifyError(parsed.error)}`,
    };
  }
  const { namedFor } = KINDS[address.kind];
  if (namedFor && named(parsed.data, namedFor) !== address.name) {
    return {
      ok: false,
      status: 400,
      error: `${path} holds the definition named for its ${namedFor}: "${String(named(parsed.data, namedFor))}" is not "${address.name}".`,
    };
  }

  return {
    ok: true,
    path,
    text: stableJson(parsed.data, current === null ? undefined : parseJson(current)),
  };
}

/** A list of `ContentSave`s, at least one: what `POST /__content` is sent. */
const savesSchema = z
  .array(
    z.strictObject({
      address: z.strictObject({ kind: z.string(), name: z.string().nullable() }),
      definition: z.unknown(),
    }),
  )
  .min(1);

export interface ContentWritesParams {
  /** What was sent: a list of `ContentSave`s, not yet trusted. */
  body: unknown;
  /** A file's text as it is now (a path from the project's root), or `null` for none. */
  read: (path: string) => string | null;
}

/** Every file to write, once every one of them is valid. */
export interface ContentWritesDone {
  ok: true;
  files: ContentWritten[];
}

export type ContentWrites = ContentWritesDone | ContentRefused;

/**
 * What saving every definition in `body` writes (`contentWrite` for each), or why nothing is
 * written: all or none, so the files never disagree halfway through a save. Refused: a body that
 * is not a list of saves, two saves for one file, and the first save `contentWrite` refuses.
 */
export function contentWrites({ body, read }: ContentWritesParams): ContentWrites {
  const saves = savesSchema.safeParse(body);
  if (!saves.success) {
    return {
      ok: false,
      status: 400,
      error: `Not a list of definitions to save: \n${z.prettifyError(saves.error)}`,
    };
  }

  const files: ContentWritten[] = [];
  for (const { address, definition } of saves.data) {
    const path = contentPath(address);
    const written = contentWrite({
      address,
      body: definition,
      current: path === null ? null : read(path),
    });
    if (!written.ok) {
      return written;
    }
    if (files.some((file) => file.path === written.path)) {
      return { ok: false, status: 400, error: `${written.path} is saved twice.` };
    }
    files.push(written);
  }

  return { ok: true, files };
}
