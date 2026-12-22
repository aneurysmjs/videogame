import type {
  CharacterDefinition,
  Content,
  DefaultLoadout,
  Loadout,
} from '@/modules/game/lib/content';
import {
  defaultCharacter,
  defaultLoadout,
  findCharacter,
  type LoadoutContent,
  loadoutProblems,
} from '@/modules/game/lib/loadout';

/**
 * The loadout the screen opens with: the player's last pick, or what of it still passes, else her
 * own; and the character it opens on: the one picked last, else the first. A pick kept from before may no longer pass (a weapon gone from her arsenal, a lower cap, a
 * second beam): what still passes is kept rather than all of it lost, by the one rule
 * (`loadoutProblems`), never a second copy of it.
 */

export interface KeptLoadoutParams {
  content: LoadoutContent;
}

/**
 * What of `loadout` still passes: each of its weapons in order, kept while `loadoutProblems` finds
 * nothing wrong with those kept but that they are too few. `null` when its character is none of
 * the content's, or when what is left is no loadout she may play (none at all).
 */
export function keptLoadout(loadout: Loadout, { content }: KeptLoadoutParams): Loadout | null {
  if (!findCharacter(content, loadout.character)) {
    return null;
  }
  const weapons = loadout.weapons.reduce<readonly string[]>((kept, id) => {
    const tried = [...kept, id];
    const problems = loadoutProblems({ ...loadout, weapons: tried }, { content });

    return problems.every(({ check }) => check === 'tooFew') ? tried : kept;
  }, []);
  const kept = { ...loadout, weapons };

  return loadoutProblems(kept, { content }).length === 0 ? kept : null;
}

export interface StartingLoadoutParams {
  content: LoadoutContent;
  /** Who picks. */
  character: Pick<CharacterDefinition, 'id' | 'loadout'>;
  /** Her pick kept from before (`readPick`), or `null`. */
  saved: DefaultLoadout | null;
}

/**
 * What the screen shows `character` first: what of her saved pick still passes (`keptLoadout`);
 * else what of her own loadout does (her file's four, held to her cap of two, are her first two
 * until her file's comes within it); else none, which the screen says is too few.
 */
export function startingLoadout({ content, character, saved }: StartingLoadoutParams): Loadout {
  const fromSaved = saved ? keptLoadout({ ...saved, character: character.id }, { content }) : null;

  return (
    fromSaved ??
    keptLoadout(defaultLoadout(character), { content }) ?? { character: character.id, weapons: [] }
  );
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
