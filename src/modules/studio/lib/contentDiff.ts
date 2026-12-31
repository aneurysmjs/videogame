import {
  type CameraDefinition,
  type CharacterDefinition,
  type Content,
  type DroneDefinition,
  type EnemyDefinition,
  type LevelDefinition,
  type SquadDefinition,
  type WeaponDefinition,
} from '@/modules/game/lib/content';
import type { EnemyType } from '@/modules/game/lib/enemies';
import { type Look, type LookDefinition, sameLook } from '@/modules/game/lib/look';
import { sameData } from '@/modules/game/lib/stableJson';
import { type Dressing, isPlain, type LevelDress } from '@/modules/game/lib/surface';
import type { Tuning } from '@/modules/game/lib/tuning';
import { findWeapon, tunedDefinition } from '@/modules/game/lib/weaponRegistry';

/**
 * What the editor has changed, as content: the definitions with its tuning in them, and which of
 * them differ from the project's. Export copies those; Save writes them back to their files. So
 * the values tuned in the editor are the ones that ship.
 */

/**
 * `content` with `tuning` in it: each definition's own settings (a character's, a drone's, the
 * squad's, an enemy's and its sounds; a weapon's
 * every part as the game plays it, `tunedDefinition`: its shots, fire rate, hitscan, magazine,
 * heat, recoil, handling, aim and switch, a launcher's rockets, a grenade's own part, its blast's
 * shape, its shrapnel, its salvo, its throw and its plant).
 */
export function tunedContent(content: Content, tuning: Tuning): Content {
  return {
    ...content,
    characters: content.characters.map((definition) => ({
      ...definition,
      tuning: tuning.characters[definition.id] ?? definition.tuning,
    })),
    drones: content.drones.map((definition) => ({
      ...definition,
      tuning: tuning.drones[definition.id] ?? definition.tuning,
    })),
    squad: { ...content.squad, tuning: tuning.squad },
    enemies: content.enemies.map((definition) => ({
      ...definition,
      tuning: tuning.enemies[definition.id] ?? definition.tuning,
      sounds: tuning.enemySounds[definition.id] ?? definition.sounds,
    })),
    // Each weapon as the game plays it, every part `tunedWeapon` gives written (`tunedDefinition`):
    // a part added to it cannot be left out of what is saved, as the fire rate once was.
    weapons: content.weapons.map((definition) => tunedDefinition(definition, tuning)),
  };
}

/** A type of enemy whose definition changed. */
export interface EnemyChange {
  kind: 'enemies';
  id: EnemyType;
  definition: EnemyDefinition;
}

/** A character whose definition changed: its file is `CHARACTER_FILES`'. */
export interface CharacterChange {
  kind: 'characters';
  id: string;
  definition: CharacterDefinition;
}

/** What the squad shares, changed. */
export interface SquadChange {
  kind: 'squad';
  definition: SquadDefinition;
}

/** A type of drone whose definition changed: its file is named for its id. */
export interface DroneChange {
  kind: 'drones';
  id: string;
  definition: DroneDefinition;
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

/** The look of the picture, changed: a file of its own (`look.json`), in no `Content`. */
export interface LookChange {
  kind: 'look';
  definition: LookDefinition;
}

/** What a level wears, changed or new: a file of its own (`dress/<level>.json`), in no `Content`. */
export interface DressChange {
  kind: 'dress';
  /** The level's id: its file's name. */
  id: string;
  definition: LevelDress;
}

/** A definition that differs from the project's, as it is now. */
export type ContentChange =
  | EnemyChange
  | CharacterChange
  | SquadChange
  | DroneChange
  | CameraChange
  | WeaponChange
  | LevelChange
  | LookChange
  | DressChange;

/**
 * The definitions in `after` that differ from the same ones in `before` (the project's), in the
 * order the editor shows them: each character, the squad, each type of drone, the camera, each
 * type of enemy, each weapon, then each level. A character, a type or a weapon `before` does not
 * have is left out:
 * the editor only changes what exists. A level is not: the workbench's level editor draws new ones, and a new level is a new
 * file.
 */
export function contentChanges(before: Content, after: Content): ContentChange[] {
  const changes: ContentChange[] = [];

  for (const definition of after.characters) {
    const was = before.characters.find((each) => each.id === definition.id);
    if (was && !sameData(was, definition)) {
      changes.push({ kind: 'characters', id: definition.id, definition });
    }
  }
  if (!sameData(before.squad, after.squad)) {
    changes.push({ kind: 'squad', definition: after.squad });
  }
  for (const definition of after.drones) {
    const was = before.drones.find((each) => each.id === definition.id);
    if (was && !sameData(was, definition)) {
      changes.push({ kind: 'drones', id: definition.id, definition });
    }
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
    const was = findWeapon(before.weapons, definition.id);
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

/**
 * The look's file as the editor would save it, if `look` differs from the project's (`before`):
 * its notes kept, its look the editor's. None when they draw the same picture.
 */
export function lookChanges(before: LookDefinition, look: Look): ContentChange[] {
  return sameLook(before.look, look) ? [] : [{ kind: 'look', definition: { ...before, look } }];
}

/**
 * The dresses in `after` that differ from the project's (`before`), in order of level: what the
 * Level tab picked. A level that had no dress and still wears nothing is left out (a file that
 * says nothing is not written); one whose dress was emptied is written, plain.
 */
export function dressChanges(before: Dressing, after: Dressing): ContentChange[] {
  return after.dress.flatMap((definition): ContentChange[] => {
    const was = before.dress.find(({ level }) => level === definition.level);
    const same = was ? sameData(was, definition) : isPlain(definition);

    return same ? [] : [{ kind: 'dress', id: definition.level, definition }];
  });
}
