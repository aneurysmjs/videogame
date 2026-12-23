import { memo } from 'react';
import type { Control, Path } from 'react-hook-form';
import { FieldGroup } from '@/components/ui/field';
import { DEFAULT_TUNING } from '@/modules/game/infra/content';
import type { EnemyType } from '@/modules/game/lib/enemies';
import {
  type Tuning,
  type TuningField,
  TUNING_FIELDS,
  type TuningGroup,
  type WeaponGroup,
} from '@/modules/game/lib/tuning';
import { SettingSlider } from '@/modules/studio/components/SettingSlider';

type TuningPanelProps = {
  control: Control<Tuning>;
  /** Rows of the group not shown, by key: settings nothing reads for this one (none, unless given). */
  omit?: readonly string[];
} & (
  | { group: Exclude<TuningGroup, 'characters' | 'drones' | 'enemies' | WeaponGroup>; type?: never }
  /** The characters' group holds every character's settings: these are `type`'s (her id). */
  | { group: 'characters'; type: string }
  /** The drones' group holds every type of drone's settings: these are `type`'s (its id). */
  | { group: 'drones'; type: string }
  /** The enemies' group holds every type's settings: these are `type`'s. */
  | { group: 'enemies'; type: EnemyType }
  /**
   * The weapons' groups (`WEAPON_GROUPS`) hold each weapon's settings: these are `type`'s (a
   * weapon's id: a launcher's for the launchers', one with a magazine for the magazines'…).
   */
  | { group: WeaponGroup; type: string }
);

/** No row left out. */
const NONE: readonly string[] = [];

/**
 * The sliders for one group of settings (one character, the squad, one type of drone, one type
 * of enemy, one weapon, its magazine, its recoil, a launcher's rockets, a grenade launcher's grenades), each
 * with its own reset.
 */
export const TuningPanel = memo<TuningPanelProps>(function TuningPanel({
  group,
  type,
  control,
  omit = NONE,
}) {
  const path = type === undefined ? group : `${group}.${type}`;
  const defaults = (type === undefined
    ? DEFAULT_TUNING[group]
    : DEFAULT_TUNING[group][type]) as unknown as Record<string, number>;

  return (
    <FieldGroup className="gap-5">
      {(TUNING_FIELDS[group] as readonly TuningField[])
        .filter((field) => !omit.includes(field.key))
        .map((field) => (
          <SettingSlider<Tuning>
            key={field.key}
            name={`${path}.${field.key}` as Path<Tuning>}
            field={field}
            defaultValue={defaults[field.key]}
            control={control}
          />
        ))}
    </FieldGroup>
  );
});
