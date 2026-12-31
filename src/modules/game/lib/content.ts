import { cameraProblems, type CameraSettings } from '@/modules/game/lib/camera';
import type { CharacterTuning, ClipMap } from '@/modules/game/lib/character';
import { type ChargeTuning, chargeSettingsOf } from '@/modules/game/lib/charge';
import type {
  DroneAbility,
  DroneInterceptor,
  DroneMovement,
  DroneRole,
  DroneTargeting,
  DroneTuning,
  SquadTuning,
} from '@/modules/game/lib/drones';
import { ENEMY, type EnemyTuning, type EnemyType, type Roster } from '@/modules/game/lib/enemies';
import { ANIMATION_PARTS, type EnemyTypeSounds } from '@/modules/game/lib/enemySounds';
import { blastShapeOf } from '@/modules/game/lib/explosions';
import { type FireTuning, fireSettingsOf } from '@/modules/game/lib/fire';
import { type GrenadeTuning, grenadeSettingsOf } from '@/modules/game/lib/grenades';
import type { HandlingTuning } from '@/modules/game/lib/handling';
import type { HeatTuning } from '@/modules/game/lib/heat';
import type { HitscanTuning } from '@/modules/game/lib/hitscan';
import type { SwitchTuning } from '@/modules/game/lib/inventory';
import { type Box, COVER, type Level } from '@/modules/game/lib/level';
import { defaultLoadout, loadoutProblems } from '@/modules/game/lib/loadout';
import { type MagazineTuning, magazineSettingsOf } from '@/modules/game/lib/magazine';
import type { AimTuning } from '@/modules/game/lib/mouse';
import { plantSettingsOf, type PlantTuning } from '@/modules/game/lib/planted';
import type { PropFit } from '@/modules/game/lib/propFit';
import type { RecoilTuning } from '@/modules/game/lib/recoil';
import { type LauncherTuning, launcherSettingsOf } from '@/modules/game/lib/rockets';
import type { SalvoTuning } from '@/modules/game/lib/salvo';
import type { ScopeTuning } from '@/modules/game/lib/scope';
import type { ShotStyle } from '@/modules/game/lib/shooting';
import type { ShrapnelTuning } from '@/modules/game/lib/shrapnel';
import { HUM, hum, type LoopSounds, type NamedSounds } from '@/modules/game/lib/sound';
import { throwSettingsOf, type ThrowTuning } from '@/modules/game/lib/throw';
import type { Tuning } from '@/modules/game/lib/tuning';
import {
  type HoldPlace,
  type WeaponLook,
  type WeaponPoints,
  type WeaponTuning,
} from '@/modules/game/lib/weapon';
import {
  carriedBy,
  readsShots,
  tunedWeapon,
  weaponBlast,
  type WeaponTuningGroups,
  weaponProblems,
} from '@/modules/game/lib/weaponRegistry';

/**
 * What the game is made of, as data: the types of enemy, the characters a player plays, the
 * weapons they carry, the types of drone and their squad, and the named sounds. Each is a JSON file under `content/`, checked by `infra/content.schema.ts` and gathered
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

/**
 * A character a player plays: `content/characters/<name>.json`. Everything that makes her herself,
 * in one place: a new character is a new file, with no code changed.
 */
