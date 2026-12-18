import {
  type CameraDefinition,
  type Content,
  type DronesDefinition,
  type EnemyDefinition,
  type LevelDefinition,
  type PlayerDefinition,
  tunedWeapon,
  type WeaponDefinition,
} from '@/modules/game/lib/content';
import type { EnemyType } from '@/modules/game/lib/enemies';
import { sameData } from '@/modules/game/lib/stableJson';
import type { Tuning } from '@/modules/game/lib/tuning';

/**
 * What the editor has changed, as content: the definitions with its tuning in them, and which of
 * them differ from the project's. Export copies those; Save writes them back to their files. So
 * the values tuned in the editor are the ones that ship.
 */

/**
 * `content` with `tuning` in it: each definition's own settings (an enemy's sounds, a weapon's
 * shots, fire rate, magazine, recoil, handling, aim and switch, a launcher's rockets, a grenade
 * launcher's grenades and its salvo).
 */
export function tunedContent(content: Content, tuning: Tuning): Content {
  return {
    ...content,
    player: { ...content.player, tuning: tuning.character },
    drones: { ...content.drones, tuning: tuning.drones },
    enemies: content.enemies.map((definition) => ({
      ...definition,
      tuning: tuning.enemies[definition.id] ?? definition.tuning,
      sounds: tuning.enemySounds[definition.id] ?? definition.sounds,
    })),
    // Each weapon as the game plays it (`tunedWeapon`), its fire rate included.
    weapons: content.weapons.map((definition) => {
      const {
        tuning: shots,
        fire,
        hitscan,
        magazine,
        heat,
        recoil,
        handling,
        aim,
        switch: switching,
        launcher,
        grenade,
        salvo,
      } = tunedWeapon(definition, tuning);

      return {
        ...definition,
        tuning: shots,
        fire,
        ...(hitscan ? { hitscan } : {}),
        ...(magazine ? { magazine } : {}),
        ...(heat ? { heat } : {}),
        ...(recoil ? { recoil } : {}),
        ...(handling ? { handling } : {}),
        ...(aim ? { aim } : {}),
        ...(switching ? { switch: switching } : {}),
        ...(launcher ? { launcher } : {}),
        ...(grenade ? { grenade } : {}),
        ...(salvo ? { salvo } : {}),
      };
    }),
  };
}

/** A type of enemy whose definition changed. */
export interface EnemyChange {
  kind: 'enemies';
  id: EnemyType;
  definition: EnemyDefinition;
}

/** The player's definition, changed. */
export interface PlayerChange {
  kind: 'player';
  definition: PlayerDefinition;
}

/** The drones' definition, changed. */
export interface DronesChange {
  kind: 'drones';
  definition: DronesDefinition;
}

/** The camera's definition, changed. */
export interface CameraChange {
  kind: 'camera';
  definition: CameraDefinition;
}

/** A weapon whose definition changed: its file is named for its id. */
export interface WeaponChange {
  kind: 'weapons';
  id: string;
  definition: WeaponDefinition;
}

/** A level, changed or new: its file is named for its id. */
export interface LevelChange {
  kind: 'levels';
  id: string;
  definition: LevelDefinition;
}

/** A definition that differs from the project's, as it is now. */
export type ContentChange =
  | EnemyChange
  | PlayerChange
  | DronesChange
  | CameraChange
  | WeaponChange
  | LevelChange;

/**
 * The definitions in `after` that differ from the same ones in `before` (the project's), in the
 * order the editor shows them: the player, the drones, the camera, each type of enemy, each
 * weapon, then each level. A type or a weapon `before` does not have is left out: the editor only changes what
 * exists. A level is not: the workbench's level editor draws new ones, and a new level is a new
 * file.
 */
export function contentChanges(before: Content, after: Content): ContentChange[] {
  const changes: ContentChange[] = [];

  if (!sameData(before.player, after.player)) {
    changes.push({ kind: 'player', definition: after.player });
  }
  if (!sameData(before.drones, after.drones)) {
    changes.push({ kind: 'drones', definition: after.drones });
  }
  if (!sameData(before.camera, after.camera)) {
    changes.push({ kind: 'camera', definition: after.camera });
  }
  for (const definition of after.enemies) {
    const was = before.enemies.find((each) => each.id === definition.id);
    if (was && !sameData(was, definition)) {
      changes.push({ kind: 'enemies', id: definition.id, definition });
    }
  }
  for (const definition of after.weapons) {
    const was = before.weapons.find((each) => each.id === definition.id);
    if (was && !sameData(was, definition)) {
      changes.push({ kind: 'weapons', id: definition.id, definition });
    }
  }
  for (const definition of after.levels) {
    const was = before.levels.find((each) => each.id === definition.id);
    if (!was || !sameData(was, definition)) {
      changes.push({ kind: 'levels', id: definition.id, definition });
    }
  }

  return changes;
}
