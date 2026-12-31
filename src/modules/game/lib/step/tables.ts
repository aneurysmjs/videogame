import type { EnemyDefinition } from '@/modules/game/lib/content';
import { droneKindsOf } from '@/modules/game/lib/droneKinds';
import type { DroneKinds } from '@/modules/game/lib/drones';
import { boltLifetime, type EnemyType } from '@/modules/game/lib/enemies';
import type { BlastTuning } from '@/modules/game/lib/explosions';
import type { HandlingTuning } from '@/modules/game/lib/handling';
import type { HeatTuning } from '@/modules/game/lib/heat';
import type { SwitchTunings } from '@/modules/game/lib/inventory';
import { keptForEach } from '@/modules/game/lib/kept';
import type { MagazineTuning } from '@/modules/game/lib/magazine';
import type { PlantTuning } from '@/modules/game/lib/planted';
import { type ProjectileDefinitions, projectileDefinitions } from '@/modules/game/lib/projectiles';
import type { GameSetup } from '@/modules/game/lib/step/setup';
import type { WeaponTuning } from '@/modules/game/lib/weapon';
import {
  tunedParts,
  type TunedWeapon,
  tunedWeapon,
  type TunedWeapons,
  tunedWeapons,
  weaponBlast,
  weaponOf,
} from '@/modules/game/lib/weaponRegistry';

/**
 * What a game reads of its setup again and again, worked out once a setup and kept for as long as
 * that setup lives (`keptForEach`, `lib/kept.ts`): every weapon as tuned, the parts the step
 * reads of all of them at once, what each launcher fires, each type of drone and what each type
 * of enemy fires.
 *
 * A setup is replaced, never changed (`retuneSetup`, `resquadSetup`, `{ ...setup, mode }`), so
 * what is kept for one is never behind it: new tuning is a new setup, and its tables are made
 * when it is first asked for. The step made all of this again sixty times a second, and each
 * read between steps made the weapon it asked about again: every one a new object for the same
 * answer.
 */

/** Every weapon of a setup as tuned now, and each part the step reads of all of them at once. */
export interface WeaponTables {
  /** Every weapon as tuned, by its id, in the content's order (`tunedWeapons`). */
  weapons: TunedWeapons;
  /** What each launcher fires: its rockets or its grenades, whoever fires them. */
  projectiles: ProjectileDefinitions;
  /** What each weapon's blast does, by its id: those that have one, whatever of theirs bursts. */
  blasts: Readonly<Record<string, BlastTuning>>;
  /** What each weapon she plants plants, by its id. */
  plants: Record<string, PlantTuning>;
  /** Each weapon's switch, by its id: those that have one. */
  switches: SwitchTunings;
  /** Each weapon's magazine, by its id: those that have one. */
  magazines: Record<string, MagazineTuning>;
  /** Each weapon's heat, by its id: those that have one. */
  heats: Record<string, HeatTuning>;
  /** Each weapon's handling, by its id: those that have one. */
  handlings: Record<string, HandlingTuning>;
}

/**
 * What every weapon that fires projectiles fires, as tuned in `armoury`, by its id
 * (`lib/projectiles.ts`): each launcher's rockets and each grenade launcher's grenades, whoever
 * fires them.
 */
function projectilesIn(
  { content }: Pick<GameSetup, 'content'>,
  armoury: TunedWeapons,
): ProjectileDefinitions {
  return projectileDefinitions(
    content.weapons.flatMap((definition) => {
      const tuned = armoury.get(definition.id);

      return tuned ? [{ definition, tuned }] : [];
    }),
  );
}

/**
 * The blast of every weapon of `armoury` that has one, by its id (`weaponBlast`): the one place a
 * burst's blast is looked up, whether it flew there or not.
 */
function blastsIn(armoury: TunedWeapons): Record<string, BlastTuning> {
  return Object.fromEntries(
    [...armoury].flatMap(([id, weapon]) => {
      const blast = weaponBlast(weapon);

      return blast ? [[id, blast]] : [];
    }),
  );
}

function weaponTables(setup: GameSetup): WeaponTables {
  const weapons = tunedWeapons(setup.content.weapons, setup.tuning);

  return {
    weapons,
    projectiles: projectilesIn(setup, weapons),
    blasts: blastsIn(weapons),
    plants: tunedParts(weapons, 'plant'),
    switches: tunedParts(weapons, 'switch'),
    magazines: tunedParts(weapons, 'magazine'),
    heats: tunedParts(weapons, 'heat'),
    handlings: tunedParts(weapons, 'handling'),
  };
}

