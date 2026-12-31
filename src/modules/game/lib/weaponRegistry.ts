import { PHYSICS } from '@/modules/game/lib/bodies';
import type { ChargeTuning } from '@/modules/game/lib/charge';
import type {
  CharacterDefinition,
  Content,
  DroneDefinition,
  Loadout,
  WeaponDefinition,
} from '@/modules/game/lib/content';
import type { BlastTuning } from '@/modules/game/lib/explosions';
import type { FireTuning } from '@/modules/game/lib/fire';
import type { GrenadeTuning } from '@/modules/game/lib/grenades';
import type { HandlingTuning } from '@/modules/game/lib/handling';
import type { HeatTuning } from '@/modules/game/lib/heat';
import type { HitscanTuning } from '@/modules/game/lib/hitscan';
import { type Carried, type SwitchTuning, WEAPON_KEYS } from '@/modules/game/lib/inventory';
import type { MagazineTuning } from '@/modules/game/lib/magazine';
import type { AimTuning } from '@/modules/game/lib/mouse';
import type { PlantTuning } from '@/modules/game/lib/planted';
import type { RecoilTuning } from '@/modules/game/lib/recoil';
import type { LauncherTuning } from '@/modules/game/lib/rockets';
import type { SalvoTuning } from '@/modules/game/lib/salvo';
import type { ScopeTuning } from '@/modules/game/lib/scope';
import type { ShrapnelTuning } from '@/modules/game/lib/shrapnel';
import type { ThrowTuning } from '@/modules/game/lib/throw';
import type { Tuning } from '@/modules/game/lib/tuning';
import {
  designOf,
  type Hold,
  type HoldPlace,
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
 * - **Who carries it**: `carriedBy` (as a character holds it), hers (`heldAt`, `carriedOf`, and
 *   among them `laserOf` and `launcherOf`), a type of drone's (`droneWeaponOf`) and `carriersOf`.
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

/** Whether `weapon` fires a beam (the `continuous` mode): it fires no shots (`readsShots`). */
export function firesBeam(weapon: Pick<CategoryParts, 'fire'>): boolean {
  return weapon.fire.mode === 'continuous';
}

/**
 * Whether what `weapon`'s shots do (`tuning`: speed, damage) is read at all: not of one that fires a
 * beam, nor of one she plants. The editor has no row for it then (`Tuning.weapons` leaves it out).
 */
export function readsShots(weapon: Pick<CategoryParts, 'fire' | 'plant'>): boolean {
  return !firesBeam(weapon) && !weapon.plant;
}

/** What a weapon fires, and so which of the engines fires it. */
export const WEAPON_CATEGORIES = [
  'beam',
  'rockets',
  'grenades',
  'planted',
  'hitscan',
  'shots',
] as const;

/**
 * - `beam`: its beam, on while the trigger is held (`lib/laser.ts`): it fires `continuous`.
 * - `rockets`: rockets that fly straight and burst (`lib/rockets.ts`): it has a `launcher`.
 * - `grenades`: grenades the physics engine moves (`lib/grenades.ts`): it has a `grenade` (and a
 *   `salvo`, if it charges one, or a `throw`, if she throws it by hand).
 * - `planted`: charges she plants by hand and sets off (`lib/planted.ts`): it has a `plant`.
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
  plant?: PlantTuning | null;
  salvo?: SalvoTuning | null;
  hitscan?: HitscanTuning | null;
}

/**
 * What `weapon` fires (`WeaponCategory`), from what its file has: never stored beside it, so the
 * two cannot disagree. A file whose parts say two things (a launcher and a grenade, a beam with a
 * hitscan…) is refused by `weaponProblems`; for one, the first of beam, rockets, grenades,
 * plant and hitscan it has is what it is taken for.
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
  if (weapon.plant) {
    return 'planted';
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
  | 'blasts'
  | 'shrapnels'
  | 'salvos'
  | 'throws'
  | 'plants'
  | 'charges'
  | 'scopes'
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
  /** What its burst throws out besides its blast (`Tuning.shrapnels`); `null`: nothing. */
  shrapnel: ShrapnelTuning | null;
  /** The salvo it charges (`Tuning.salvos`); `null`: it fires as the trigger says. */
  salvo: SalvoTuning | null;
  /**
   * How she throws it by hand (its file's cooking, at the tuning's loft: `Tuning.throws`); `null`:
   * it is fired, not thrown.
   */
  throw: ThrowTuning | null;
  /**
   * The charge she plants (its file's expiry, at the tuning's reach, times and blast:
   * `Tuning.plants`); `null`: she plants none of it.
   */
  plant: PlantTuning | null;
  /**
   * The charge it fires on (its file's laser, at the tuning's duration: `Tuning.charges`); `null`:
   * it fires as the trigger says.
   */
  charge: ChargeTuning | null;
  /** What she sees through it (`Tuning.scopes`); `null`: she never looks through it. */
  scope: ScopeTuning | null;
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
    launcher: definition.launcher
      ? { ...definition.launcher, ...tuning.launchers[id], ...tuning.blasts[id] }
      : null,
    // The editor changes some of a grenade's settings: the rest stay as the file has them. The
    // shape of its blast is a group of its own, which only a file with one has.
    grenade: definition.grenade
      ? { ...definition.grenade, ...tuning.grenades[id], ...tuning.blasts[id] }
      : null,
    shrapnel: definition.shrapnel ? (tuning.shrapnels[id] ?? definition.shrapnel) : null,
    salvo: definition.salvo ? (tuning.salvos[id] ?? definition.salvo) : null,
    // The editor changes a throw's loft: whether it cooks stays as the file has it.
    throw: definition.throw ? { ...definition.throw, ...tuning.throws[id] } : null,
    // The editor changes a plant's reach, times and blast: when it expires stays as the file has it.
    plant: definition.plant
      ? { ...definition.plant, ...tuning.plants[id], ...tuning.blasts[id] }
      : null,
    // The editor changes how long a charge takes: its laser stays as the file has it.
    charge: definition.charge ? { ...definition.charge, ...tuning.charges[id] } : null,
    scope: definition.scope ? (tuning.scopes[id] ?? definition.scope) : null,
  };
}

