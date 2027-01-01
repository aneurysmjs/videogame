import { PlayIcon } from 'lucide-react';
import { type FC, useEffect, useId, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import type { Loadout, CharacterDefinition } from '@/modules/game/lib/content';
import { characterOf, type LoadoutContent } from '@/modules/game/lib/loadout';
import type { Tuning } from '@/modules/game/lib/tuning';
import { findWeapon, type WeaponTuningGroups } from '@/modules/game/lib/weaponRegistry';
import { useLoadoutPick } from '@/modules/loadout/hooks/useLoadoutPick';
import { dronePickProblems, dronesCounted } from '@/modules/loadout/lib/droneCatalog';
import { startable } from '@/modules/loadout/lib/start';
import { weaponPickProblems } from '@/modules/loadout/lib/weaponCatalog';
import { CharacterPicker } from './CharacterPicker';
import { DroneStep } from './DroneStep';
import { WeaponStep } from './WeaponStep';

interface LoadoutScreenProps {
  /** Every weapon and type of drone there is, and who may play: the shipped content, or a test's. */
  content: LoadoutContent;
  /** Who the screen opens on: read once, as it opens; the player may pick another on it. */
  character: CharacterDefinition;
  /** The characters' portraits' urls, by id, for their cards: the shipped ones, or a test's. */
  portraits?: Readonly<Record<string, string>>;
  /**
   * What the characters', the weapons' and the drones' numbers are read through: the tuning the
   * game will play with.
   */
  tuning: WeaponTuningGroups & Pick<Tuning, 'characters' | 'drones'>;
  /** Start: a game with the pick, which keeps to her rules (`startable`). */
  onStart: (loadout: Loadout) => void;
  /** What the button that hands the pick over says: Start unless given. */
  startLabel?: string;
}

/**
 * The screen a player picks her loadout on, before a game: a bar with what she carries and Start,
 * then her Character (from two characters: `CharacterPicker`), then her Weapons, then her Drones
 * (from two types of drone, for a character with slots: `DroneStep`). One screen, no steps. It opens on `character` with his last pick kept in this browser (or what of it still
 * passes, else his own), keeps each change (`useLoadoutPick`), and hands the pick over as Start is
 * pressed: what holds the screen plays it.
 *
 * - **Start has the focus as the screen opens**, so Enter starts a game with the pick shown. Enter
 *   on a slot or a weapon card the player moved to does that control's work, as anywhere; the
 *   arrow keys are each radio group's own (the characters, her keys).
 * - **Another character picked** shows his arsenal, his cap, his slots and his own kept pick at
 *   once: the Weapons and Drones sections are his, their chosen slots let go of.
 * - **A pick that may not be played** (no weapon, a drone slot empty) leaves Start where it is,
 *   marked disabled but still in reach: pressed, it takes the player to the first slot of the
 *   first section with a problem (key 1, or her first drone slot), whose status line says what is
 *   missing.
 */
export const LoadoutScreen: FC<LoadoutScreenProps> = ({
  content,
  character,
  portraits,
  tuning,
  onStart,
  startLabel,
}) => {
  const { t, i18n } = useTranslation();
  const { loadout, pickWeapons, pickDrones, pickCharacter } = useLoadoutPick({
    content,
    character,
  });
  const playing = characterOf(content, loadout.character);
  /** The characters' picker, and the bar naming who plays, show only where there is a choice. */
  const choosing = content.characters.length > 1;
  /**
   * The Drones section, and the bar's sentence on them, show only where there is a choice: two
   * types of drone, and a character with slots to fill.
   */
  const flying = content.drones.length > 1 && playing.carries.drones > 0;
  const titleId = useId();
  const summaryId = useId();
  const characterTitleId = useId();
  const weaponsRef = useRef<HTMLElement>(null);
  const dronesRef = useRef<HTMLElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const list = useMemo(
    () => new Intl.ListFormat(i18n.language, { type: 'conjunction' }),
    [i18n.language],
  );
  const ready = startable(loadout, { content });
  const weaponProblems = ready
    ? []
    : weaponPickProblems(loadout.weapons, { content, character: playing.id });
  // Her weapons' first: the red line says one problem, and a weapon missing matters most.
  const [problem] = ready
    ? []
    : [...weaponProblems, ...dronePickProblems(loadout.drones, { content, character: playing.id })];
  const items = list.format(
    loadout.weapons.map((id) => findWeapon(content.weapons, id)?.label ?? id),
  );
  const carrying = choosing
    ? t('loadout.setup.playing', { character: playing.label, items })
    : t('loadout.setup.carrying', { items });
  // Each type once, in the content's order, with how many slots it fills past one: "Sentinel ×2".
  // The label is content; the no-break space keeps it with its count as the line wraps.
  const squad = list.format(
    dronesCounted(loadout.drones, { content }).map(({ label, count }) =>
      count > 1 ? `${label}\u00a0×${count.toLocaleString(i18n.language)}` : label,
    ),
  );

  // As it opens (the first game of a visit, or back from one), Enter starts.
  useEffect(() => {
    startRef.current?.focus();
  }, []);

  const start = () => {
    if (ready) {
      onStart(ready);
    } else {
      // The first slot of the first section with a problem (key 1, or her first drone slot), in its
      // slots' group, which the status line describes: what the pick lacks.
      const section = weaponProblems.length === 0 && flying ? dronesRef : weaponsRef;
      section.current?.querySelector<HTMLInputElement>('input[type="radio"]')?.focus();
    }
  };

  return (
    <section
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
              : flying
                ? `${carrying} ${t('loadout.setup.drones', { items: squad })}`
                : carrying}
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
          {startLabel ?? t('loadout.setup.start')}
        </Button>
      </div>
      {choosing && (
        <section aria-labelledby={characterTitleId} className="flex flex-col gap-6">
          <div className="flex flex-col gap-1">
            <h2 id={characterTitleId} className="text-lg font-medium">
              {t('loadout.character.title')}
            </h2>
            <p className="text-sm text-pretty text-muted-foreground">
              {flying
                ? t('loadout.character.description_drones')
                : t('loadout.character.description')}
            </p>
          </div>
          <CharacterPicker
            content={content}
            tuning={tuning}
            portraits={portraits}
            value={playing.id}
            onPick={pickCharacter}
            labelledBy={characterTitleId}
          />
        </section>
      )}
      <WeaponStep
        key={playing.id}
        ref={weaponsRef}
        content={content}
        character={playing}
        tuning={tuning}
        weapons={loadout.weapons}
        onPick={pickWeapons}
      />
      {flying && (
        <DroneStep
          // His own, as the Weapons section is, under a key of its own beside it.
          key={`drones:${playing.id}`}
          ref={dronesRef}
          content={content}
          character={playing}
          tuning={tuning}
          drones={loadout.drones}
          onPick={pickDrones}
        />
      )}
    </section>
  );
};
