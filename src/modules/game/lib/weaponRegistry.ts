import { PHYSICS } from '@/modules/game/lib/bodies';
import type { Content, PlayerDefinition, WeaponDefinition } from '@/modules/game/lib/content';
import type { FireTuning } from '@/modules/game/lib/fire';
import type { GrenadeTuning } from '@/modules/game/lib/grenades';
import type { HandlingTuning } from '@/modules/game/lib/handling';
import type { HeatTuning } from '@/modules/game/lib/heat';
import type { HitscanTuning } from '@/modules/game/lib/hitscan';
import {
  SLOT_ON_KEY,
  type Slots,
  type SwitchTuning,
  type WeaponKey,
} from '@/modules/game/lib/inventory';
import type { MagazineTuning } from '@/modules/game/lib/magazine';
import type { AimTuning } from '@/modules/game/lib/mouse';
import type { RecoilTuning } from '@/modules/game/lib/recoil';
import type { LauncherTuning } from '@/modules/game/lib/rockets';
import type { SalvoTuning } from '@/modules/game/lib/salvo';
import type { Tuning } from '@/modules/game/lib/tuning';
import {
  designOf,
  type Hold,
  type WeaponDesign,
  weaponHold,
  type WeaponTuning,
} from '@/modules/game/lib/weapon';

/**
 * The registry of weapons (phase 11 of the owner's weapon spec): the one door the code goes through
 * to a weapon. **The registry itself is data**: a weapon is a file of `content/weapons/`, parsed
 * and checked as it loads (`readContent`, `weaponDefinitionSchema`) and checked against the rest of
 * the content (`weaponProblems`, called by `contentProblems`). Nothing here keeps a copy of one:
 * each function is given the definitions (`Content.weapons`) and the editor's tuning, and gives
 * back the very definitions, or what it works out of them, made anew each time it is asked.
 *
 * - **By id**: `findWeapon` (or `null`), `weaponOf` (or a mistake that says which there are).
 * - **What kind it is**: `weaponCategory`, worked out from what its file has, never stored.
 * - **As it is played now**: `tunedWeapon` (its file with the editor's tuning over it),
 *   `tunedWeapons` (every one, by id), `tunedParts` (one part of every one that has it) and
 *   `tunedDefinition` (its file as tuned: what the editor saves).
 * - **Who carries it**: `carriedBy` (as a character holds it), her keys (`HER_SLOTS`,
 *   `slotsOf`, `herWeapons`) and `carriersOf`.
 * - **What is wrong with them**: `weaponProblems`, `weaponModelProblems`.
 */

/** The weapon `id` of `weapons`, or `null`: there is none of that id. */
export function findWeapon(
  weapons: readonly WeaponDefinition[],
  id: string,
): WeaponDefinition | null {
  return weapons.find((weapon) => weapon.id === id) ?? null;
}

/** The weapon `id` of `weapons`. One that isn't there is a mistake, and says so. */
export function weaponOf(weapons: readonly WeaponDefinition[], id: string): WeaponDefinition {
  const weapon = findWeapon(weapons, id);
  if (!weapon) {
    throw new Error(
      `No weapon "${id}" in content/weapons/ (there are ${weapons.map((each) => each.id).join(', ') || 'none'}).`,
    );
  }

  return weapon;
}

/**
 * Whether `weapon` fires a beam (the `continuous` mode): it fires no shots, so what its shots do
 * (`tuning`: speed, damage) is not read, and not in the editor (`Tuning.weapons` leaves it out).
 */
export function firesBeam(weapon: Pick<CategoryParts, 'fire'>): boolean {
  return weapon.fire.mode === 'continuous';
}

/** What a weapon fires, and so which of the engines fires it. */
export const WEAPON_CATEGORIES = ['beam', 'rockets', 'grenades', 'hitscan', 'shots'] as const;

/**
 * - `beam`: its beam, on while the trigger is held (`lib/laser.ts`): it fires `continuous`.
 * - `rockets`: rockets that fly straight and burst (`lib/rockets.ts`): it has a `launcher`.
 * - `grenades`: grenades the physics engine moves (`lib/grenades.ts`): it has a `grenade` (and a
 *   `salvo`, if it charges one).
 * - `hitscan`: shots that hit at once (`lib/hitscan.ts`): it has a `hitscan`.
 * - `shots`: shots that fly (`lib/shooting.ts`, the enemies' bolts): it has none of those.
 */
