/**
 * Every recording in `assets/sounds/`, by file name (`enemy-shot.wav` → its url): what the editor
 * offers to give an enemy, and what the sound player can play by name. Found with a glob, like
 * the characters' models, so a file dropped in the folder is there at the next reload.
 */
const files = import.meta.glob<string>('../assets/sounds/*.{wav,mp3,ogg}', {
  query: '?url',
  import: 'default',
  eager: true,
});

/** `files` (path → url) by file name, in order of name. */
export function soundFilesByName(found: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(found)
      .map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1), url] as const)
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}

/** A file's name as the editor shows it: without its extension. */
export function soundLabel(file: string): string {
  return file.replace(/\.[a-z0-9]+$/i, '');
}

export const SOUND_FILES = soundFilesByName(files);
