import { BUDGETS } from '@/modules/game/lib/budgets';

/**
 * What a character's portrait may be, and the file it is written to: the Fit tab checks a capture
 * with it before saving or downloading, and the dev server's portrait route
 * (`config/vite/contentSave.ts`, which only reads the request and writes the file) checks it again.
 * Pure, so it is tested without a server or a browser.
 */

/** Where the portraits are, from the project's root (`infra/portraits.ts` finds them there). */
export const PORTRAITS_DIR = 'src/modules/game/assets/portraits';

/** Why a portrait is refused: a key of the studio's words (`workbench.fit.portrait.<problem>`). */
export type PortraitProblem = 'not_character' | 'not_webp' | 'over_budget';

export interface PortraitWriteParams {
  /** Whose portrait: a character's id, as sent (not yet trusted). */
  id: string;
  /** The picture's bytes, as sent. */
  bytes: Uint8Array;
  /** The ids of the characters there are: only theirs have portraits. */
  characters: readonly string[];
}

/** The file to write: where, from the project's root, and its bytes. */
export interface PortraitWritten {
  ok: true;
  path: string;
  bytes: Uint8Array;
}

/** Why nothing is written: an HTTP status and what to show. */
export interface PortraitRefused {
  ok: false;
  status: number;
  problem: PortraitProblem;
}

export type PortraitWrite = PortraitWritten | PortraitRefused;

/** A file's name: lowercase letters, digits and dashes, so it can't leave its folder. */
const NAME = /^[a-z0-9][a-z0-9-]*$/;

/** The four letters at `at` in `bytes`. */
function tagAt(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(...bytes.subarray(at, at + 4));
}

/** Whether `bytes` are a WebP: a RIFF file of the WEBP kind (a browser asked for one may give a PNG). */
export function isWebp(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && tagAt(bytes, 0) === 'RIFF' && tagAt(bytes, 8) === 'WEBP';
}

/**
 * Where `id`'s portrait goes (`src/modules/game/assets/portraits/<id>.webp`) and what is written
 * there, or why it is not: an id that is no character's (an enemy has no card), bytes that are not
 * a WebP, a picture over its budget (`BUDGETS.portrait`). Nothing but that one file can be named.
 */
export function portraitWrite({ id, bytes, characters }: PortraitWriteParams): PortraitWrite {
  if (!NAME.test(id) || !characters.includes(id)) {
    return { ok: false, status: 404, problem: 'not_character' };
  }
  if (!isWebp(bytes)) {
    return { ok: false, status: 400, problem: 'not_webp' };
  }
  if (bytes.length > BUDGETS.portrait) {
    return { ok: false, status: 400, problem: 'over_budget' };
  }

  return { ok: true, path: `${PORTRAITS_DIR}/${id}.webp`, bytes };
}