export type WeaponCategory = (typeof WEAPON_CATEGORIES)[number];

/**
 * What a weapon's category is worked out from: how it fires, and the parts that say what it fires.
 * A definition is one (a part it lacks is missing), and so is a `TunedWeapon` (`null`).
 */
export interface CategoryParts {
  fire: Pick<FireTuning, 'mode'>;
  launcher?: LauncherTuning | null;
  grenade?: GrenadeTuning | null;
  salvo?: SalvoTuning | null;
  hitscan?: HitscanTuning | null;
}

/**
 * What `weapon` fires (`WeaponCategory`), from what its file has: never stored beside it, so the
 * two cannot disagree. A file whose parts say two things (a launcher and a grenade, a beam with a
 * hitscan…) is refused by `weaponProblems`; for one, the first of beam, rockets, grenades and
 * hitscan it has is what it is taken for.
 */
export function weaponCategory(weapon: CategoryParts): WeaponCategory {
  if (firesBeam(weapon)) {
    return 'beam';
  }
  if (weapon.launcher) {
    return 'rockets';
  }
  if (weapon.grenade) {
    return 'grenades';
  }

  return weapon.hitscan ? 'hitscan' : 'shots';
}

/** Whether a weapon of `category` fires shots: ones that hit at once, or ones that fly. */
export function firesShots(category: WeaponCategory): boolean {
  return category === 'hitscan' || category === 'shots';
}

/** The groups of `Tuning` that say what a weapon does, each by the weapon's id. */
export type WeaponTuningGroups = Pick<
  Tuning,
  | 'weapons'
  | 'fires'
  | 'hitscans'
  | 'magazines'
  | 'heats'
  | 'recoils'
  | 'handlings'
  | 'aims'
  | 'switches'
  | 'launchers'
  | 'grenades'
  | 'salvos'
>;

/**
 * A weapon's configuration as it is played now: what it is and does, whoever holds it and however
 * many hold it (phase 2 of the owner's weapon spec, its "weapon configuration"). Its definition's
 * rule groups with the editor's tuning over them (`tunedWeapon`): a game reads it and never changes
 * it. What a weapon has been through in a game (its cooldown, the rounds left) is runtime state,
 * kept apart by each holder (`lib/weaponState.ts`; an enemy's own `cooldown`). How it looks and
 * where it is held stay its definition's (`carriedBy`). Each of its parts but `id` is the part of
 * its file of that name (`tunedDefinition` writes them back).
 */
export interface TunedWeapon {
  id: string;
  /** What its shots do: how fast they fly, what they take off (`Tuning.weapons`). */
  tuning: WeaponTuning;
  /** How it fires: its file's mode, at the tuning's rate (`Tuning.fires`). */
  fire: FireTuning;
  /** How far its shot reaches, hitting at once (`Tuning.hitscans`); `null`: its shots fly. */
  hitscan: HitscanTuning | null;
  /** Its magazine: its file's reserve, at the tuning's rounds and reload (`Tuning.magazines`); `null`: it has none. */
  magazine: MagazineTuning | null;
  /** Its heat (`Tuning.heats`); `null`: it never heats. */
  heat: HeatTuning | null;
  /** How it kicks, drawn only (`Tuning.recoils`); `null`: it does not. */
  recoil: RecoilTuning | null;
  /** How it handles: its recoil and spread, in the rules (`Tuning.handlings`); `null`: every shot to the crosshair. */
  handling: HandlingTuning | null;
  /** How fast the mouse aims with it in her hand (`Tuning.aims`); `null`: the camera's own speed. */
  aim: AimTuning | null;
  /** How fast she switches to it and from it (`Tuning.switches`); `null`: at once. */
  switch: SwitchTuning | null;
  /** Its rockets, when it is a launcher (`Tuning.launchers`); `null`: it is not. */
  launcher: LauncherTuning | null;
  /** Its grenades: what the tuning changes of them over its own (`Tuning.grenades`); `null`: none. */
  grenade: GrenadeTuning | null;
  /** The salvo it charges (`Tuning.salvos`); `null`: it fires as the trigger says. */
  salvo: SalvoTuning | null;
}

