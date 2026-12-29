import { BLOCK_KINDS, type BlockKind } from '@/modules/game/lib/level';
import { type Dressing, dressOf, type LevelDress } from '@/modules/game/lib/surface';

/**
 * What the Level tab does to a level's dress (`lib/surface.ts`): which surface its floor and
 * each kind of its blocks wear. Pure: the tab shows the result, and Export and Save to project
 * take it to `content/dress/<level>.json` (`dressChanges`, `lib/contentDiff.ts`).
 */

/** What of a level wears a surface: its floor, or its blocks of one kind. */
export type Wearer = 'floor' | BlockKind;

/** Each of them, in the order the tab lists them. */
export const WEARERS: readonly Wearer[] = ['floor', ...BLOCK_KINDS];

/** The surface `wearer` wears in `dress`, by id, or `null` for none. */
export function wornBy(dress: LevelDress, wearer: Wearer): string | null {
  return wearer === 'floor' ? dress.floor : dress.blocks[wearer];
}

/** `dress` with `wearer` in `surface` (`null`: plain again). */
export function dressedIn(dress: LevelDress, wearer: Wearer, surface: string | null): LevelDress {
  return wearer === 'floor'
    ? { ...dress, floor: surface }
    : { ...dress, blocks: { ...dress.blocks, [wearer]: surface } };
}

/** What `level` wears in `dressing`, with `wearer` in `surface`: the dressing with that dress. */
export interface WearParams {
  level: string;
  wearer: Wearer;
  surface: string | null;
}

/** `dressing` with `level`'s `wearer` in `surface`: its dress changed, or made if it had none. */
export function wear(dressing: Dressing, { level, wearer, surface }: WearParams): Dressing {
  const next = dressedIn(dressOf(dressing, level), wearer, surface);
  const others = dressing.dress.filter((each) => each.level !== level);

  return {
    ...dressing,
    dress: [...others, next].sort((a, b) => a.level.localeCompare(b.level)),
  };
}