/** The weapons of `setup` as tuned, the same tables for as long as it is the setup played. */
export const weaponTablesOf: (setup: GameSetup) => WeaponTables = keptForEach(weaponTables);

/**
 * Weapon `id`'s configuration now: its definition with the tuning over it (`tunedWeapon`), the
 * very one the step fires. The same for whoever holds it, and never changed by the step; what one
 * of hers has been through is `GameState.weapons`. One there is not is a mistake, and says so
 * (`weaponOf`).
 */
export function tunedWeaponOf(setup: GameSetup, id: string): TunedWeapon {
  return (
    weaponTablesOf(setup).weapons.get(id) ??
    tunedWeapon(weaponOf(setup.content.weapons, id), setup.tuning)
  );
}

/** Every weapon as tuned now, by its id (`tunedWeapons`, the registry's). */
export function tunedWeaponsOf(setup: GameSetup): TunedWeapons {
  return weaponTablesOf(setup).weapons;
}

/** What every weapon that fires projectiles fires, as tuned now, by its id. */
export function projectilesOf(setup: GameSetup): ProjectileDefinitions {
  return weaponTablesOf(setup).projectiles;
}

/** What weapon `id`'s blast does, as tuned now (`WeaponTables.blasts`); `null`: it has none. */
export function blastOf(setup: GameSetup, id: string): BlastTuning | null {
  return weaponTablesOf(setup).blasts[id] ?? null;
}

/**
 * Every weapon's switch as tuned now, by its id: those that have one (`stepSwitch` and what is drawn
 * of it read them).
 */
export function switchesOf(setup: GameSetup): SwitchTunings {
  return weaponTablesOf(setup).switches;
}

/** What a type of enemy fires, as tuned now: what the step reads of it for every bolt. */
export interface EnemyFire {
  type: EnemyType;
  /** The weapon it carries, by its id. */
  weapon: string;
  /** What that weapon's shots do: how fast its bolts fly. */
  bolt: WeaponTuning;
  /** Seconds one of its bolts flies before it is gone (`boltLifetime`). */
  lifetime: number;
  /**
   * What one of its bolts takes off her: its weapon's damage, as much of it as its type takes
   * (`EnemyTuning.damageShare`, as tuned now), so a weapon she carries too can hurt her less in
   * its hands than it hurts them in hers.
   */
  damage: number;
}

/** What makes a type's fire: its id, and its own share where the tuning has none for it. */
interface FiringType {
  id: EnemyType;
  tuning: Pick<EnemyDefinition['tuning'], 'damageShare'>;
}

/**
 * What the type `id` fires in `setup`: its weapon (the one the content's type of that id names),
 * as tuned. A type the content has none of, or one whose weapon is not there, is a mistake, and
 * says so (`weaponOf`).
 */
function enemyFire(setup: GameSetup, { id, tuning }: FiringType): EnemyFire {
  const { content } = setup;
  const carried = content.enemies.find((each) => each.id === id)?.weapon ?? '';
  const bolt = tunedWeaponOf(setup, weaponOf(content.weapons, carried).id).tuning;
  const { damageShare } = setup.tuning.enemies[id] ?? tuning;

  return {
    type: id,
    weapon: carried,
    bolt,
    lifetime: boltLifetime(bolt),
    damage: bolt.damage * damageShare,
  };
}

/** Who fights in a setup besides her, as tuned now: what the step reads of them, every step. */
export interface FighterTables {
  /** Each type of drone as the rules take it (`droneKindsOf`). */
  droneKinds: DroneKinds;
  /** What each type of enemy in the content fires, in the content's order. */
  enemyFires: readonly EnemyFire[];
}

function fighterTables(setup: GameSetup): FighterTables {
  return {
    droneKinds: droneKindsOf(setup),
    enemyFires: setup.content.enemies.map((definition) => enemyFire(setup, definition)),
  };
}

/**
 * The drones and the enemies of `setup` as tuned, the same tables for as long as it is the setup
 * played. The step's: content with a type whose weapon is not there cannot be stepped, and says
 * so here.
 */
export const fighterTablesOf: (setup: GameSetup) => FighterTables = keptForEach(fighterTables);

/**
 * What the type of enemy `type` fires in `setup`. A type the content has none of is a mistake, and
 * says so, as its weapon not being there does.
 */
export function enemyFireOf(setup: GameSetup, type: EnemyType): EnemyFire {
  for (const fire of fighterTablesOf(setup).enemyFires) {
    if (fire.type === type) {
      return fire;
    }
  }

  // No such type: it carries no weapon there is, and `weaponOf` says so.
  return enemyFire(setup, { id: type, tuning: { damageShare: 1 } });
}