/**
 * `definition` as `tuning` has it now: each of its rule groups the tuning's for its id, or its own
 * where the tuning has none. The one place a weapon's file and the editor's tuning are put
 * together: the step, the roster and the editor's export all read it, so what is played is what
 * is saved.
 */
export function tunedWeapon(definition: WeaponDefinition, tuning: WeaponTuningGroups): TunedWeapon {
  const { id } = definition;

  return {
    id,
    tuning: tuning.weapons[id] ?? definition.tuning,
    fire: { ...definition.fire, ...tuning.fires[id] },
    hitscan: definition.hitscan ? (tuning.hitscans[id] ?? definition.hitscan) : null,
    // The editor changes a magazine's rounds and reload: its reserve stays as the file has it.
    magazine: definition.magazine ? { ...definition.magazine, ...tuning.magazines[id] } : null,
    heat: definition.heat ? (tuning.heats[id] ?? definition.heat) : null,
    recoil: definition.recoil ? (tuning.recoils[id] ?? definition.recoil) : null,
    handling: definition.handling ? (tuning.handlings[id] ?? definition.handling) : null,
    aim: definition.aim ? (tuning.aims[id] ?? definition.aim) : null,
    switch: definition.switch ? (tuning.switches[id] ?? definition.switch) : null,
    // The editor changes some of a launcher's settings: its rocket's body and when its motor
    // lights stay as the file has them.
    launcher: definition.launcher ? { ...definition.launcher, ...tuning.launchers[id] } : null,
    // The editor changes some of a grenade's settings: the rest stay as the file has them.
    grenade: definition.grenade ? { ...definition.grenade, ...tuning.grenades[id] } : null,
    salvo: definition.salvo ? (tuning.salvos[id] ?? definition.salvo) : null,
  };
}

/** Every weapon as tuned now, by its id, in the order of the definitions it was made from. */
export type TunedWeapons = ReadonlyMap<string, TunedWeapon>;

/**
 * Every weapon of `weapons` as `tuning` has it now (`tunedWeapon`), by its id: made when it is
 * asked for, never kept, so it is never behind the tuning.
 */
export function tunedWeapons(
  weapons: readonly WeaponDefinition[],
  tuning: WeaponTuningGroups,
): TunedWeapons {
  return new Map(weapons.map((definition) => [definition.id, tunedWeapon(definition, tuning)]));
}

/** The parts of a weapon as tuned that it may lack (`null`: it has none). */
export type TunedPart = Exclude<keyof TunedWeapon, 'id' | 'tuning' | 'fire'>;

/**
 * The part `part` of every weapon of `tuned` that has one, by its id, in their order: what the
 * step's lifecycle reads of all of them at once (their magazines, heats, handlings, switches).
 */
export function tunedParts<K extends TunedPart>(
  tuned: TunedWeapons,
  part: K,
): Record<string, NonNullable<TunedWeapon[K]>> {
  return Object.fromEntries(
    [...tuned].flatMap(([id, weapon]) => (weapon[part] === null ? [] : [[id, weapon[part]]])),
  );
}

/** The parts of a weapon as tuned, by the names its file gives them. */
type TunedFileParts = Omit<TunedWeapon, 'id'>;

/** Those of them a weapon has: a part it lacks is not there, rather than `null`. */
type HadParts = { [K in keyof TunedFileParts]?: NonNullable<TunedFileParts[K]> };

/** `true` when each part as tuned is its file's part of that name, of a type the file takes. */
type PartsAreTheFiles = {
  [K in keyof TunedFileParts]: K extends keyof WeaponDefinition
    ? NonNullable<TunedFileParts[K]> extends NonNullable<WeaponDefinition[K]>
      ? true
      : false
    : false;
}[keyof TunedFileParts];

/** Only `true` is: a type that is anything else fails the typecheck where it is checked. */
export type Holds<T extends true> = T;

/**
 * Checked by the typecheck: a part `TunedWeapon` gains is a part of the file of that name, or
 * `tunedDefinition` would write what no file has.
 */
export type TunedPartsAreTheFiles = Holds<PartsAreTheFiles>;

