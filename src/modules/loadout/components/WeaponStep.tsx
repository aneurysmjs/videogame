import { type FC, type Ref, useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { CharacterDefinition } from '@/modules/game/lib/content';
import { type LoadoutContent, loadoutRulesOf } from '@/modules/game/lib/loadout';
import type { WeaponTuningGroups } from '@/modules/game/lib/weaponRegistry';
import {
  type WeaponGroup,
  weaponCatalog,
  weaponPickProblems,
} from '@/modules/loadout/lib/weaponCatalog';
import { WEAPON_STATS } from '@/modules/loadout/lib/weaponStats';
import { type PickerText, SlotPicker } from './SlotPicker';

/** Her weapons' words in the picker: her keys, and the groups of what they fire. */
const WEAPON_TEXT: PickerText<WeaponGroup> = {
  slots: 'loadout.weapons.slots',
  slot: 'loadout.weapons.slot',
  next: 'loadout.weapons.next',
  remove: 'loadout.weapons.remove',
  move: 'loadout.weapons.move',
  groups: {
    rifles: { title: 'loadout.group.rifles', description: 'loadout.group.rifles_text' },
    launchers: { title: 'loadout.group.launchers', description: 'loadout.group.launchers_text' },
    explosives: {
      title: 'loadout.group.explosives',
      description: 'loadout.group.explosives_text',
    },
    energy: { title: 'loadout.group.energy', description: 'loadout.group.energy_text' },
  },
};

interface WeaponStepProps {
  /** Every weapon there is, and who may play. */
  content: LoadoutContent;
  /** Who picks: her arsenal is offered, up to her cap. */
  character: CharacterDefinition;
  /** What the weapons' numbers are read through. */
  tuning: WeaponTuningGroups;
  /** Her weapons picked now, by id, in the order of her keys. */
  weapons: readonly string[];
  onPick: (weapons: readonly string[]) => void;
  /** The step's section: key 1's slot is its first radio. */
  ref?: Ref<HTMLElement>;
}

/**
 * The setup's Weapons step: her arsenal in groups (`weaponCatalog`), her keys as slots under her
 * rules (`loadoutRulesOf`), and what is wrong with the pick as the one rule says
 * (`weaponPickProblems`). It keeps no pick of its own: what holds it keeps it.
 */
export const WeaponStep: FC<WeaponStepProps> = ({
  content,
  character,
  tuning,
  weapons,
  onPick,
  ref,
}) => {
  const { t } = useTranslation();
  const titleId = useId();
  const catalog = useMemo(
    () => weaponCatalog({ content, character, tuning }),
    [content, character, tuning],
  );
  const rules = loadoutRulesOf(character).weapons;
  const problems = weaponPickProblems(weapons, { content, character: character.id });

  return (
    <section ref={ref} aria-labelledby={titleId} className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 id={titleId} className="text-lg font-medium">
          {t('loadout.weapons.title')}
        </h2>
        <p className="text-sm text-pretty text-muted-foreground">
          {t('loadout.weapons.description', { count: rules.max })}
        </p>
      </div>
      <SlotPicker
        catalog={catalog}
        rules={rules}
        picked={weapons}
        onPick={onPick}
        stats={WEAPON_STATS}
        text={WEAPON_TEXT}
        problems={problems}
      />
    </section>
  );
};
