import { useCallback, useState } from 'react';
import type { Loadout, CharacterDefinition } from '@/modules/game/lib/content';
import { characterOf, type LoadoutContent } from '@/modules/game/lib/loadout';
import { readPick, saveLastCharacter, savePick } from '@/modules/loadout/infra/loadout.storage';
import { startingLoadout } from '@/modules/loadout/lib/startingLoadout';

export interface UseLoadoutPickParams {
  content: LoadoutContent;
  /** Who picks as the screen opens. */
  character: Pick<CharacterDefinition, 'id' | 'loadout'>;
}

/** The pick on the screen, and the ways to change it. */
export interface LoadoutPick {
  loadout: Loadout;
  /**
   * Her weapons picked now, in the order of her keys: shown at once, and kept as hers, with her
   * drones as they are.
   */
  pickWeapons: (weapons: readonly string[]) => void;
  /**
   * Her drones picked now, by their types' ids, a slot each: shown at once, and kept as hers, with
   * her weapons as they are.
   */
  pickDrones: (drones: readonly string[]) => void;
  /**
   * Another character, by id: the pick becomes his own, kept or not, and he is kept as the
   * character picked last. The one already picked changes nothing.
   */
  pickCharacter: (id: string) => void;
}

/**
 * The pick on the screen: as it opens, `character`'s last one kept in this browser, or what of it
 * still passes, else her own (`startingLoadout`); each change is shown and kept (`savePick`), even
 * one that does not pass yet (none at all), which the screen says is too few. Read once, as the
 * screen opens: what is kept after is this screen's own.
 *
 * Each character keeps his own weapons and drones: a switch opens on the new one's kept pick, read
 * again then, held the same way, and never carries over the weapons or drones of the one before.
 */
export function useLoadoutPick({ content, character }: UseLoadoutPickParams): LoadoutPick {
  const [loadout, setLoadout] = useState(() =>
    startingLoadout({ content, character, saved: readPick(character.id) }),
  );
  const picked = loadout.character;
  const pickWeapons = useCallback(
    (weapons: readonly string[]) => {
      const next: Loadout = { ...loadout, weapons };
      setLoadout(next);
      savePick(next);
    },
    [loadout],
  );
  const pickDrones = useCallback(
    (drones: readonly string[]) => {
      const next: Loadout = { ...loadout, drones };
      setLoadout(next);
      savePick(next);
    },
    [loadout],
  );
  const pickCharacter = useCallback(
    (id: string) => {
      if (id === picked) {
        return;
      }
      const next = characterOf(content, id);
      setLoadout(startingLoadout({ content, character: next, saved: readPick(id) }));
      saveLastCharacter(id);
    },
    [content, picked],
  );

  return { loadout, pickWeapons, pickDrones, pickCharacter };
}