/**
 * `definition` with every part it has as `tuning` has it now (`tunedWeapon`): its file as the
 * editor's Export and Save to project write it. Every part `tunedWeapon` gives is written, so a
 * part it gains cannot be left out of what is saved (the fire rate once was); the reserve of a
 * magazine and the grenade's own settings stay as the file has them.
 */
export function tunedDefinition(
  definition: WeaponDefinition,
  tuning: WeaponTuningGroups,
): WeaponDefinition {
  const { id: _, ...parts } = tunedWeapon(definition, tuning);
  const had = Object.entries(parts).filter(([, part]) => part !== null);

  return { ...definition, ...(Object.fromEntries(had) as HadParts) };
}

/** Someone who carries a weapon: where they hold it, and which. */
export type Wielder = Pick<PlayerDefinition, 'hold' | 'weapon'>;

/** A character's weapon as the views draw it and the rules fire it. */
export interface CarriedWeapon {
  /** Its definition. */
  weapon: WeaponDefinition;
  /** How it is held: where the character holds it, and how far its muzzle is from there. */
  hold: Hold;
  /** What it looks like, and where the hands go on it. */
  design: WeaponDesign;
}

/**
 * The weapon `wielder` carries, of `weapons`, as it carries it: held where it holds it, with the
 * weapon's own muzzle, look and points. So a character's weapon is one line of its definition.
 */
export function carriedBy(wielder: Wielder, weapons: readonly WeaponDefinition[]): CarriedWeapon {
  const weapon = weaponOf(weapons, wielder.weapon);

  return {
    weapon,
    hold: weaponHold(wielder.hold, weapon.points),
    design: designOf(weapon.look, weapon.points),
  };
}

/** The fields of her definition that name a weapon, one a key. */
export type SlotField = 'weapon' | 'launcher' | 'grenadeLauncher' | 'laser';

/** One of her keys, as her definition names the weapon on it. */
export interface HerSlot {
  key: WeaponKey;
  /** The field of her definition that names its weapon by id (`SLOT_ON_KEY` gives its slot). */
  field: SlotField;
  /** Where she holds it: a place of its own (`launcherHold`, on her shoulder), else her `hold`. */
  hold: 'hold' | 'launcherHold';
  /** What the content's checks call it: "The player's grenade launcher". */
  name: string;
  /**
   * What the weapon on it must fire (`weaponProblems`); `null`: anything but a beam, which is
   * fired from key 4 alone (the step fires her other keys' weapons as shots, rockets or grenades).
   */
  fires: SlotFires | null;
}

/** What a key of hers other than her own weapon's is for: her launcher's, grenade launcher's, laser's. */
export type SlotFires = Extract<WeaponCategory, 'beam' | 'rockets' | 'grenades'>;

/**
 * Whether `weapon` has what fires `fires`: a launcher for rockets, a grenade for grenades, the
 * `continuous` mode for a beam. A part, not its category: a file with two (refused by
 * `weaponProblems`) still has each.
 */
function hasWhatFires(weapon: WeaponDefinition, fires: SlotFires): boolean {
  switch (fires) {
    case 'rockets':
      return weapon.launcher !== undefined;
    case 'grenades':
      return weapon.grenade !== undefined;
    case 'beam':
      return firesBeam(weapon);
  }
}

/**
 * Her keys, in order, as her definition names their weapons (`PlayerDefinition`): the one list of
 * them, read by her slots (`slotsOf`), the HUD (`weaponSlots`), who carries what (`herWeapons`) and
 * the checks. Key 1 always has one (her definition's `weapon`); the others are hers if it names
 * one.
 */
export const HER_SLOTS: readonly HerSlot[] = [
  { key: 1, field: 'weapon', hold: 'hold', name: 'weapon', fires: null },
  { key: 2, field: 'launcher', hold: 'launcherHold', name: 'launcher', fires: 'rockets' },
  {
    key: 3,
    field: 'grenadeLauncher',
    hold: 'hold',
    name: 'grenade launcher',
    fires: 'grenades',
  },
  { key: 4, field: 'laser', hold: 'hold', name: 'laser', fires: 'beam' },
];

