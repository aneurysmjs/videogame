import { useCallback, useState } from 'react';
import type { Loadout, CharacterDefinition } from '@/modules/game/lib/content';
import type { LoadoutContent } from '@/modules/game/lib/loadout';
import { readPick, savePick } from '@/modules/loadout/infra/loadout.storage';
import { startingLoadout } from '@/modules/loadout/lib/startingLoadout';

export interface UseLoadoutPickParams {
  content: LoadoutContent;
  /** Who picks. */
  character: Pick<CharacterDefinition, 'id' | 'loadout'>;
}

/** The pick on the screen, and the one way to change it. */
export interface LoadoutPick {
  loadout: Loadout;
  /** Her weapons picked now, in the order of her keys: shown at once, and kept. */
  pickWeapons: (weapons: readonly string[]) => void;
}

/**
 * `character`'s pick on the screen: as it opens, her last one kept in this browser, or what of it
 * still passes, else her own (`startingLoadout`); each change is shown and kept (`savePick`), even
 * one that does not pass yet (none at all), which the screen says is too few. Read once, as the
 * screen opens: what is kept after is this screen's own.
 */
export function useLoadoutPick({ content, character }: UseLoadoutPickParams): LoadoutPick {
  const [loadout, setLoadout] = useState(() =>
    startingLoadout({ content, character, saved: readPick(character.id) }),
  );
  const { id } = character;
  const pickWeapons = useCallback(
    (weapons: readonly string[]) => {
      const next: Loadout = { character: id, weapons };
      setLoadout(next);
      savePick(next);
    },
    [id],
  );

  return { loadout, pickWeapons };
}