export interface CharacterDefinition {
  /**
   * Who she is, as a loadout names her (`Loadout.character`): what a pick of hers is kept under
   * and checked against (`characterOf`), and her settings' key (`Tuning.characters`). Never
   * changes once shipped.
   */
  id: string;
  /** Her name, as the editor shows it. */
  label: string;
  /** Her place among the characters: unique, lowest first. The first is played by default. */
  order: number;
  notes: string;
  /** Her folder in `assets/characters/`. */
  model: string;
  /** Which of her model's own clips plays what (see `EnemyDefinition.clips`). */
  clips?: ClipMap;
  /** The defaults of `Tuning.characters[id]`. */
  tuning: CharacterTuning;
  /**
   * Where she holds a weapon (see `EnemyDefinition.hold`): every one of hers, unless `holds` gives
   * it a place of its own.
   */
  hold: HoldPlace;
  /**
   * Where she holds a weapon with a place of its own, by its id: her rocket launcher on her
   * shoulder, the tube over it, not in front of her chest as her gun. A weapon not in it is held at
   * `hold`. Each is a weapon of her `arsenal` (`weaponProblems`).
   */
  holds?: Record<string, HoldPlace>;
  /**
   * Every weapon she may carry, by its id: what a loadout of hers is picked from. Any weapon may be
   * one of them, whatever it fires.
   */
  arsenal: string[];
  /** How many of each kind of thing she may carry into a game: a pick's caps (`loadoutRulesOf`). */
  carries: CarryCaps;
  /**
   * What she carries into a game when none is picked (`defaultLoadout`, `gameSetup`), and what the
   * loadout screen opens with when she has no pick kept: held to her rules as any pick is
   * (`contentProblems`).
   */
  loadout: DefaultLoadout;
  /**
   * Her specials, by their ids: hers for good, never picked. None exist yet, so the list is empty
   * in every file, and the schema and `contentProblems` refuse an entry.
   */
  specials: readonly string[];
}

/**
 * How many of each kind of thing a character may carry into a game, her weapons and her drones, and
 * how many charges she may have planted in it.
 */
export interface CarryCaps {
  /** Weapons at most, on her keys: 1 to as many as she has keys (`WEAPON_KEYS`). */
  weapons: number;
  /**
   * How many drones fly with her: her drones' slots, 0 to 12 (0: she flies none). A pick fills
   * every one (`loadoutRulesOf`, which alone reads it: where a rank will give more).
   */
  drones: number;
  /**
   * Charges she may have planted at once (`lib/planted.ts`), whichever weapons plant them, apart
   * from those she has left: 0 for one whose arsenal has none to plant.
   */
  charges: number;
}

/**
 * What a game is played with: who plays, and what she carries, picked from her `arsenal`, and the
 * drones that fly with her. The game takes it as it is given, so long as it is the content's
 * character and its drones types there are (`gameSetup`); what a pick may be is
 * `loadoutProblems`'. Whatever takes one takes it whole.
 */
export interface Loadout {
  /** Who plays, by her id (`CharacterDefinition.id`). */
  character: string;
  /**
   * Her weapons, by their ids, in the order of her keys: the first on key 1 (in her hand as a game
   * starts), the next on 2, and so on. Each once, one beam at most, as many as she has keys at
   * most (`WEAPON_KEYS`), and as many as she `carries` in a pick.
   */
  weapons: readonly string[];
  /**
   * The drones that fly with her, each by its type's id (`DroneDefinition.id`): a type may come
   * more than once, and their order means nothing (a bag: the game gives out lanes in the types'
   * `order`, `squadOf`). As many as she `carries` in a pick.
   */
  drones: readonly string[];
}

/**
 * A character's own loadout, as her file says it: a `Loadout` but for who plays, which is the
 * file's. Whatever a loadout gains, it gains.
 */
