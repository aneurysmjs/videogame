import { PHYSICS } from '@/modules/game/lib/bodies';
import { cameraProblems, type CameraSettings } from '@/modules/game/lib/camera';
import type { CharacterTuning, ClipMap } from '@/modules/game/lib/character';
import type { DroneTuning } from '@/modules/game/lib/drones';
import { ENEMY, type EnemyTuning, type EnemyType, type Roster } from '@/modules/game/lib/enemies';
import { ANIMATION_PARTS, type EnemyTypeSounds } from '@/modules/game/lib/enemySounds';
import { type FireTuning, fireSettingsOf } from '@/modules/game/lib/fire';
import { type GrenadeTuning, grenadeSettingsOf } from '@/modules/game/lib/grenades';
import type { HandlingTuning } from '@/modules/game/lib/handling';
import type { HeatTuning } from '@/modules/game/lib/heat';
import type { HitscanTuning } from '@/modules/game/lib/hitscan';
import type { SwitchTuning } from '@/modules/game/lib/inventory';
import { type Box, COVER, type Level } from '@/modules/game/lib/level';
import { type MagazineTuning, magazineSettingsOf } from '@/modules/game/lib/magazine';
import type { AimTuning } from '@/modules/game/lib/mouse';
import type { PropFit } from '@/modules/game/lib/propFit';
import type { RecoilTuning } from '@/modules/game/lib/recoil';
import type { LauncherTuning } from '@/modules/game/lib/rockets';
import type { SalvoTuning } from '@/modules/game/lib/salvo';
import type { ShotStyle } from '@/modules/game/lib/shooting';
import { HUM, hum, type LoopSounds, type NamedSounds } from '@/modules/game/lib/sound';
import type { Tuning } from '@/modules/game/lib/tuning';
import {
  designOf,
  type Hold,
  type HoldPlace,
  type WeaponDesign,
  weaponHold,
  type WeaponLook,
  type WeaponPoints,
  type WeaponTuning,
} from '@/modules/game/lib/weapon';

/**
 * What the game is made of, as data: the types of enemy, the player, the weapons they carry, the
 * drones and the named sounds. Each is a JSON file under `content/`, checked by `infra/content.schema.ts` and gathered
 * by `infra/content.ts` (`CONTENT`). The rules and the views take what they need of it as
 * arguments, and no file in `lib/` names any of it: a new type of enemy is a new file, with no
 * code changed.
 *
 * Definitions are data only: numbers, strings, colours as strings. Behaviour stays code, in
 * `lib/`, with tests; a definition says which of it applies and with what numbers.
 */

/** A stand-in's colours (a robot, drawn while its model loads, or without one). */
export interface StandIn {
  body: string;
  head: string;
}

/**
 * What the laser leaves where it cuts through something (`engine/cutLook.ts`): the face of the
 * cut, as dark as `color` once cool, and `glow`, what it shines while fresh and what the rim round
 * the cut on its outside glows. A colour each; a texture later, once there are textures.
 */
export interface CutFace {
  color: string;
  glow: string;
}

/**
 * A type of enemy: `content/enemies/<name>.json`. Everything that makes it itself, in one place.
 */
export interface EnemyDefinition {
  /** How saved settings and the rules know it. Never changes once shipped. */
  id: EnemyType;
  /** Its name, as the editor shows it. */
  label: string;
  /** Its place in the editor and in the roll of types (`rollType`): unique, lowest first. */
  order: number;
  /** Why it is the way it is: what comments said in code. */
  notes: string;
  /** Its folder in `assets/characters/`, with its `model.glb` (none: the stand-in is drawn). */
  model: string;
  /**
   * Which of its model's own clips plays what, by name (`walk: "Walking"`). Written by
   * `pnpm asset:add`; without it, the game guesses from the names (`sortClips`). A clip in a file
   * of its own (`animations/run.glb`) still wins.
   */
  clips?: ClipMap;
  /** Its numbers, as the editor changes them (the defaults of `Tuning.enemies[id]`). */
  tuning: EnemyTuning;
  /** Where it holds its weapon, and so (with the weapon's muzzle) where its bolts leave from. */
  hold: HoldPlace;
  /** The weapon it carries, by its id (`content/weapons/<id>.json`): its look and its bolts. */
  weapon: string;
  /** Its stand-in's colours. */
  standIn: StandIn;
  /** What a cut through it shows (its weapon's own shows on its weapon). */
  cutFace: CutFace;
  /** What it sounds like (the defaults of `Tuning.enemySounds[id]`). */
  sounds: EnemyTypeSounds;
}