/** The weapon `player` names on `slot`, by its id, or `undefined`: she has none there. */
export function weaponOnSlot(player: PlayerDefinition, { field }: HerSlot): string | undefined {
  return player[field];
}

/**
 * Her slots (`Slots`, `lib/inventory.ts`): the weapon on each of her keys as she carries it, held
 * where she holds it (her launcher on her shoulder, `launcherHold`, or where she holds her gun
 * without one), or `null` on a key she has nothing on.
 */
export function slotsOf(
  player: PlayerDefinition,
  weapons: readonly WeaponDefinition[],
): Slots<CarriedWeapon> {
  const filled = HER_SLOTS.map((slot) => {
    const id = weaponOnSlot(player, slot);
    const carried =
      id === undefined
        ? null
        : carriedBy({ hold: player[slot.hold] ?? player.hold, weapon: id }, weapons);

    return [SLOT_ON_KEY[slot.key], carried];
  });

  // Her definition always names her `weapon` (its schema wants one), so key 1 is never `null`.
  return Object.fromEntries(filled) as unknown as Slots<CarriedWeapon>;
}

/** The weapons `player` carries, by their ids: on keys 1 to 4, those she has. */
export function herWeapons(player: PlayerDefinition): string[] {
  return HER_SLOTS.flatMap((slot) => weaponOnSlot(player, slot) ?? []);
}

/** Who carries the weapon `id` in `content`: the player and the types of enemy, in order. */
export function carriersOf(content: Pick<Content, 'player' | 'enemies'>, id: string): string[] {
  return [
    ...(herWeapons(content.player).includes(id) ? ['player'] : []),
    ...content.enemies.filter(({ weapon }) => weapon === id).map((each) => each.id),
  ];
}

/**
 * What is wrong with how a weapon fires: what is charged is a salvo, so a weapon fires on a charge
 * exactly when it has one; a burst says how many shots a press asks for, and only a burst does;
 * a beam (`continuous`) fires no rockets, grenades or salvo, and has no magazine to empty; only
 * a beam heats; and only shots hit at once, and handle (recoil and spread), not rockets, grenades
 * nor a beam.
 */
function fireProblems(weapon: WeaponDefinition): string[] {
  const { id, fire, salvo, launcher, grenade, magazine, heat, hitscan, handling } = weapon;
  const beam = firesBeam(weapon);
  const problems: string[] = [];
  /** Whether it has what fires something other than shots (a salvo too, refused without grenades). */
  const firesNoShots = Boolean(launcher || grenade || salvo) || beam;
  /** What makes it fire something other than shots, as a message says it. */
  const notShots = launcher
    ? 'a launcher'
    : grenade
      ? 'a grenade'
      : salvo
        ? 'a salvo'
        : 'fires a beam ("continuous")';

  if (fire.mode === 'charge' && !salvo) {
    problems.push(`The weapon ${id} fires on a charge and has no salvo: it has nothing to charge.`);
  }
  if (fire.mode !== 'charge' && salvo) {
    problems.push(
      `The weapon ${id} has a salvo and fires "${fire.mode}": a salvo is charged, so its fire's mode is "charge".`,
    );
  }
  if (fire.mode === 'burst' && fire.burst === undefined) {
    problems.push(
      `The weapon ${id} fires in bursts and does not say how many shots a burst is: give its fire a "burst".`,
    );
  }
  if (fire.mode !== 'burst' && fire.burst !== undefined) {
    problems.push(
      `The weapon ${id} has a burst of ${fire.burst} and fires "${fire.mode}": only a weapon that fires in bursts has one.`,
    );
  }
  if (beam && (launcher || grenade || salvo || magazine)) {
    problems.push(
      `The weapon ${id} fires a beam ("continuous") and has a ${launcher ? 'launcher' : grenade ? 'grenade' : salvo ? 'salvo' : 'magazine'}: a beam fires no rockets nor grenades, and has no rounds.`,
    );
  }
  if (!beam && heat) {
    problems.push(
      `The weapon ${id} has a heat and fires "${fire.mode}": only a beam ("continuous") heats.`,
    );
  }
  if (hitscan && firesNoShots) {
    problems.push(
      `The weapon ${id} has a hitscan and ${notShots}: only shots hit at once, not rockets, grenades nor a beam.`,
    );
  }
  if (handling && firesNoShots) {
    problems.push(
      `The weapon ${id} has a handling and ${notShots}: only shots spread and kick her aim, not rockets, grenades nor a beam.`,
    );
  }

  return problems;
}