/**
 * What the blast of `weapon` does: its rockets', its grenades' or its planted charges'. `null`:
 * nothing of it bursts. A new part that bursts is added here, and every reader of a blast has it
 * (`WeaponTables.blasts`).
 */
export function weaponBlast({
  launcher,
  grenade,
  plant,
}: Pick<TunedWeapon, 'launcher' | 'grenade' | 'plant'>): BlastTuning | null {
  return launcher ?? grenade ?? plant;
}

/** Every weapon as tuned now, by its id, in the order of the definitions it was made from. */
export type TunedWeapons = ReadonlyMap<string, TunedWeapon>;

/**
 * Every weapon of `weapons` as `tuning` has it now (`tunedWeapon`), by its id: made when it is
 * asked for and never kept here, so it is never behind the tuning. A game keeps the one made for
 * its setup, for as long as that setup is the one played (`weaponTablesOf`, `lib/step/tables.ts`).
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
export interface Wielder {
  hold: HoldPlace;
  /** The weapon, by its id. */
  weapon: string;
}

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

/**
 * Where `character` holds the weapon `id`: at its place of her own (`holds`), else at her `hold`.
 */
export function heldAt(
  character: Pick<CharacterDefinition, 'hold' | 'holds'>,
  id: string,
): HoldPlace {
  return character.holds?.[id] ?? character.hold;
}

/**
 * Her weapons as she carries them (`Carried`, `lib/inventory.ts`): those of `loadout` (a whole
 * loadout or her file's own, which it is unless another is given), in the order of her keys, each
 * held where she holds it (`heldAt`). A loadout with none, or with more than she has keys, is a
 * mistake, and says so; what else a loadout may be is `loadoutProblems`' (`lib/loadout.ts`).
 */
export function carriedOf(
  character: CharacterDefinition,
  weapons: readonly WeaponDefinition[],
  loadout: Pick<Loadout, 'weapons'> = character.loadout,
): Carried<CarriedWeapon> {
  const ids = loadout.weapons;
  if (ids.length === 0 || ids.length > WEAPON_KEYS.length) {
    throw new Error(
      `A loadout carries 1 to ${WEAPON_KEYS.length} weapons, one a key: this one carries ${ids.length}.`,
    );
  }

  return ids.map((id) => carriedBy({ hold: heldAt(character, id), weapon: id }, weapons));
}

/** A weapon she carries, as far as what it fires is read. */
interface CarriedParts {
  weapon: CategoryParts;
}

/** Her laser: the weapon of `carried` that fires a beam, or `null`. She carries one at most. */
export function laserOf<W extends CarriedParts>(carried: readonly W[]): W | null {
  return carried.find(({ weapon }) => firesBeam(weapon)) ?? null;
}

/**
 * Her launcher: the first weapon of `carried` that fires rockets (what the HUD shows the reload
 * of), or `null`.
 */
export function launcherOf<W extends CarriedParts>(carried: readonly W[]): W | null {
  return carried.find(({ weapon }) => weaponCategory(weapon) === 'rockets') ?? null;
}

