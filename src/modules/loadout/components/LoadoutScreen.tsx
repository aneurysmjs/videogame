import type { FC } from 'react';
import type { PlayerDefinition } from '@/modules/game/lib/content';
import type { LoadoutContent } from '@/modules/game/lib/loadout';
import type { WeaponTuningGroups } from '@/modules/game/lib/weaponRegistry';
import { useLoadoutPick } from '@/modules/loadout/hooks/useLoadoutPick';
import { WeaponStep } from './WeaponStep';

interface LoadoutScreenProps {
  /** Every weapon there is, and who may play: the shipped content, or a test's. */
  content: LoadoutContent;
  /** Who picks. */
  character: PlayerDefinition;
  /** What the weapons' numbers are read through: the shipped tuning, or a test's. */
  tuning: WeaponTuningGroups;
}

/**
 * The screen a player picks her loadout on, before a game: her Weapons step for now, opening with
 * her last pick kept in this browser (or what of it still passes, else her own), and keeping each
 * change (`useLoadoutPick`). The flow at `/` (a step bar once there are more steps, Enter starting
 * the game with the pick) is the next phase's.
 */
export const LoadoutScreen: FC<LoadoutScreenProps> = ({ content, character, tuning }) => {
  const { loadout, pickWeapons } = useLoadoutPick({ content, character });

  return (
    <div className="mx-auto w-full max-w-5xl p-4 sm:p-6">
      <WeaponStep
        content={content}
        character={character}
        tuning={tuning}
        weapons={loadout.weapons}
        onPick={pickWeapons}
      />
    </div>
  );
};