/** The player: `content/player.json`. */
export interface PlayerDefinition {
  notes: string;
  /** Her folder in `assets/characters/`. */
  model: string;
  /** Which of her model's own clips plays what (see `EnemyDefinition.clips`). */
  clips?: ClipMap;
  /** The defaults of `Tuning.character`. */
  tuning: CharacterTuning;
  /** Where she holds her weapon (see `EnemyDefinition.hold`). */
  hold: HoldPlace;
  /** The weapon she carries, by its id: on key 1, and in her hand as a game starts. */
  weapon: string;
  /**
   * The launcher she switches to with key 2, by its id: a weapon with a `launcher`. None, and 2
   * does nothing.
   */
  launcher?: string;
  /**
   * Where she holds her launcher: on her shoulder, the tube over it, not in front of her chest as
   * her gun. None, and it is held at `hold`.
   */
  launcherHold?: HoldPlace;
  /**
   * The grenade launcher she switches to with key 3, by its id: a weapon with a `grenade`, held
   * where she holds her gun. None, and 3 does nothing.
   */
  grenadeLauncher?: string;
  /**
   * The laser she switches to with key 4, by its id: a weapon that fires in the `continuous` mode
   * (its beam), held where she holds her gun. None, and 4 does nothing.
   */
  laser?: string;
}

/**
 * A weapon: `content/weapons/<id>.json`. What it looks like, the three places on it its holder
 * needs, what its shots look like and what they do. Whoever carries it (a character names it
 * by its id) is drawn with it and fires its shots, from where that character holds it.
 */