/**
 * What is wrong with a weapon's salvo: it needs grenades to send, as many as its magazine holds at
 * most, a range that grows as it charges, and a launcher that reaches the far side of its circle
 * at its longest (at 45° over level ground: its speed squared over what pulls its grenades).
 */
function salvoProblems({ id, salvo, grenade, magazine, tuning }: WeaponDefinition): string[] {
  if (!salvo) {
    return [];
  }
  if (!grenade) {
    return [`The weapon ${id} has a salvo and no grenade: it has nothing to send.`];
  }

  const problems: string[] = [];
  const { minRange, maxRange, radius, count } = salvo;
  const pull = PHYSICS.gravity * grenade.gravityScale;
  const reach = pull > 0 ? tuning.speed ** 2 / pull : Infinity;

  if (minRange > maxRange) {
    problems.push(
      `The weapon ${id} charges its salvo from ${minRange} m to ${maxRange} m: its nearest is past its furthest.`,
    );
  }
  if (maxRange + radius > reach) {
    problems.push(
      `The weapon ${id} aims its salvo up to ${maxRange + radius} m away (${maxRange} m, and its circle's ${radius} m), and its grenades reach ${reach.toFixed(1)} m at ${tuning.speed} m/s: they would fall short.`,
    );
  }
  if (magazine && count > magazine.rounds) {
    problems.push(
      `The weapon ${id} sends ${count} grenades in a salvo, and its magazine holds ${magazine.rounds}.`,
    );
  }

  return problems;
}

/**
 * What is wrong with her keys: each names a weapon there is, that fires what its key is for (her
 * launcher rockets, her grenade launcher grenades, her laser its beam), a beam on her laser's key
 * alone, and a weapon on one key only (what a weapon has been through is kept by its id, so two
 * keys of one weapon would share one cooldown, one magazine and one heat).
 */
function slotProblems({ player, weapons }: Pick<Content, 'player' | 'weapons'>): string[] {
  const problems: string[] = [];

  // Her weapon on key 1 is checked with the enemies' weapons: every character carries one there is.
  for (const slot of HER_SLOTS) {
    const { fires, name } = slot;
    const id = weaponOnSlot(player, slot);
    if (fires === null || id === undefined) {
      continue;
    }
    const weapon = findWeapon(weapons, id);
    if (!weapon) {
      problems.push(`The player's ${name} is "${id}", which is no weapon in content/weapons/.`);
    } else if (!hasWhatFires(weapon, fires)) {
      problems.push(`The player's ${name} is "${id}", ${misfit(fires, weapon)}`);
    }
  }
  // A beam is fired from her laser's key alone: the step fires her other keys' weapons as shots.
  for (const slot of HER_SLOTS.filter(({ fires }) => fires !== 'beam')) {
    const id = weaponOnSlot(player, slot);
    const weapon = id === undefined ? null : findWeapon(weapons, id);
    if (weapon && firesBeam(weapon)) {
      problems.push(
        `The player's ${slot.name} is "${id}", a weapon that fires a beam: a beam is fired from her laser's key (4) alone.`,
      );
    }
  }
  for (const [index, slot] of HER_SLOTS.entries()) {
    const id = weaponOnSlot(player, slot);
    const again = HER_SLOTS.slice(index + 1).find((later) => weaponOnSlot(player, later) === id);
    if (id !== undefined && again) {
      problems.push(
        `The player carries "${id}" on keys ${slot.key} and ${again.key}: a weapon is on one key only (what it has been through is kept by its id, so the two would share one cooldown and one magazine).`,
      );
    }
  }

  return problems;
}

/** Why `weapon` cannot be on a key for what `fires`, as the end of a sentence. */
function misfit(fires: SlotFires, weapon: WeaponDefinition): string {
  switch (fires) {
    case 'rockets':
      return 'a weapon that fires no rockets: it has no launcher.';
    case 'grenades':
      return 'a weapon that fires no grenades: it has no grenade.';
    case 'beam':
      return `a weapon that fires "${weapon.fire.mode}": a laser fires its beam, "continuous".`;
  }
}