export type DefaultLoadout = Omit<Loadout, 'character'>;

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
   * drawn as a tracer from the muzzle to the hit. Only on a weapon that fires shots, and only in
   * her hands: an enemy that carries it fires bolts that fly, at its `tuning.speed`, which nothing
   * else reads. None: its shots fly at its speed.
   */
  hitscan?: HitscanTuning;
  /**
   * Its magazine (the defaults of `Tuning.magazines[id]`): it fires `rounds` and then reloads, for
   * `reload` seconds, the whole magazine at once (`lib/magazine.ts`), from its `reserve` of spare
   * rounds if it has one (its file's alone). An enemy that carries it fires out of it too, a burst
   * at a time, and reloads it from nothing once it is empty (`lib/enemies.ts`). None: it fires
   * without one.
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
  /**
   * What makes it a grenade she throws by hand (its `loft` the defaults of `Tuning.throws[id]`):
   * its fire's mode is `charge`, the trigger held shows the arc it would take, and let go of
   * throws it (`lib/throw.ts`), at the weapon's `speed`. Whether its fuse runs from the press
   * (`cook`) is its file's alone. Only with a `grenade`, never with a `salvo` or a `charge`, and
   * only hers. None: it is fired.
   */
  throw?: ThrowTuning;
  /**
   * What makes it a charge she plants by hand (its reach, its times and its blast the defaults of
   * `Tuning.plants[id]`): its fire's mode is `single`, the trigger held shows the spot it would go
   * on, and let go of plants it there, on the level or on an enemy (`lib/planted.ts`); once armed,
   * F sets it off. When it `expires` is its file's alone. Its `tuning` is then read by nothing: it
   * flies nowhere and strikes nobody. Never with a `launcher`, a `grenade` or a `salvo`, and only
   * hers. None: it is not planted.
   */
  plant?: PlantTuning;
  /**
   * What its burst throws out besides its blast (the defaults of `Tuning.shrapnels[id]`): `count`
   * rays evenly every way, each taking `damage` off the first person it meets within `range`
   * (`lib/shrapnel.ts`). Only with a blast (a `launcher`'s, a `grenade`'s or a `plant`'s), and
   * only hers. None: its blast alone.
   */
  shrapnel?: ShrapnelTuning;
  /**
   * What makes it fire on a charge of its own (its `duration` the defaults of
   * `Tuning.charges[id]`): its fire's mode is `charge`, the trigger held fills it, and full, it
   * fires by itself, once; let go of first, nothing fires (`lib/charge.ts`). Its `laser` (its
   * file's alone) is shown from its muzzle along her aim while it charges, and the enemies fighting
   * her get out of its way. Only on a weapon that fires shots, never with a `salvo`, and only hers:
   * an enemy's AI says when it fires. None: it fires as its mode says.
   */
  charge?: ChargeTuning;
  /**
   * What makes it a weapon she looks through (the defaults of `Tuning.scopes[id]`): the right
   * button held brings it up to her eye, the camera behind its lens, and the lens shows what she
   * aims at `zoom` times nearer (`lib/scope.ts`). Seen only: her shots go as they would. Only hers:
   * an enemy that carries it never looks through it. None: the right button does nothing with it.
   */
  scope?: ScopeTuning;
}

/**
 * How a drone of a type is drawn while it has no model (`engine/drones.ts`): its body's colour, and
 * its lights' (its eye and its band), which tell what it is doing.
 */
export interface DroneLook {
  body: string;
  /** Nothing to shoot at. */
  idle: string;
  /** Locked on to an enemy. */
  locked: string;
  /** Firing, and lifting its owner: what its lights flare to. */
  firing: string;
  /**
   * Repairing its owner (`repairsOwner`): what its lights show all the while. Every type has one; a
   * type that cannot repair never shows it.
   */
  repairing: string;
  /** Its owner is down: no power. */
  off: string;
}

/**
 * A type of drone: `content/drones/<id>.json`, named for its id. Everything that makes it itself,
 * in one place: a new type of drone is a new file, with no code changed.
 */