/**
 * The weapon a type of drone carries, of `weapons`: the one its file names (it carries one at most),
 * or `null`: it carries none. One that is not there is a mistake, and says so (`weaponOf`).
 */
export function droneWeaponOf(
  drone: Pick<DroneDefinition, 'weapons'>,
  weapons: readonly WeaponDefinition[],
): WeaponDefinition | null {
  const [id] = drone.weapons;

  return id === undefined ? null : weaponOf(weapons, id);
}

/**
 * Who carries the weapon `id` in `content`, by their ids: the characters it is in the arsenal of,
 * then the types of enemy, then the types of drone, each in order.
 */
export function carriersOf(
  content: Pick<Content, 'characters' | 'enemies' | 'drones'>,
  id: string,
): string[] {
  return [
    ...content.characters.filter(({ arsenal }) => arsenal.includes(id)).map((each) => each.id),
    ...content.enemies.filter(({ weapon }) => weapon === id).map((each) => each.id),
    ...content.drones.filter(({ weapons }) => weapons.includes(id)).map((each) => each.id),
  ];
}

/**
 * What is wrong with how a weapon fires: what is charged is a salvo or a charge of its own, or a
 * grenade held to be thrown, so a weapon fires on a charge exactly when it has one of them, never
 * two; only a grenade is thrown; a charge she plants is all its weapon has, a press each
 * (`single`), and is armed before it expires; shrapnel comes out of a blast; a burst says how many
 * shots a press asks for, and only a burst does; a beam (`continuous`) fires no rockets, grenades
 * or salvo, and has no magazine to empty; only a beam heats; and only shots hit at once, handle
 * (recoil and spread) and are charged, not rockets, grenades, planted charges nor a beam.
 */
