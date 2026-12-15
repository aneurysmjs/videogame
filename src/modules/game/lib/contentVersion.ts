import type { Content } from '@/modules/game/lib/content';

/**
 * Which version of the game's content a run is played with: its `content_version`. The API keeps a
 * best for each level and version, so a change that makes kills easier or harder (a new weapon, a
 * quicker enemy) starts new bests rather than being compared with the old ones.
 *
 * It is a hash of what the rules read on that level: every definition, and that level alone, so a
 * change to another level leaves its bests as they were. What the rules never read is left out:
 * names, notes and decor (`LEFT_OUT`). Anything else counts, so it can't be forgotten; when in
 * doubt, a key stays in. It comes from the content the build ships, the same on every page of a
 * build, and it is worked out here rather than kept by hand.
 */
export function contentVersion(content: Content, level: string): string {
  const played = { ...content, levels: content.levels.filter((each) => each.id === level) };

  return hash64(canonicalJson(played));
}

/** Keys whose values the rules never read: a definition's name and notes, and a level's decor. */
const LEFT_OUT: ReadonlySet<string> = new Set(['label', 'name', 'notes', 'decor']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * `value` as JSON, every object's keys sorted and `LEFT_OUT` dropped, at any depth: the same text
 * for the same data, whatever order a file has its keys in.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (isRecord(value)) {
    const keys = Object.keys(value)
      .filter((key) => !LEFT_OUT.has(key) && value[key] !== undefined)
      .sort();

    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }

  return JSON.stringify(value) ?? 'null';
}

/**
 * A 64-bit hash of `text`, as 16 lowercase hex digits: two 32-bit lanes mixed as cyrb53 mixes
 * them. Not for secrets: only to tell one content from another.
 */
export function hash64(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;

  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);

  return `${hex32(h2)}${hex32(h1)}`;
}

function hex32(value: number): string {
  return (value >>> 0).toString(16).padStart(8, '0');
}