export interface DroneDefinition {
  /** Its file's name, and how a squad and saved settings name it. Never changes once shipped. */
  id: string;
  /** Its name, as the editor shows it. */
  label: string;
  /**
   * Its place among the types of drone: unique, lowest first. A squad's lanes go to its types in
   * this order (`squadOf`).
   */
  order: number;
  notes: string;
  /** Its main part in a fight: names it for the people who pick drones; no rule reads it. */
  role: DroneRole;
  /**
   * How it flies (`lib/drones.ts`): `orbit`, a lap round her on its lane's route, or `follow`, at a
   * spot of its own fixed to where she faces (`FOLLOW_SPOTS`).
   */
  movement: DroneMovement;
  /**
   * Whom it shoots: `nearest`, the nearest enemy within its `range` with a clear line, or `none`,
   * nobody (then it carries no weapon: `contentProblems`).
   */
  targeting: DroneTargeting;
  /**
   * What it stops of what is fired at her, a slot each, none or more (`lib/intercept.ts`):
   * `bullets`, the enemies' shots in flight, as many as its `bulletAmmo`; `projectiles`, their
   * rockets and grenades, as many as its `projectileAmmo`. One of a kind at most.
   */
  interceptors: readonly DroneInterceptor[];
  /**
   * What else it can do, none or more: `lift`, under her feet on a jump made in the air; `repair`,
   * her health back at its `repairRate` while she is hurt and near it.
   */
  abilities: readonly DroneAbility[];
  /**
   * The weapons it carries, by id (`content/weapons/`): one at most, or none (then it never
   * fires). Its shots fly, look and hit as that weapon's do, at its rate (`droneWeaponOf`).
   */
  weapons: readonly string[];
  /**
   * The defaults of `Tuning.drones[id]`: every type has every setting, and its capabilities read
   * those they need (`DRONE_SETTINGS_READ`).
   */
  tuning: DroneTuning;
  /** How it is drawn while it has no model. */
  look: DroneLook;
}

/** What every drone of a squad shares, whatever its type: `content/squad.json`. */
export interface SquadDefinition {
  notes: string;
  /** The defaults of `Tuning.squad`. */
  tuning: SquadTuning;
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
  /** Every character a player may play, in `order`: one at least, the first played by default. */
  characters: readonly CharacterDefinition[];
  /** Every weapon, by id. */
  weapons: readonly WeaponDefinition[];
  /** Every type of drone, in `order`: one at least. */
  drones: readonly DroneDefinition[];
  /** What a squad of drones shares. */
  squad: SquadDefinition;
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
      magazine: tuned.magazine && magazineSettingsOf(tuned.magazine),
      rocket: tuned.launcher && {
        speed: tuned.tuning.speed,
        radius: weapon.shot.width / 2,
        launcher: tuned.launcher,
      },
    };
  });
}

