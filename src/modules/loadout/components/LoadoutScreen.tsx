import { PlayIcon } from 'lucide-react';
import { type FC, useEffect, useId, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import type { Loadout, CharacterDefinition } from '@/modules/game/lib/content';
import type { LoadoutContent } from '@/modules/game/lib/loadout';
import { findWeapon, type WeaponTuningGroups } from '@/modules/game/lib/weaponRegistry';
import { useLoadoutPick } from '@/modules/loadout/hooks/useLoadoutPick';
import { startable } from '@/modules/loadout/lib/start';
import { weaponPickProblems } from '@/modules/loadout/lib/weaponCatalog';
import { WeaponStep } from './WeaponStep';

interface LoadoutScreenProps {
  /** Every weapon there is, and who may play: the shipped content, or a test's. */
  content: LoadoutContent;
  /** Who picks. */
  character: CharacterDefinition;
  /** What the weapons' numbers are read through: the tuning the game will play with. */
  tuning: WeaponTuningGroups;
  /** Start: a game with the pick, which keeps to her rules (`startable`). */
  onStart: (loadout: Loadout) => void;
}

/**
 * The screen a player picks her loadout on, before a game: a bar with what she carries and Start,
 * then her Weapons step (the only step for now, so no step bar). It opens with her last pick kept
 * in this browser (or what of it still passes, else her own), keeps each change
 * (`useLoadoutPick`), and hands the pick over as Start is pressed: what holds the screen plays it.
 *
 * - **Start has the focus as the screen opens**, so Enter starts a game with the pick shown. Enter
 *   on a slot or a weapon card the player moved to does that control's work, as anywhere.
 * - **A pick that may not be played** (none at all) leaves Start where it is, marked disabled but
 *   still in reach: pressed, it takes the player to key 1's slot, whose status line says what is
 *   missing.
 */
export const LoadoutScreen: FC<LoadoutScreenProps> = ({ content, character, tuning, onStart }) => {
  const { t, i18n } = useTranslation();
  const { loadout, pickWeapons } = useLoadoutPick({ content, character });
  const titleId = useId();
  const summaryId = useId();
  const screenRef = useRef<HTMLElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const list = useMemo(
    () => new Intl.ListFormat(i18n.language, { type: 'conjunction' }),
    [i18n.language],
  );
  const ready = startable(loadout, { content });
  const [problem] = ready
    ? []
    : weaponPickProblems(loadout.weapons, { content, character: character.id });
  const labels = loadout.weapons.map((id) => findWeapon(content.weapons, id)?.label ?? id);

  // As it opens (the first game of a visit, or back from one), Enter starts.
  useEffect(() => {
    startRef.current?.focus();
  }, []);

  const start = () => {
    if (ready) {
      onStart(ready);
    } else {
      // Key 1's slot, in the keys' group, which the status line describes: what the pick lacks.
      screenRef.current?.querySelector<HTMLInputElement>('input[type="radio"]')?.focus();
    }
  };

  return (
    <section
      ref={screenRef}
      aria-labelledby={titleId}
      className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pb-6 sm:px-6"
    >
      <div className="sticky top-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b bg-background/95 px-4 py-4 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1 id={titleId} className="text-xl font-semibold text-balance">
            {t('loadout.setup.title')}
          </h1>
          <p
            id={summaryId}
            className={ready ? 'text-sm text-muted-foreground' : 'text-sm text-destructive'}
          >
            {problem
              ? t(problem.message, { count: problem.count, items: list.format(problem.items) })
              : t('loadout.setup.carrying', { items: list.format(labels) })}
          </p>
        </div>
        <Button
          ref={startRef}
          size="lg"
          aria-describedby={summaryId}
          aria-disabled={ready ? undefined : true}
          onClick={start}
          className="h-11 px-5 aria-disabled:opacity-50"
        >
          <PlayIcon aria-hidden />
          {t('loadout.setup.start')}
        </Button>
      </div>
      <WeaponStep
        content={content}
        character={character}
        tuning={tuning}
        weapons={loadout.weapons}
        onPick={pickWeapons}
      />
    </section>
  );
};