function fireProblems(weapon: WeaponDefinition): string[] {
  const { id, fire, salvo, launcher, grenade, magazine, heat, hitscan, handling, charge } = weapon;
  const { throw: thrown, shrapnel, plant } = weapon;
  const beam = firesBeam(weapon);
  const problems: string[] = [];
  /** Whether it has what fires something other than shots (a salvo too, refused without grenades). */
  const firesNoShots = Boolean(launcher || grenade || salvo || plant) || beam;
  /** What makes it fire something other than shots, as a message says it. */
  const notShots = launcher
    ? 'a launcher'
    : grenade
      ? 'a grenade'
      : salvo
        ? 'a salvo'
        : plant
          ? 'a plant'
          : 'fires a beam ("continuous")';

  if (fire.mode === 'charge' && !salvo && !charge && !thrown) {
    problems.push(
      `The weapon ${id} fires on a charge and has neither a salvo nor a charge, nor a throw: it has nothing to charge.`,
    );
  }
  if (fire.mode !== 'charge' && salvo) {
    problems.push(
      `The weapon ${id} has a salvo and fires "${fire.mode}": a salvo is charged, so its fire's mode is "charge".`,
    );
  }
  if (fire.mode !== 'charge' && charge) {
    problems.push(
      `The weapon ${id} has a charge and fires "${fire.mode}": it fires once charged, so its fire's mode is "charge".`,
    );
  }
  if (salvo && charge) {
    problems.push(
      `The weapon ${id} has both a salvo and a charge: what it charges is one or the other.`,
    );
  }
  if (thrown && fire.mode !== 'charge') {
    problems.push(
      `The weapon ${id} has a throw and fires "${fire.mode}": it is held to aim and let go of to throw, so its fire's mode is "charge".`,
    );
  }
  if (thrown && !grenade) {
    problems.push(`The weapon ${id} has a throw and no grenade: it has nothing to throw.`);
  }
  if (thrown && (salvo || charge)) {
    problems.push(
      `The weapon ${id} has both a throw and a ${salvo ? 'salvo' : 'charge'}: what its trigger holds is one or the other.`,
    );
  }
  if (plant && fire.mode !== 'single') {
    problems.push(
      `The weapon ${id} has a plant and fires "${fire.mode}": a press plants one charge, so its fire's mode is "single".`,
    );
  }
  if (plant && (launcher || grenade || salvo)) {
    problems.push(
      `The weapon ${id} has both a plant and a ${launcher ? 'launcher' : grenade ? 'grenade' : 'salvo'}: she plants what it is, or fires it.`,
    );
  }
  if (plant && plant.expires !== null && plant.expires <= plant.place + plant.arm) {
    problems.push(
      `The weapon ${id} has a charge that expires after ${plant.expires} s and is armed after ${plant.place + plant.arm} s: it would never go off.`,
    );
  }
  if (shrapnel && !launcher && !grenade && !plant) {
    problems.push(
      `The weapon ${id} has shrapnel and no blast: shrapnel comes out of a burst, a rocket's, a grenade's or a planted charge's.`,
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
      `The weapon ${id} has a hitscan and ${notShots}: only shots hit at once, not rockets, grenades, planted charges nor a beam.`,
    );
  }
  if (handling && firesNoShots) {
    problems.push(
      `The weapon ${id} has a handling and ${notShots}: only shots spread and kick her aim, not rockets, grenades, planted charges nor a beam.`,
    );
  }
  if (charge && firesNoShots && !salvo) {
    problems.push(
      `The weapon ${id} has a charge and ${notShots}: only shots are charged, not rockets, grenades, planted charges nor a beam.`,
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
 * What is wrong with a weapon's blast, its rockets', its grenades' or its planted charges': an
 * inner radius is from its centre out to its radius at most.
 */
function blastProblems({ id, launcher, grenade, plant }: WeaponDefinition): string[] {
  return [launcher, grenade, plant].flatMap((blast) => {
    if (!blast) {
      return [];
    }
    const { innerRadius = 0, blastRadius } = blast;

    return innerRadius < 0 || innerRadius > blastRadius
      ? [
          `The weapon ${id} has a blast with an inner radius of ${innerRadius} m: it goes from 0 to the blast's radius (${blastRadius} m) at most.`,
        ]
      : [];
  });
}

/** Each value of `values` that comes again after its first, once, in order. */
function repeatedIn(values: readonly string[]): string[] {
  return [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];
}

/**
 * What is wrong with what each character may carry: her arsenal names weapons there are, each
 * once, and a hold of her own is for a weapon of her arsenal. What she carries (her loadout) is
 * held to her rules by `loadoutProblems` (`lib/loadout.ts`, from `contentProblems`), as a pick is.
 * One whose arsenal has a weapon she plants may have a charge planted (`carries.charges`).
 */
function characterWeaponProblems({
  characters,
  weapons,
}: Pick<Content, 'characters' | 'weapons'>): string[] {
  return characters.flatMap(({ label, arsenal, carries, holds = {} }) => [
    ...arsenal
      .filter((each) => !findWeapon(weapons, each))
      .map((id) => `${label}'s arsenal has "${id}", which is no weapon in content/weapons/.`),
    ...repeatedIn(arsenal).map(
      (id) => `${label}'s arsenal has "${id}" more than once: each weapon is in it once.`,
    ),
    ...Object.keys(holds)
      .filter((each) => !arsenal.includes(each))
      .map((id) => `${label} has a hold of its own for "${id}", which is not in the arsenal.`),
    ...arsenal
      .filter((id) => carries.charges === 0 && findWeapon(weapons, id)?.plant)
      .map(
        (id) =>
          `${label}'s arsenal has "${id}", which is planted, and ${label} may have no charge planted: give "carries" at least 1 of "charges".`,
      ),
  ]);
}

/**
 * What is wrong with what an enemy carries: an enemy fires what its weapon fires, shots or rockets,
 * out of the weapon's magazine when it has one (it reloads: `lib/enemies.ts`). Its shots fly at
 * the weapon's `speed`, those of a weapon that hits at once in her hands too, and its type aims
 * and spreads them (`EnemyTuning`), whatever the weapon's handling says: so it may carry any
 * weapon of hers that fires shots, her assault rifle for one. Grenades are a character's alone,
 * thrown ones with them, and so are shrapnel, a beam and a charge (its AI says when it fires).
 */
function enemyWeaponProblems({ enemies, weapons }: Pick<Content, 'enemies' | 'weapons'>): string[] {
  return enemies.flatMap(({ id, weapon: named }) => {
    const weapon = findWeapon(weapons, named);
    if (!weapon) {
      return [];
    }
    return [
      ...(weapon.grenade
        ? [`${id} carries "${named}", a grenade launcher: only a character fires grenades.`]
        : []),
      ...(weapon.plant
        ? [`${id} carries "${named}", which is planted: only a character plants charges.`]
        : []),
      ...(weapon.shrapnel
        ? [`${id} carries "${named}", which throws shrapnel: only a character's weapon does.`]
        : []),
      ...(firesBeam(weapon)
        ? [
            `${id} carries "${named}", which fires a beam: an enemy fires bolts, and only a character fires a beam.`,
          ]
        : []),
      ...(weapon.charge
        ? [
            `${id} carries "${named}", which fires on a charge: an enemy's AI says when it fires, and only a character charges a shot.`,
          ]
        : []),
    ];
  });
}

/**
 * What a weapon fires that a drone does not, as a message says it: a drone fires shots that fly
 * (`weaponCategory` is `shots`).
 */
const NOT_A_DRONES: Record<Exclude<WeaponCategory, 'shots'>, string> = {
  beam: 'which fires a beam',
  rockets: 'a launcher',
  grenades: 'a grenade launcher',
  planted: 'which is planted',
  hitscan: 'which hits at once (a hitscan)',
};

/**
 * What is wrong with what a type of drone carries: one weapon at most (a drone keeps one time since
 * its last shot, not one a weapon), one there is, that fires shots that fly: no beam, rockets,
 * grenades nor shots that hit at once. And nothing a drone has no use for: no magazine (it never
 * reloads, so it would fire on without one), no handling (it aims its own shots) and no charge (its
 * rate and the squad's turns say when it fires). A type that aims at nothing (`none`) carries none:
 * it would never fire it.
 */
function droneWeaponProblems({ drones, weapons }: Pick<Content, 'drones' | 'weapons'>): string[] {
  return drones.flatMap(({ id, weapons: carried, targeting }) => [
    ...(carried.length > 1
      ? [
          `The drone ${id} carries ${carried.length} weapons: a drone carries one at most, as it keeps one time since its last shot.`,
        ]
      : []),
    ...(targeting.kind === 'none' && carried.length > 0
      ? [
          `The drone ${id} aims at nothing (its targeting is "none") and carries "${carried.join('", "')}": it would never fire it. Give it a targeting that picks a target, or no weapon.`,
        ]
      : []),
    ...carried.flatMap((named) => {
      const weapon = findWeapon(weapons, named);
      if (!weapon) {
        return [`The drone ${id} carries "${named}", which is no weapon in content/weapons/.`];
      }
      const category = weaponCategory(weapon);

      return [
        ...(category !== 'shots'
          ? [
              `The drone ${id} carries "${named}", ${NOT_A_DRONES[category]}: a drone fires shots that fly, nothing else.`,
            ]
          : []),
        ...(weapon.magazine
          ? [
              `The drone ${id} carries "${named}", which has a magazine: a drone never reloads, so it would fire on without one.`,
            ]
          : []),
        ...(weapon.handling
          ? [
              `The drone ${id} carries "${named}", which has a handling (recoil and spread): a drone aims its own shots, and only a character's spread and kick.`,
            ]
          : []),
        ...(weapon.charge
          ? [
              `The drone ${id} carries "${named}", which fires on a charge: a drone fires at its weapon's rate when it is its turn, and only a character charges a shot.`,
            ]
          : []),
      ];
    }),
  ]);
}

/**
 * What is wrong with the weapons of `content`, and with who carries which, each as a sentence that
 * says what to fix (`contentProblems` gives them with the rest): one weapon to an id; every
 * enemy carries one there is; each character's arsenal names weapons there are
 * (`characterWeaponProblems`; her loadout is `loadoutProblems`', in `lib/loadout.ts`, from
 * `contentProblems`); a
 * weapon fires rockets or grenades, not both, how it fires holds together (`fireProblems`), and
 * so does its salvo (`salvoProblems`); an enemy carries nothing only a character may
 * (`enemyWeaponProblems`); a type of drone carries one weapon there is at most, firing shots that
 * fly and nothing a drone has no use for, and none if it aims at nothing (`droneWeaponProblems`);
 * and every weapon is gripped before it is steadied, both short of its muzzle.
 */
export function weaponProblems(
  content: Pick<Content, 'characters' | 'enemies' | 'drones' | 'weapons'>,
): string[] {
  const { enemies, weapons } = content;
  const problems: string[] = [];
  const known = weapons.map(({ id }) => id);

  for (const [index, id] of known.entries()) {
    if (known.indexOf(id) !== index) {
      problems.push(`Two weapons have the id "${id}": each needs its own.`);
    }
  }

  for (const { id, weapon } of enemies) {
    if (!known.includes(weapon)) {
      problems.push(`${id} carries "${weapon}", which is no weapon in content/weapons/.`);
    }
  }

  problems.push(...characterWeaponProblems(content));

  for (const { id, launcher, grenade } of weapons) {
    if (launcher && grenade) {
      problems.push(
        `The weapon ${id} has both a launcher and a grenade: it fires rockets or grenades, not both.`,
      );
    }
  }

  problems.push(...weapons.flatMap(fireProblems));
  problems.push(...weapons.flatMap(salvoProblems));
  problems.push(...weapons.flatMap(blastProblems));
  problems.push(...enemyWeaponProblems(content));
  problems.push(...droneWeaponProblems(content));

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
