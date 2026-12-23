import { type FC, type Ref, useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { CharacterDefinition } from '@/modules/game/lib/content';
import type { DroneRole } from '@/modules/game/lib/drones';
import { type LoadoutContent, loadoutRulesOf } from '@/modules/game/lib/loadout';
import {
  type DroneCatalogParams,
  droneCatalog,
  dronePickProblems,
} from '@/modules/loadout/lib/droneCatalog';
import { DRONE_STATS } from '@/modules/loadout/lib/droneStats';
import { type PickerText, SlotPicker } from './SlotPicker';

/**
 * Her drones' words in the picker: her slots, and a group for every role there is, so a new type
 * of any role needs no code. Places in her drones mean nothing, so there is no ← button, and no
 * words for one.
 */
const DRONE_TEXT: PickerText<DroneRole> = {
  slots: 'loadout.drones.slots',
  slot: 'loadout.drones.slot',
  next: 'loadout.drones.next',
  remove: 'loadout.drones.remove',
  groups: {
    assault: { title: 'loadout.role.assault', description: 'loadout.role.assault_text' },
    defense: { title: 'loadout.role.defense', description: 'loadout.role.defense_text' },
    support: { title: 'loadout.role.support', description: 'loadout.role.support_text' },
    recon: { title: 'loadout.role.recon', description: 'loadout.role.recon_text' },
    heavy: { title: 'loadout.role.heavy', description: 'loadout.role.heavy_text' },
    utility: { title: 'loadout.role.utility', description: 'loadout.role.utility_text' },
  },
};

interface DroneStepProps {
  /** Every type of drone there is, and who may play. */
  content: LoadoutContent;
  /** Who picks: as many drones as her slots. */
  character: CharacterDefinition;
  /** What the drones' numbers are read through. */
  tuning: DroneCatalogParams['tuning'];
  /** Her drones picked now, by their types' ids, a slot each. */
  drones: readonly string[];
  onPick: (drones: readonly string[]) => void;
  /** The section: her first slot is its first radio. */
  ref?: Ref<HTMLElement>;
}

/**
 * The setup's Drones section: every type of drone in groups by role (`droneCatalog`), her slots
 * under her rules (`loadoutRulesOf`: as many as her slots, no fewer, a type in as many as wanted,
 * in no order), and what is wrong with the pick as the one rule says (`dronePickProblems`). Each
 * card has the type's letter, its numbers and what it does. It keeps no pick of its own: what
 * holds it keeps it.
 */
export const DroneStep: FC<DroneStepProps> = ({
  content,
  character,
  tuning,
  drones,
  onPick,
  ref,
}) => {
  const { t } = useTranslation();
  const titleId = useId();
  const catalog = useMemo(() => droneCatalog({ content, tuning }), [content, tuning]);
  const rules = loadoutRulesOf(character).drones;
  const problems = dronePickProblems(drones, { content, character: character.id });

  return (
    <section ref={ref} aria-labelledby={titleId} className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 id={titleId} className="text-lg font-medium">
          {t('loadout.drones.title')}
        </h2>
        <p className="text-sm text-pretty text-muted-foreground">
          {t('loadout.drones.description', { count: rules.max })}
        </p>
      </div>
      <SlotPicker
        catalog={catalog}
        rules={rules}
        picked={drones}
        onPick={onPick}
        stats={DRONE_STATS}
        text={DRONE_TEXT}
        problems={problems}
        letterTiles
      />
    </section>
  );
};
