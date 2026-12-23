/**
 * The characters' portraits, found in `assets/portraits/`: `<character id>.webp`, a 256 px picture
 * of him captured in the workbench's Fit tab as the game draws him, shown on his card on the
 * loadout screen. Not content: his file does not name it, so a portrait changes neither the
 * content's hash nor the game server's bundle. Looked up with a glob, as the models are, so a
 * character with no file has no portrait (his card shows his first letter). The files are bundled
 * like any asset (hashed names, cached for good), and fetched only when a card shows them.
 */
const files = import.meta.glob<string>('../assets/portraits/*.webp', {
  query: '?url',
  import: 'default',
  eager: true,
});

const EXTENSION = '.webp';

/** Each character's portrait's url, by his id: only those with a file. */
export type Portraits = Readonly<Record<string, string>>;

/** `found` (path → url) by the id each file is named for. */
export function portraitsByName(found: Record<string, string>): Portraits {
  return Object.fromEntries(
    Object.entries(found).map(([path, url]) => [
      path.slice(path.lastIndexOf('/') + 1, -EXTENSION.length),
      url,
    ]),
  );
}

/** The portraits shipped, by character id. */
export const PORTRAITS: Portraits = portraitsByName(files);
