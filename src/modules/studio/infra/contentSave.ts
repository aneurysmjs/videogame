import { CHARACTER_FILES, ENEMY_FILES } from '@/modules/game/infra/content';
import {
  type ContentAddress,
  CONTENT_ROUTE,
  type ContentSave,
  PORTRAIT_ROUTE,
} from '@/modules/studio/infra/contentRoute';
import type { ContentChange } from '@/modules/studio/lib/contentDiff';

/**
 * The editor's two ways out for what it has changed (`contentChanges`): Export, text to paste
 * anywhere, and Save to project, which sends the changed definitions to the dev server to write
 * into their files (`config/vite/contentSave.ts`).
 */

/** Which file a changed definition goes back to. */
export function changeAddress(change: ContentChange): ContentAddress {
  switch (change.kind) {
    case 'characters':
      return { kind: 'characters', name: CHARACTER_FILES[change.id] ?? change.id };
    case 'enemies':
      return { kind: 'enemies', name: ENEMY_FILES[change.id] ?? change.id };
    case 'drones':
    case 'levels':
    case 'weapons':
    case 'dress':
      return { kind: change.kind, name: change.id };
    default:
      return { kind: change.kind, name: null };
  }
}

/** The file a change goes to, from `content/` (`enemies/soldier.json`), for people to read. */
export function changeFile(change: ContentChange): string {
  const { kind, name } = changeAddress(change);

  return name === null ? `${kind}.json` : `${kind}/${name}.json`;
}

/**
 * The changed definitions as one JSON text, by the file each belongs in (`content/…`): what
 * Export copies. Works anywhere, the deployed site included.
 */
export function exportChanges(changes: readonly ContentChange[]): string {
  return `${JSON.stringify(
    Object.fromEntries(changes.map((change) => [changeFile(change), change.definition])),
    null,
    2,
  )}\n`;
}

/** How a request is sent: `fetch`, or a stand-in in tests. */
export type Post = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Save every change to its file through the dev server, all in one request: the server writes
 * them all or, if it refuses one, none. Throws with what it said when it refuses.
 */
export async function saveChanges(
  changes: readonly ContentChange[],
  post: Post = (url, init) => fetch(url, init),
): Promise<void> {
  const saves: ContentSave[] = changes.map((change) => ({
    address: changeAddress(change),
    definition: change.definition,
  }));
  const response = await post(CONTENT_ROUTE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(saves),
  });

  if (!response.ok) {
    const { error } = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(`Nothing was saved: ${error ?? response.statusText}`);
  }
}

/** Writes a character's portrait into the project (the dev server's), resolving with its file. */
export type SavePortrait = (id: string, picture: Blob) => Promise<string>;

/**
 * Save `picture` as character `id`'s portrait through the dev server, its bytes as the body,
 * resolving with the file it wrote (from the project's root). Throws with what it said when it
 * refuses: a `PortraitProblem` (`not_webp`…), or why it failed.
 */
export async function savePortrait(
  id: string,
  picture: Blob,
  post: Post = (url, init) => fetch(url, init),
): Promise<string> {
  const response = await post(`${PORTRAIT_ROUTE}?character=${encodeURIComponent(id)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/webp' },
    body: picture,
  });
  const answer = (await response.json().catch(() => ({}))) as { path?: string; error?: string };

  if (!response.ok || answer.path === undefined) {
    throw new Error(answer.error ?? response.statusText);
  }

  return answer.path;
}