/** The tuning the definitions give: what the editor starts from, and every reset goes back to. */
export function defaultTuning({ enemies, characters, drones, squad, weapons }: Content): Tuning {
  return {
    characters: Object.fromEntries(characters.map(({ id, tuning }) => [id, tuning])),
    drones: Object.fromEntries(drones.map(({ id, tuning }) => [id, tuning])),
    squad: squad.tuning,
    enemies: Object.fromEntries(enemies.map(({ id, tuning }) => [id, tuning])),
    enemySounds: Object.fromEntries(enemies.map(({ id, sounds }) => [id, sounds])),
    // What a beam's shots do is nothing, and a planted charge's: they fire none.
    weapons: Object.fromEntries(
      weapons.flatMap((weapon) => (readsShots(weapon) ? [[weapon.id, weapon.tuning]] : [])),
    ),
    fires: Object.fromEntries(weapons.map(({ id, fire }) => [id, fireSettingsOf(fire)])),
    hitscans: Object.fromEntries(
      weapons.flatMap(({ id, hitscan }) => (hitscan ? [[id, hitscan]] : [])),
    ),
    launchers: Object.fromEntries(
      weapons.flatMap(({ id, launcher }) => (launcher ? [[id, launcherSettingsOf(launcher)]] : [])),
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
    // Only the blasts whose file shapes them: the others have no row for it.
    blasts: Object.fromEntries(
      weapons.flatMap((weapon) => {
        const blast = weaponBlast({
          launcher: weapon.launcher ?? null,
          grenade: weapon.grenade ?? null,
          plant: weapon.plant ?? null,
        });
        const shape = blast && blastShapeOf(blast);

        return shape ? [[weapon.id, shape]] : [];
      }),
    ),
    shrapnels: Object.fromEntries(
      weapons.flatMap(({ id, shrapnel }) => (shrapnel ? [[id, shrapnel]] : [])),
    ),
    salvos: Object.fromEntries(weapons.flatMap(({ id, salvo }) => (salvo ? [[id, salvo]] : []))),
    throws: Object.fromEntries(
      weapons.flatMap((weapon) =>
        weapon.throw ? [[weapon.id, throwSettingsOf(weapon.throw)]] : [],
      ),
    ),
    plants: Object.fromEntries(
      weapons.flatMap(({ id, plant }) => (plant ? [[id, plantSettingsOf(plant)]] : [])),
    ),
    charges: Object.fromEntries(
      weapons.flatMap(({ id, charge }) => (charge ? [[id, chargeSettingsOf(charge)]] : [])),
    ),
    scopes: Object.fromEntries(weapons.flatMap(({ id, scope }) => (scope ? [[id, scope]] : []))),
  };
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
 * What is wrong with `content` that its schema can't see, each as a sentence that says what to
 * fix; none, and it is fit to ship. Every sound it names is a recording in `library` (file
 * names); its weapons, and who carries which, are as the registry wants them (`weaponProblems`,
 * `lib/weaponRegistry.ts`: one weapon to an id, every one a character names there, how each
 * fires, its salvo, what no enemy may carry, its points in order); each character's own loadout
 * keeps to her rules as any pick is (`loadoutProblems`, `lib/loadout.ts`: her cap, her arsenal, a
 * weapon on one key only and one beam at most), and she has no special (there are none yet); and
 * its numbers keep what the rules assume: an enemy chasing is slower than every character runs
 * (or somebody never gets away), every weapon is held over a barricade (or "low enough to shoot
 * over" stops being true), an enemy's at its eye and within its shoulders (where the rules check
 * its line of fire), and the laser's hum never drowns an enemy firing.
 * The camera's normal view is between how far the mouse tilts it up and down (`cameraProblems`).
 * Each level names only types of enemy and props there are, and its decor is lower than a
 * barricade, so nothing that looks like cover lets shots through.
 */
export function contentProblems(content: Content, library: readonly string[]): string[] {
  const problems: string[] = [];
  const { enemies, characters } = content;

  for (const [what, file] of filesNamed(content)) {
    if (!library.includes(file)) {
      problems.push(`${what} is "${file}", which is not in assets/sounds/.`);
    }
  }

  if (enemies.length === 0) {
    problems.push('There is no type of enemy: content/enemies/ needs at least one definition.');
  }

  problems.push(...weaponProblems(content));
  for (const character of characters) {
    problems.push(
      ...loadoutProblems(defaultLoadout(character), {
        content,
        named: `${character.label}'s loadout`,
      }).map(({ message }) => message),
    );
    for (const special of character.specials) {
      problems.push(
        `${character.label} has the special "${special}", and there are no specials yet: the list stays empty.`,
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
    for (const character of characters) {
      if (tuning.chaseSpeed >= character.tuning.speed) {
        problems.push(
          `${id} chases at ${tuning.chaseSpeed} m/s, not under ${character.label}'s run of ${character.tuning.speed}: nobody playing ${character.label} could get away.`,
        );
      }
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

  for (const { label, hold, holds = {} } of characters) {
    if (hold.height < COVER.barricade.height + OVER_BARRICADE) {
      problems.push(
        `${label} holds weapons ${hold.height} m up, too low to shoot over a ${COVER.barricade.height} m barricade.`,
      );
    }
    for (const [id, { height }] of Object.entries(holds)) {
      if (height < COVER.barricade.height + OVER_BARRICADE) {
        problems.push(
          `${label} holds "${id}" ${height} m up, too low to shoot over a ${COVER.barricade.height} m barricade.`,
        );
      }
    }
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
  const named = [...content.characters, ...content.enemies].map(({ label, model, clips }) => ({
    what: label,
    model,
    clips,
  }));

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
