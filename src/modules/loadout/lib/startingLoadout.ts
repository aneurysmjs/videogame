import type { CharacterDefinition, Content, Loadout } from '@/modules/game/lib/content';
import {
  defaultCharacter,
  defaultLoadout,
  findCharacter,
  type LoadoutContent,
  type LoadoutPart,
  type LoadoutProblem,
  loadoutProblems,
} from '@/modules/game/lib/loadout';
import type { SavedPick } from '@/modules/loadout/infra/loadout.schema';

/**
 * The loadout the screen opens with: the player's last pick, or what of it still passes, else her
 * own; and the character it opens on: the one picked last, else the first. A pick kept from before
 * may no longer pass (a weapon gone from her arsenal, a lower cap, a second beam, a type of drone
 * gone, fewer slots): what still passes is kept rather than all of it lost, by the one rule
 * (`loadoutProblems`), never a second copy of it. Her weapons and her drones are held each on its
 * own: what is wrong with one never loses the other.
 */

export interface KeptLoadoutParams {
  content: LoadoutContent;
}

/** One kind of thing a loadout carries: her weapons or her drones. */
type CarriedPart = Exclude<LoadoutPart, 'character'>;

interface KeptPartParams extends KeptLoadoutParams {
  part: CarriedPart;
}

/** What `loadoutProblems` finds wrong with `part` of `loadout`, and nothing of its other parts. */
function partProblems(loadout: Loadout, { content, part }: KeptPartParams): LoadoutProblem[] {
  return loadoutProblems(loadout, { content }).filter((problem) => problem.part === part);
}

/**
 * What of `part` of `loadout` still passes: each of its ids in order, kept while `loadoutProblems`
 * finds nothing wrong with that part of those kept but that they are too few (so a type of drone
 * gone is dropped, and her drones are trimmed to her slots). `null` when what is left is too few
 * still: no weapon at all, fewer drones than her slots.
 */
function keptPart(loadout: Loadout, { content, part }: KeptPartParams): readonly string[] | null {
  const kept = loadout[part].reduce<readonly string[]>((so, id) => {
    const tried = [...so, id];
    const problems = partProblems({ ...loadout, [part]: tried }, { content, part });

    return problems.every(({ check }) => check === 'tooFew') ? tried : so;
  }, []);

  return partProblems({ ...loadout, [part]: kept }, { content, part }).length === 0 ? kept : null;
}

/**
 * What of `loadout` still passes: each of its weapons in order, and each of its drones, each part
 * as `keptPart` keeps it. `null` when its character is none of the content's, or when what is left
 * of a part is no part she may play (no weapon at all, too few drones).
 */
export function keptLoadout(loadout: Loadout, { content }: KeptLoadoutParams): Loadout | null {
  if (!findCharacter(content, loadout.character)) {
    return null;
  }
  const weapons = keptPart(loadout, { content, part: 'weapons' });
  const drones = keptPart(loadout, { content, part: 'drones' });

  return weapons && drones ? { ...loadout, weapons, drones } : null;
}

export interface StartingLoadoutParams {
  content: LoadoutContent;
  /** Who picks. */
  character: Pick<CharacterDefinition, 'id' | 'loadout'>;
  /** Her pick kept from before (`readPick`), or `null`. */
  saved: SavedPick | null;
}

/**
 * What the screen shows `character` first, each part on its own. Her weapons: what of her saved
 * pick's still passes; else what of her own loadout's does (her file's four, held to her cap of
 * two, are her first two until her file's comes within it); else none, which the screen says is too
 * few. Her drones: what of her saved pick's still passes, trimmed to her slots; else, too few (more
 * slots now, a type gone, or a pick kept before drones were), her own: so they always pass while
 * her file's do (`contentProblems`), and a problem with them is one made on the screen (a slot
 * emptied), which the Drones section says, never one she opens on.
 */
export function startingLoadout({ content, character, saved }: StartingLoadoutParams): Loadout {
  const own = defaultLoadout(character);
  const kept = (part: CarriedPart, ids: readonly string[] | undefined) =>
    ids === undefined ? null : keptPart({ ...own, [part]: ids }, { content, part });

  return {
    character: character.id,
    weapons: kept('weapons', saved?.weapons) ?? kept('weapons', own.weapons) ?? [],
    drones: kept('drones', saved?.drones) ?? kept('drones', own.drones) ?? [],
  };
}

export interface StartingCharacterParams {
  /** Who may play. */
  content: Pick<Content, 'characters'>;
  /** The character picked last, by her id (`readLastCharacter`), or `null`. */
  saved: string | null;
}

/**
 * Who the screen opens on: the character picked last while the content still has her, else the
 * first (`defaultCharacter`).
 */
export function startingCharacter({
  content,
  saved,
}: StartingCharacterParams): CharacterDefinition {
  return (saved === null ? null : findCharacter(content, saved)) ?? defaultCharacter(content);
}