export interface WeaponDefinition {
  /** Its file's name, and how a character names it. Never changes once shipped. */
  id: string;
  /** Its name, as the editor and the workbench show it. */
  label: string;
  notes: string;
  /**
   * How it is drawn from primitives (`engine/weapon.ts`): until its `model` is in, and for good
   * without one. Its accent is its muzzle flash's colour either way.
   */
  look: WeaponLook;
  /**
   * Its model, `assets/weapons/<model>.glb` (from `pnpm asset:add --kind weapon`), laid with its
   * butt at its held end and scaled to its muzzle; none, and it is drawn from `look`.
   */
  model?: string;
  /** Where the hands go on it, and its muzzle: metres from its held end. */
  points: WeaponPoints;
  /** What its shots look like. */
  shot: ShotStyle;
  /** What a cut through it shows, in an enemy's hands, and through its rockets. */
  cutFace: CutFace;
  /**
   * What its shots do (the defaults of `Tuning.weapons[id]`). A launcher's rocket flies at its
   * `speed`, and its `damage` is what a square hit adds to the blast.
   */
  tuning: WeaponTuning;
  /**
   * How it fires (`lib/fire.ts`): what its trigger does, and how many shots a minute at most,
   * whoever holds it (its `rate`, the defaults of `Tuning.fires[id]`). A rocket or a grenade is a
   * shot: a launcher fires no faster than its rate.
   */
  fire: FireTuning;
  /**
   * What makes its shots hit at once (the defaults of `Tuning.hitscans[id]`): in her hands, a shot
   * hits the first thing on its line within `range` in the step it is fired (`lib/hitscan.ts`),
   * drawn as a tracer from the muzzle to the hit, and its `tuning.speed` is read by nothing. Only
   * on a weapon that fires shots, and only hers: an enemy's shots are bolts that fly. None: its
   * shots fly at its speed.
   */
  hitscan?: HitscanTuning;
  /**
   * Its magazine (the defaults of `Tuning.magazines[id]`): it fires `rounds` and then reloads, for
   * `reload` seconds, the whole magazine at once (`lib/magazine.ts`), from its `reserve` of spare
   * rounds if it has one (its file's alone). In her hands only: an enemy never reloads. None: it
   * fires without one.
   */
  magazine?: MagazineTuning;
  /**
   * Its heat (the defaults of `Tuning.heats[id]`): its beam stays on `beam` seconds from cold
   * before it overheats, and it takes `cool` seconds to cool right down, firing nothing until it
   * has once it overheated (`lib/heat.ts`). Only on a weapon that fires a beam. None: it never
   * heats.
   */
  heat?: HeatTuning;
  /**
   * How it kicks as she fires it (the defaults of `Tuning.recoils[id]`): drawn only, never her
   * aim (`lib/recoil.ts`). None: it does not.
   */
  recoil?: RecoilTuning;
  /**
   * How it handles as she fires it (the defaults of `Tuning.handlings[id]`): where her shots go
   * of what the crosshair asks, its recoil turning her aim and its spread round it, growing as she
   * fires, moves and jumps (`lib/handling.ts`). Only on a weapon that fires shots, and only hers:
   * an enemy's AI aims its own. None: every shot goes to the crosshair.
   */
  handling?: HandlingTuning;
  /**
   * How fast the mouse aims with it in her hand (the defaults of `Tuning.aims[id]`): a share of the
   * camera's mouse speed (`lib/mouse.ts`). Drawn and felt only: the rules take the aim as it comes.
   * None: the camera's own speed.
   */
  aim?: AimTuning;
  /**
   * How fast she switches to it and from it (the defaults of `Tuning.switches[id]`): it comes up in
   * 1 / `equip` seconds and goes away in 1 / `unequip` (`lib/inventory.ts`), and fires only once it
   * is up. An enemy carrying it never switches, so only hers reads it (the rocketeer carries her
   * launcher). None: it comes and goes at once.
   */
  switch?: SwitchTuning;
  /**
   * What makes it a launcher: it fires rockets, not shots, and they burst (the defaults of `Tuning.launchers[id]`). Its `shot` is then its rocket: `width` and
   * `length` its size, `color` its exhaust, `impactColor` its blast. None: a gun.
   */
  launcher?: LauncherTuning;
  /**
   * What makes it a grenade launcher: it fires grenades, which the physics engine moves, and they
   * burst as a rocket does. Its `shot` is then its grenade's look:
   * `color` its fuse light, `impactColor` its blast. Never with a `launcher`.
   */
  grenade?: GrenadeTuning;
  /**
   * The salvo a grenade launcher charges (the defaults of `Tuning.salvos[id]`): the trigger held
   * sets how far, and let go of it sends `count` grenades, one after another, over a circle there
   * (`lib/salvo.ts`). Only with a `grenade`. None: it fires a grenade at a time, at the crosshair.
   */
  salvo?: SalvoTuning;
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

/** The drones: `content/drones.json`. */
export interface DronesDefinition {
  notes: string;
  /** The defaults of `Tuning.drones`. */
  tuning: DroneTuning;
  /** What their shots look like. */
  shot: ShotStyle;
}

/** The camera: `content/camera.json`. */
export interface CameraDefinition {
  notes: string;
  /** How it is set up behind the player (`lib/camera.ts`): the workbench's Camera tab fits it. */
  settings: CameraSettings;
}

/** The sounds the game plays by name: `content/sounds.json`. */
export interface SoundsDefinition {
  notes: string;
  named: NamedSounds;
  loops: LoopSounds;
}

/**
 * A prop: `content/props/<id>.json`. A model drawn in a block's box in place of a coloured box (or
 * as decor), fitted to it (`PropFit`). Only a look: what collides is the box.
 */
export interface PropDefinition {
  /** Its file's name, and how a level's blocks name it. Never changes once shipped. */
  id: string;
  /** Its name, as the workbench shows it. */
  label: string;
  notes: string;
  /** Its model: `assets/props/<model>.glb` (none: the block's coloured box is drawn). */
  model: string;
  /** How its model fits a box (`lib/propFit.ts`). */
  fit: PropFit;
}

/** Something to look at that collides with nothing: a prop drawn in a box of its own. */
export interface Decor extends Box {
  prop: string;
}

/** Which types of enemy a level spawns: `'all'` there are, or these, by id. */
export type LevelEnemies = 'all' | EnemyType[];

/**
 * A level: `content/levels/<id>.json`. What the rules play on (`Level`: the floor, the spawn, the
 * blocks and the patrols), with its name, the types of enemy it spawns and its decor.
 */
export interface LevelDefinition extends Level {
  /** Its file's name, and how the game asks for it. */
  id: string;
  /** Its name, as the workbench shows it. */
  name: string;
  notes: string;
  enemyTypes: LevelEnemies;
  /** Kept lower than a barricade (`contentProblems`), so nothing that looks like cover isn't. */
  decor: Decor[];
}

/** All of it. */
export interface Content {
  /** Every type of enemy, in `order`. */
  enemies: readonly EnemyDefinition[];
  player: PlayerDefinition;
  /** Every weapon, by id. */
  weapons: readonly WeaponDefinition[];
  drones: DronesDefinition;
  camera: CameraDefinition;
  sounds: SoundsDefinition;
  /** Every prop, by id. */
  props: readonly PropDefinition[];
  /** Every level, by id. */
  levels: readonly LevelDefinition[];
}

/** The level `id` in `content`. One that isn't there is a mistake, and says so. */
export function levelOf(content: Content, id: string): LevelDefinition {
  const level = content.levels.find((each) => each.id === id);
  if (!level) {
    throw new Error(
      `No level "${id}" in content/levels/ (there are ${content.levels.map((each) => each.id).join(', ') || 'none'}).`,
    );
  }

  return level;
}

/**
 * The types of enemy `level` spawns, of `enemies`, in order: all of them, or those it names. A
 * level that names none of them spawns as if it named them all: a type that went away never
 * leaves a level with nobody in it.
 */
export function levelEnemies(
  enemies: readonly EnemyDefinition[],
  { enemyTypes }: Pick<LevelDefinition, 'enemyTypes'>,
): readonly EnemyDefinition[] {
  if (enemyTypes === 'all') {
    return enemies;
  }
  const named = enemies.filter(({ id }) => enemyTypes.includes(id));

  return named.length > 0 ? named : enemies;
}

/** The weapon `id` of `weapons`. One that isn't there is a mistake, and says so. */
export function weaponOf(weapons: readonly WeaponDefinition[], id: string): WeaponDefinition {
  const weapon = weapons.find((each) => each.id === id);
  if (!weapon) {
    throw new Error(
      `No weapon "${id}" in content/weapons/ (there are ${weapons.map((each) => each.id).join(', ') || 'none'}).`,
    );
  }

  return weapon;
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
 * The launcher `player` switches to, of `weapons`, as she carries it: on her shoulder
 * (`launcherHold`), or where she holds her gun without one. `null`: she has none.
 */
export function carriedLauncher(
  player: PlayerDefinition,
  weapons: readonly WeaponDefinition[],
): CarriedWeapon | null {
  return player.launcher === undefined
    ? null
    : carriedBy({ hold: player.launcherHold ?? player.hold, weapon: player.launcher }, weapons);
}

/**
 * The grenade launcher `player` switches to with key 3, of `weapons`, held where she holds her
 * gun. `null`: she has none.
 */
export function carriedGrenadeLauncher(
  player: PlayerDefinition,
  weapons: readonly WeaponDefinition[],
): CarriedWeapon | null {
  return player.grenadeLauncher === undefined
    ? null
    : carriedBy({ hold: player.hold, weapon: player.grenadeLauncher }, weapons);
}

/**
 * The laser `player` switches to with key 4, of `weapons`, held where she holds her gun. `null`:
 * she has none.
 */
export function carriedLaser(
  player: PlayerDefinition,
  weapons: readonly WeaponDefinition[],
): CarriedWeapon | null {
  return player.laser === undefined
    ? null
    : carriedBy({ hold: player.hold, weapon: player.laser }, weapons);
}

/**
 * Whether `weapon` fires a beam (the `continuous` mode): it fires no shots, so what its shots do
 * (`tuning`: speed, damage) is not read, and not in the editor (`Tuning.weapons` leaves it out).
 */
export function firesBeam(weapon: Pick<WeaponDefinition, 'fire'>): boolean {
  return weapon.fire.mode === 'continuous';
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
 * where it is held stay its definition's (`carriedBy`).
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
    launcher: definition.launcher ? (tuning.launchers[id] ?? definition.launcher) : null,
    // The editor changes some of a grenade's settings: the rest stay as the file has them.
    grenade: definition.grenade ? { ...definition.grenade, ...tuning.grenades[id] } : null,
    salvo: definition.salvo ? (tuning.salvos[id] ?? definition.salvo) : null,
  };
}

/** What a roster is built from: the types of enemy, and the weapons they carry. */
export type Armoury = Pick<Content, 'enemies' | 'weapons'>;

/** The tuning a roster reads: each type's, and what each weapon does. */
export type RosterTuning = Pick<Tuning, 'enemies'> & WeaponTuningGroups;

/**
 * The types of enemy as the rules take them (`EnemyWorld.roster`): each definition, in order, with
 * its tuning from `tuning` (what the editor has made of it), or its own where `tuning` has none,
 * and its weapon as tuned (`tunedWeapon`), held as the type holds it.
 */
export function rosterOf({ enemies, weapons }: Armoury, tuning: RosterTuning): Roster {
  return enemies.map((definition) => {
    const { weapon, hold } = carriedBy(definition, weapons);
    const tuned = tunedWeapon(weapon, tuning);

    return {
      id: definition.id,
      tuning: tuning.enemies[definition.id] ?? definition.tuning,
      hold,
      weapon: tuned.tuning,
      fire: tuned.fire,
      launcher: tuned.launcher,
    };
  });
}

/** The tuning the definitions give: what the editor starts from, and every reset goes back to. */
export function defaultTuning({ enemies, player, drones, weapons }: Content): Tuning {
  return {
    character: player.tuning,
    drones: drones.tuning,
    enemies: Object.fromEntries(enemies.map(({ id, tuning }) => [id, tuning])),
    enemySounds: Object.fromEntries(enemies.map(({ id, sounds }) => [id, sounds])),
    // What a beam's shots do is nothing: it fires none.
    weapons: Object.fromEntries(
      weapons.flatMap((weapon) => (firesBeam(weapon) ? [] : [[weapon.id, weapon.tuning]])),
    ),
    fires: Object.fromEntries(weapons.map(({ id, fire }) => [id, fireSettingsOf(fire)])),
    hitscans: Object.fromEntries(
      weapons.flatMap(({ id, hitscan }) => (hitscan ? [[id, hitscan]] : [])),
    ),
    launchers: Object.fromEntries(
      weapons.flatMap(({ id, launcher }) => (launcher ? [[id, launcher]] : [])),
    ),
    magazines: Object.fromEntries(
      weapons.flatMap(({ id, magazine }) => (magazine ? [[id, magazineSettingsOf(magazine)]] : [])),
    ),
    heats: Object.fromEntries(weapons.flatMap(({ id, heat }) => (heat ? [[id, heat]] : []))),
    recoils: Object.fromEntries(
      weapons.flatMap(({ id, recoil }) => (recoil ? [[id, recoil]] : [])),
    ),
    handlings: Object.fromEntries(
      weapons.flatMap(({ id, handling }) => (handling ? [[id, handling]] : [])),
    ),
    aims: Object.fromEntries(weapons.flatMap(({ id, aim }) => (aim ? [[id, aim]] : []))),
    switches: Object.fromEntries(
      weapons.flatMap((weapon) => (weapon.switch ? [[weapon.id, weapon.switch]] : [])),
    ),
    grenades: Object.fromEntries(
      weapons.flatMap(({ id, grenade }) => (grenade ? [[id, grenadeSettingsOf(grenade)]] : [])),
    ),
    salvos: Object.fromEntries(weapons.flatMap(({ id, salvo }) => (salvo ? [[id, salvo]] : []))),
  };
}

/** The weapons `player` carries, by their ids: on keys 1 to 4, those she has. */
function herWeapons(player: PlayerDefinition): string[] {
  return [player.weapon, player.launcher, player.grenadeLauncher, player.laser].filter(
    (id) => id !== undefined,
  );
}

/** Who carries the weapon `id` in `content`: the player and the types of enemy, in order. */
export function carriersOf(content: Pick<Content, 'player' | 'enemies'>, id: string): string[] {
  return [
    ...(herWeapons(content.player).includes(id) ? ['player'] : []),
    ...content.enemies.filter(({ weapon }) => weapon === id).map((each) => each.id),
  ];
}

/** Room a shot needs over a barricade to pass it: a hold this much higher clears it. */
const OVER_BARRICADE = 0.1;

/** Every file a definition names, with what names it. */
function filesNamed({ enemies, sounds }: Content): [string, string][] {
  const named: [string, string][] = [
    ...Object.entries(sounds.named).map(([name, { file }]): [string, string] => [
      `sounds.json: ${name}`,
      file,
    ]),
    ...Object.entries(sounds.loops).map(([name, { file }]): [string, string] => [
      `sounds.json: ${name}`,
      file,
    ]),
  ];

  for (const { id, sounds: own } of enemies) {
    for (const part of ANIMATION_PARTS) {
      named.push([`${id}: its ${part} sound`, own.animations[part].file]);
    }
    for (const [index, { file }] of own.behaviours.entries()) {
      named.push([`${id}: its behaviour sound ${index + 1}`, file]);
    }
  }

  // An empty file is no sound, on purpose.
  return named.filter(([, file]) => file !== '');
}

/**
 * What is wrong with how a weapon fires: what is charged is a salvo, so a weapon fires on a charge
 * exactly when it has one; a burst says how many shots a press asks for, and only a burst does;
 * a beam (`continuous`) fires no rockets, grenades or salvo, and has no magazine to empty; only
 * a beam heats; and only shots hit at once, and handle (recoil and spread), not rockets, grenades
 * nor a beam.
 */
function fireProblems({
  id,
  fire,
  salvo,
  launcher,
  grenade,
  magazine,
  heat,
  hitscan,
  handling,
}: WeaponDefinition): string[] {
  const problems: string[] = [];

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
  if (fire.mode === 'continuous' && (launcher || grenade || salvo || magazine)) {
    problems.push(
      `The weapon ${id} fires a beam ("continuous") and has a ${launcher ? 'launcher' : grenade ? 'grenade' : salvo ? 'salvo' : 'magazine'}: a beam fires no rockets nor grenades, and has no rounds.`,
    );
  }
  if (fire.mode !== 'continuous' && heat) {
    problems.push(
      `The weapon ${id} has a heat and fires "${fire.mode}": only a beam ("continuous") heats.`,
    );
  }
  if (hitscan && (launcher || grenade || salvo || fire.mode === 'continuous')) {
    problems.push(
      `The weapon ${id} has a hitscan and ${launcher ? 'a launcher' : grenade ? 'a grenade' : salvo ? 'a salvo' : 'fires a beam ("continuous")'}: only shots hit at once, not rockets, grenades nor a beam.`,
    );
  }
  if (handling && (launcher || grenade || salvo || fire.mode === 'continuous')) {
    problems.push(
      `The weapon ${id} has a handling and ${launcher ? 'a launcher' : grenade ? 'a grenade' : salvo ? 'a salvo' : 'fires a beam ("continuous")'}: only shots spread and kick her aim, not rockets, grenades nor a beam.`,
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
 * What is wrong with `content` that its schema can't see, each as a sentence that says what to
 * fix; none, and it is fit to ship. Every sound it names is a recording in `library` (file
 * names), every weapon a character names is one there is, and its numbers keep what the rules
 * assume: an enemy chasing is slower than the player (or nobody gets away), every weapon is held
 * over a barricade (or "low enough to shoot over" stops being true), an enemy's at its eye and
 * within its shoulders (where the rules check its line of fire), every weapon gripped before it
 * is steadied and both short of its muzzle, a weapon fires on a charge exactly when it has a salvo,
 * in bursts exactly when it says how many shots, and a beam with nothing else (`fireProblems`),
 * only her laser fires a beam, every salvo within its launcher's reach and magazine (`salvoProblems`), and the laser's hum never drowns an enemy firing.
 * The camera's normal view is between how far the mouse tilts it up and down (`cameraProblems`).
 * Each level names only types of enemy and props there are, and its decor is lower than a
 * barricade, so nothing that looks like cover lets shots through.
 */
export function contentProblems(content: Content, library: readonly string[]): string[] {
  const problems: string[] = [];
  const { enemies, player, weapons } = content;

  for (const [what, file] of filesNamed(content)) {
    if (!library.includes(file)) {
      problems.push(`${what} is "${file}", which is not in assets/sounds/.`);
    }
  }

  if (enemies.length === 0) {
    problems.push('There is no type of enemy: content/enemies/ needs at least one definition.');
  }

  const known = weapons.map(({ id }) => id);
  for (const { id, weapon } of [{ id: 'The player', ...player }, ...enemies]) {
    if (!known.includes(weapon)) {
      problems.push(`${id} carries "${weapon}", which is no weapon in content/weapons/.`);
    }
  }

  if (player.launcher !== undefined && !weapons.some(({ id }) => id === player.launcher)) {
    problems.push(
      `The player's launcher is "${player.launcher}", which is no weapon in content/weapons/.`,
    );
  } else if (
    player.launcher !== undefined &&
    !weapons.some(({ id, launcher }) => id === player.launcher && launcher)
  ) {
    problems.push(
      `The player's launcher is "${player.launcher}", a weapon that fires no rockets: it has no launcher.`,
    );
  }

  if (player.grenadeLauncher !== undefined) {
    const lobber = weapons.find(({ id }) => id === player.grenadeLauncher);
    if (!lobber) {
      problems.push(
        `The player's grenade launcher is "${player.grenadeLauncher}", which is no weapon in content/weapons/.`,
      );
    } else if (!lobber.grenade) {
      problems.push(
        `The player's grenade launcher is "${player.grenadeLauncher}", a weapon that fires no grenades: it has no grenade.`,
      );
    }
  }

  if (player.laser !== undefined) {
    const laser = weapons.find(({ id }) => id === player.laser);
    if (!laser) {
      problems.push(
        `The player's laser is "${player.laser}", which is no weapon in content/weapons/.`,
      );
    } else if (!firesBeam(laser)) {
      problems.push(
        `The player's laser is "${player.laser}", a weapon that fires "${laser.fire.mode}": a laser fires its beam, "continuous".`,
      );
    }
  }
  // A beam is fired from her laser's key alone: the step fires her other keys' weapons as shots.
  for (const [key, id] of [
    ['weapon', player.weapon],
    ['launcher', player.launcher],
    ['grenade launcher', player.grenadeLauncher],
  ] as const) {
    if (weapons.some((each) => each.id === id && firesBeam(each))) {
      problems.push(
        `The player's ${key} is "${id}", a weapon that fires a beam: a beam is fired from her laser's key (4) alone.`,
      );
    }
  }

  for (const { id, launcher, grenade } of weapons) {
    if (launcher && grenade) {
      problems.push(
        `The weapon ${id} has both a launcher and a grenade: it fires rockets or grenades, not both.`,
      );
    }
  }

  problems.push(...weapons.flatMap(fireProblems));
  problems.push(...weapons.flatMap(salvoProblems));

  // An enemy fires what its weapon fires: shots or rockets. Grenades are the player's alone, and
  // so are shots that hit at once, a handling (its AI aims its own) and reloading: an enemy's
  // weapon with a magazine would fire on without one.
  for (const { id, weapon } of enemies) {
    if (weapons.some((each) => each.id === weapon && each.grenade)) {
      problems.push(
        `${id} carries "${weapon}", a grenade launcher: only the player fires grenades.`,
      );
    }
    if (weapons.some((each) => each.id === weapon && firesBeam(each))) {
      problems.push(
        `${id} carries "${weapon}", which fires a beam: an enemy fires bolts, and only the player fires a beam.`,
      );
    }
    if (weapons.some((each) => each.id === weapon && each.hitscan)) {
      problems.push(
        `${id} carries "${weapon}", which hits at once (a hitscan): an enemy's shots are bolts that fly, and only the player's hit at once.`,
      );
    }
    if (weapons.some((each) => each.id === weapon && each.handling)) {
      problems.push(
        `${id} carries "${weapon}", which has a handling (recoil and spread): an enemy's AI aims its own shots, and only the player's spread and kick.`,
      );
    }
    if (weapons.some((each) => each.id === weapon && each.magazine)) {
      problems.push(
        `${id} carries "${weapon}", which has a magazine: only the player reloads, so it would fire on without one.`,
      );
    }
  }

  for (const { id, points } of weapons) {
    if (!(points.grip < points.support && points.support < points.muzzle)) {
      problems.push(
        `The weapon ${id} has its grip at ${points.grip} m and its support at ${points.support} m: the grip comes first, then the support, both short of the muzzle (${points.muzzle} m).`,
      );
    }
  }

  for (const { id, tuning, hold } of enemies) {
    if (hold.height !== ENEMY.eyeHeight) {
      problems.push(
        `${id} holds its weapon ${hold.height} m up, not at its eye (${ENEMY.eyeHeight} m), where the rules look for a line of fire.`,
      );
    }
    if (Math.abs(hold.side) > ENEMY.width / 2) {
      problems.push(
        `${id} holds its weapon ${hold.side} m to its side, outside its shoulders (${ENEMY.width / 2} m): it would fire from where it has no line of fire.`,
      );
    }
    if (tuning.chaseSpeed >= player.tuning.speed) {
      problems.push(
        `${id} chases at ${tuning.chaseSpeed} m/s, not under the player's ${player.tuning.speed}: nobody could get away.`,
      );
    }
    if (hold.height < COVER.barricade.height + OVER_BARRICADE) {
      problems.push(
        `${id} holds its weapon ${hold.height} m up, too low to shoot over a ${COVER.barricade.height} m barricade.`,
      );
    }
  }

  const loudestHum = hum(HUM.fullSwing).volume;
  if (loudestHum > content.sounds.named.enemyShot.volume) {
    problems.push(
      `An enemy firing (${content.sounds.named.enemyShot.volume}) is quieter than the laser's hum at its loudest (${loudestHum}): the hum would drown it.`,
    );
  }

  if (player.hold.height < COVER.barricade.height + OVER_BARRICADE) {
    problems.push(
      `The player holds her weapon ${player.hold.height} m up, too low to shoot over a ${COVER.barricade.height} m barricade.`,
    );
  }
  if (player.launcherHold && player.launcherHold.height < COVER.barricade.height + OVER_BARRICADE) {
    problems.push(
      `The player holds her launcher ${player.launcherHold.height} m up, too low to shoot over a ${COVER.barricade.height} m barricade.`,
    );
  }

  return [...problems, ...cameraProblems(content.camera.settings), ...levelProblems(content)];
}

/** What a level of `content` names that is not there, and decor that would look like cover. */
function levelProblems({ levels, enemies, props }: Content): string[] {
  const problems: string[] = [];
  const types = enemies.map(({ id }) => id);
  const known = props.map(({ id }) => id);

  for (const { id, enemyTypes, blocks, decor } of levels) {
    for (const type of enemyTypes === 'all' ? [] : enemyTypes) {
      if (!types.includes(type)) {
        problems.push(
          `Level ${id} spawns "${type}", which is no type of enemy in content/enemies/.`,
        );
      }
    }
    for (const [index, { prop }] of blocks.entries()) {
      if (prop !== undefined && !known.includes(prop)) {
        problems.push(
          `Level ${id}: block ${index} is drawn as "${prop}", which is no prop in content/props/.`,
        );
      }
    }
    for (const [index, { prop, max }] of decor.entries()) {
      if (!known.includes(prop)) {
        problems.push(
          `Level ${id}: decor ${index} is "${prop}", which is no prop in content/props/.`,
        );
      }
      if (max.y >= COVER.barricade.height) {
        problems.push(
          `Level ${id}: decor ${index} is ${max.y} m high, not lower than a barricade (${COVER.barricade.height} m): it would look like cover and let shots through.`,
        );
      }
    }
  }

  return problems;
}

/**
 * Every clip a definition names (`clips`) that is not in its model's file. `models` gives each
 * model folder's clips by name (from `assets/manifest.json`); a folder with no model is left
 * alone, since its stand-in plays no clip.
 */
export function clipProblems(
  content: Content,
  models: Readonly<Record<string, readonly string[]>>,
): string[] {
  const named = [
    { what: 'The player', model: content.player.model, clips: content.player.clips },
    ...content.enemies.map(({ label, model, clips }) => ({ what: label, model, clips })),
  ];

  return named.flatMap(({ what, model, clips = {} }) => {
    const there = models[model];
    if (!there) {
      return [];
    }

    return Object.entries(clips)
      .filter(([, name]) => name !== undefined && !there.includes(name))
      .map(
        ([slot, name]) =>
          `${what}'s ${slot} is the clip "${name}", which is not in ${model}/model.glb (it has ${there.join(', ')}).`,
      );
  });
}