/**
 * What is wrong with what an enemy carries: an enemy fires what its weapon fires, shots or rockets.
 * Grenades are the player's alone, and so are a beam, shots that hit at once, a handling (its AI
 * aims its own) and reloading: an enemy's weapon with a magazine would fire on without one.
 */
function enemyWeaponProblems({ enemies, weapons }: Pick<Content, 'enemies' | 'weapons'>): string[] {
  return enemies.flatMap(({ id, weapon: named }) => {
    const weapon = findWeapon(weapons, named);
    if (!weapon) {
      return [];
    }
    return [
      ...(weapon.grenade
        ? [`${id} carries "${named}", a grenade launcher: only the player fires grenades.`]
        : []),
      ...(firesBeam(weapon)
        ? [
            `${id} carries "${named}", which fires a beam: an enemy fires bolts, and only the player fires a beam.`,
          ]
        : []),
      ...(weapon.hitscan
        ? [
            `${id} carries "${named}", which hits at once (a hitscan): an enemy's shots are bolts that fly, and only the player's hit at once.`,
          ]
        : []),
      ...(weapon.handling
        ? [
            `${id} carries "${named}", which has a handling (recoil and spread): an enemy's AI aims its own shots, and only the player's spread and kick.`,
          ]
        : []),
      ...(weapon.magazine
        ? [
            `${id} carries "${named}", which has a magazine: only the player reloads, so it would fire on without one.`,
          ]
        : []),
    ];
  });
}

/**
 * What is wrong with the weapons of `content`, and with who carries which, each as a sentence that
 * says what to fix (`contentProblems` gives them with the rest): one weapon to an id; every
 * character carries one there is; her keys each carry what they are for, a weapon on one key only
 * (`slotProblems`); a weapon fires rockets or grenades, not both, how it fires holds together
 * (`fireProblems`), and so does its salvo (`salvoProblems`); an enemy carries nothing only she may
 * (`enemyWeaponProblems`); and every weapon is gripped before it is steadied, both short of its
 * muzzle.
 */
export function weaponProblems(content: Pick<Content, 'player' | 'enemies' | 'weapons'>): string[] {
  const { enemies, player, weapons } = content;
  const problems: string[] = [];
  const known = weapons.map(({ id }) => id);

  for (const [index, id] of known.entries()) {
    if (known.indexOf(id) !== index) {
      problems.push(`Two weapons have the id "${id}": each needs its own.`);
    }
  }

  for (const { id, weapon } of [{ id: 'The player', ...player }, ...enemies]) {
    if (!known.includes(weapon)) {
      problems.push(`${id} carries "${weapon}", which is no weapon in content/weapons/.`);
    }
  }

  problems.push(...slotProblems(content));

  for (const { id, launcher, grenade } of weapons) {
    if (launcher && grenade) {
      problems.push(
        `The weapon ${id} has both a launcher and a grenade: it fires rockets or grenades, not both.`,
      );
    }
  }

  problems.push(...weapons.flatMap(fireProblems));
  problems.push(...weapons.flatMap(salvoProblems));
  problems.push(...enemyWeaponProblems(content));

  for (const { id, points } of weapons) {
    if (!(points.grip < points.support && points.support < points.muzzle)) {
      problems.push(
        `The weapon ${id} has its grip at ${points.grip} m and its support at ${points.support} m: the grip comes first, then the support, both short of the muzzle (${points.muzzle} m).`,
      );
    }
  }

  return problems;
}

/**
 * Every weapon whose `model` is not one of `models`: the weapon models there are, by name (each
 * `assets/weapons/<name>.glb` in the manifest). Without its model a weapon is drawn from its
 * look, with only a warning as the game runs; a weapon with no `model` is drawn so on purpose.
 */
export function weaponModelProblems(
  { weapons }: Pick<Content, 'weapons'>,
  models: readonly string[],
): string[] {
  return weapons.flatMap(({ id, model }) =>
    model === undefined || models.includes(model)
      ? []
      : [
          `The weapon ${id} is drawn as the model "${model}", which is not in assets/weapons/ (there are ${models.join(', ') || 'none'}).`,
        ],
  );
}
