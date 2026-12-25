import type { Content } from '@/modules/game/lib/content';
import type { DroneKinds } from '@/modules/game/lib/drones';
import type { Tuning } from '@/modules/game/lib/tuning';
import {
  droneWeaponOf,
  tunedWeapon,
  type WeaponTuningGroups,
} from '@/modules/game/lib/weaponRegistry';

/*
 * A module of its own, not the step's (`lib/game.ts`, whose tables keep what it makes:
 * `fighterTablesOf`, `lib/step/tables.ts`), though the step is what reads it most: the loadout
 * screen reads it too (each type's numbers on its card), and importing it from `lib/game.ts` put
 * the whole step in the first page a player loads.
 */

export interface DroneKindsParams {
  /** The types of drone, and the weapons they carry. */
  content: Pick<Content, 'drones' | 'weapons'>;
  /** Each type's settings, and what each weapon does. */
  tuning: Pick<Tuning, 'drones'> & WeaponTuningGroups;
}

/**
 * The types of drone as the rules take them (`DroneKind`), by id: each definition's capabilities
 * (`movement`, `targeting`, `interceptors`, `abilities`), with its settings from `tuning` (what the editor has made
 * of them), or its own where `tuning` has none, and the weapon it carries as tuned (`tunedWeapon`:
 * what its shots do, how often it fires), as the enemies' roster has (`rosterOf`).
 */
export function droneKindsOf({ content, tuning }: DroneKindsParams): DroneKinds {
  return Object.fromEntries(
    content.drones.map((definition) => {
      const { id, tuning: own, movement, targeting, interceptors, abilities } = definition;
      const carried = droneWeaponOf(definition, content.weapons);
      const tuned = carried && tunedWeapon(carried, tuning);

      return [
        id,
        {
          id,
          tuning: tuning.drones[id] ?? own,
          movement,
          targeting,
          interceptors,
          abilities,
          weapon: tuned && { tuning: tuned.tuning, fire: tuned.fire },
        },
      ];
    }),
  );
}
