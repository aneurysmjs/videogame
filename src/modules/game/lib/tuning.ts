import type { CharacterTuning, CharacterTunings } from '@/modules/game/lib/character';
import type { ChargeSettings, ChargeSettingTunings } from '@/modules/game/lib/charge';
import type { DroneTuning, DroneTunings, SquadTuning } from '@/modules/game/lib/drones';
import type { EnemyTuning, EnemyTunings } from '@/modules/game/lib/enemies';
import type { EnemySounds } from '@/modules/game/lib/enemySounds';
import type { BlastShape, BlastShapeTunings } from '@/modules/game/lib/explosions';
import type { FireSettings, FireSettingTunings } from '@/modules/game/lib/fire';
import type { GrenadeSettings, GrenadeSettingTunings } from '@/modules/game/lib/grenades';
import type { HandlingTuning, HandlingTunings } from '@/modules/game/lib/handling';
import type { HeatTuning, HeatTunings } from '@/modules/game/lib/heat';
import type { HitscanTuning, HitscanTunings } from '@/modules/game/lib/hitscan';
import type { SwitchTuning, SwitchTunings } from '@/modules/game/lib/inventory';
import type { MagazineSettings, MagazineSettingTunings } from '@/modules/game/lib/magazine';
import type { AimTuning, AimTunings } from '@/modules/game/lib/mouse';
import type { PlantSettings, PlantSettingTunings } from '@/modules/game/lib/planted';
import type { RecoilTuning, RecoilTunings } from '@/modules/game/lib/recoil';
import type { LauncherSettings, LauncherSettingTunings } from '@/modules/game/lib/rockets';
import type { SalvoTuning, SalvoTunings } from '@/modules/game/lib/salvo';
import type { ScopeTuning, ScopeTunings } from '@/modules/game/lib/scope';
import type { ShrapnelTuning, ShrapnelTunings } from '@/modules/game/lib/shrapnel';
import type { ThrowSettings, ThrowSettingTunings } from '@/modules/game/lib/throw';
import type { WeaponTuning, WeaponTunings } from '@/modules/game/lib/weapon';

/**
 * Everything the editor can change while the game runs, and the one table that says how: each
 * setting's label, its range and step, and a line on what it does (the label and the line as keys
 * of the studio's text, `tuning.<group>.<key>.label` and `.hint`; the characters' keep
 * `tuning.character.…`, from when there was one). The sliders are drawn from
 * this table and the schema that checks a tuning (`infra/tuning.schema.ts`) is built from it, so
 * the two can't disagree about what a valid value is.
 */

/**
 * The characters, the drones and their squad, the enemies and the weapons. The enemies' group
 * holds every type's settings (`EnemyTunings`, one `EnemyTuning` per type of enemy, by its id),
 * all with the same rows (`TUNING_FIELDS.enemies`): a new type of enemy needs no new group. The
 * characters' group is the same, by character (`CharacterTunings`), the drones', by type of drone
 * (`DroneTunings`), and the weapons', by weapon (`WeaponTunings`). Their defaults are the definitions' (`defaultTuning`, `lib/content.ts`; the
 * shipped ones are `DEFAULT_TUNING`, `infra/content.ts`).
 */
export interface Tuning {
  /** Each character's settings, by her id: the game reads those of the one played. */
  characters: CharacterTunings;
  /** Each type of drone's settings, by its id: every drone flies and shoots as its type's say. */
  drones: DroneTunings;
  /** What the squad of drones shares: the gap between their turns. */
  squad: SquadTuning;
  enemies: EnemyTunings;
  /** What each weapon's shots do, by its id: whoever carries it fires them so. */
  weapons: WeaponTunings;
  /**
   * How fast each weapon fires at most, in shots a minute, by its id (`FireSettings`; its mode is
   * its file's): every weapon has one.
   */
  fires: FireSettingTunings;
  /**
   * How far each hitscan weapon's shot reaches, by its id: only the weapons that hit at once
   * (`WeaponDefinition.hitscan`: her assault rifle).
   */
  hitscans: HitscanTunings;
  /**
   * What each launcher's rockets do, by its weapon's id: only the weapons that are launchers
   * (`WeaponDefinition.launcher`) have settings here. The body each rocket is in the world (its
   * weight, drag and gravity) and when its motor lights are its file's alone.
   */
  launchers: LauncherSettingTunings;
  /**
   * How many rounds each weapon with a magazine fires before it reloads, and how long that takes,
   * by its id: only the weapons with one (`WeaponDefinition.magazine`), in her hands only. Its
   * spare rounds (`reserve`) are its file's alone.
   */
  magazines: MagazineSettingTunings;
  /**
   * How long each weapon with a heat keeps its beam on from cold, and how long it takes to cool,
   * by its id: only the weapons with one (`WeaponDefinition.heat`: her laser).
   */
  heats: HeatTunings;
  /**
   * How each weapon with a recoil kicks as she fires it, by its id: only the weapons with one
   * (`WeaponDefinition.recoil`). Drawn only.
   */
  recoils: RecoilTunings;
  /**
   * How each weapon with a handling handles as she fires it, by its id: its recoil and spread, in
   * the rules (`WeaponDefinition.handling`: her assault rifle).
   */
  handlings: HandlingTunings;
  /**
   * How fast the mouse aims with each weapon with an aim in her hand, by its id: a share of the
   * camera's mouse speed (`WeaponDefinition.aim`: her weapons).
   */
  aims: AimTunings;
  /**
   * How fast she switches to and from each weapon with a switch, by its id: how many times a second
   * it could come up, and go away (`WeaponDefinition.switch`: her weapons).
   */
  switches: SwitchTunings;
  /**
   * What each grenade launcher's grenades do, of what the editor changes (`GrenadeSettings`), by
   * its weapon's id: only the weapons that fire grenades (`WeaponDefinition.grenade`).
   */
  grenades: GrenadeSettingTunings;
  /**
   * The shape of each blast whose file gives it one, by its weapon's id: how far out it is at its
   * full, and the curve it falls by (`blastShapeOf`: her fragmentation grenade). The curve is a
   * word, so it is picked in the editor and has no row in `TUNING_FIELDS`.
   */
  blasts: BlastShapeTunings;
  /**
   * What each burst throws out besides its blast, by its weapon's id: only the weapons with some
   * (`WeaponDefinition.shrapnel`: her fragmentation grenade).
   */
  shrapnels: ShrapnelTunings;
  /**
   * The salvo each grenade launcher charges, by its weapon's id: only the weapons with one
   * (`WeaponDefinition.salvo`).
   */
  salvos: SalvoTunings;
  /**
   * How far over the crosshair she throws each weapon she throws by hand, by its id: only the
   * weapons with a `WeaponDefinition.throw`. Whether it cooks is its file's alone.
   */
  throws: ThrowSettingTunings;
  /**
   * How far she plants each weapon she plants, how long it takes to place and to arm, and what its
   * blast does, by its id: only the weapons with a `WeaponDefinition.plant` (her C4). When one
   * expires is its file's alone.
   */
  plants: PlantSettingTunings;
  /**
   * How long each weapon that fires on a charge of its own takes to fill it, by its weapon's id:
   * only the weapons with one (`WeaponDefinition.charge`: her PTR41). Its laser is its file's alone.
   */
  charges: ChargeSettingTunings;
  /**
   * What each weapon she looks through shows, and how quickly it comes up to her eye, by its
   * weapon's id: only the weapons with one (`WeaponDefinition.scope`: her PTR41 and her assault
   * rifle). Seen only.
   */
  scopes: ScopeTunings;
  /**
   * What each type of enemy sounds like (`lib/enemySounds.ts`): picked in the editor, not
   * sliders, so it has no rows in `TUNING_FIELDS`.
   */
  enemySounds: EnemySounds;
}

/** The groups of sliders, each with its rows in `TUNING_FIELDS`. */
export type TuningGroup =
  | 'characters'
  | 'drones'
  | 'squad'
  | 'enemies'
  | 'weapons'
  | 'fires'
  | 'hitscans'
  | 'launchers'
  | 'magazines'
  | 'heats'
  | 'recoils'
  | 'handlings'
  | 'aims'
  | 'switches'
  | 'grenades'
  | 'blasts'
  | 'shrapnels'
  | 'salvos'
  | 'throws'
  | 'plants'
  | 'charges'
  | 'scopes';

/** The groups that hold a weapon's settings, by its id: the Weapons section's parts. */
export const WEAPON_GROUPS = [
  'weapons',
  'fires',
  'hitscans',
  'magazines',
  'heats',
  'recoils',
  'handlings',
  'aims',
  'switches',
  'launchers',
  'grenades',
  'blasts',
  'shrapnels',
  'salvos',
  'throws',
  'plants',
  'charges',
  'scopes',
] as const;

export type WeaponGroup = (typeof WEAPON_GROUPS)[number];

/**
 * What a setting is counted in: `s` for seconds, `×` for a multiple, `N` for a force, `N·s` for an impulse… Empty
 * for a plain count.
 */
export type Unit = '' | 'm' | 'm/s' | 'N' | 'N·s' | 's' | '°' | '°/s' | '×' | '/min' | '/s';

/**
 * One setting, as the editor shows it. Its label and hint are keys of the studio's text
 * (`src/modules/studio/locales/`, in an admin's page only), which `SettingSlider` shows in the
 * player's language: a test holds every table's keys to every language.
 */
export interface TuningField<K extends string = string> {
  key: K;
  label: string;
  /** What changing it does, in a few words (a key, as `label` is). */
  hint: string;
  min: number;
  max: number;
  step: number;
  /** Shown after the value, in the player's language (`SettingSlider`). */
  unit: Unit;
}

/** A row for every number of `T`, each keyed by its name: a group's table. */
export type Fields<T> = { [K in keyof T & string]: TuningField<K> }[keyof T & string][];

/** The settings of one type of enemy: every type has the same, each with its own values. */
const ENEMY_FIELDS: Fields<EnemyTuning> = [
  {
    key: 'share',
    label: 'tuning.enemies.share.label',
    hint: 'tuning.enemies.share.hint',
    min: 0,
    max: 10,
    step: 1,
    unit: '',
  },
  {
    key: 'health',
    label: 'tuning.enemies.health.label',
    hint: 'tuning.enemies.health.hint',
    min: 5,
    max: 250,
    step: 5,
    unit: '',
  },
  {
    key: 'respawnDelay',
    label: 'tuning.enemies.respawnDelay.label',
    hint: 'tuning.enemies.respawnDelay.hint',
    min: 1,
    max: 30,
    step: 0.5,
    unit: 's',
  },
  {
    key: 'patrolSpeed',
    label: 'tuning.enemies.patrolSpeed.label',
    hint: 'tuning.enemies.patrolSpeed.hint',
    min: 0.5,
    max: 6,
    step: 0.1,
    unit: 'm/s',
  },
  {
    key: 'chaseSpeed',
    label: 'tuning.enemies.chaseSpeed.label',
    hint: 'tuning.enemies.chaseSpeed.hint',
    min: 0.5,
    max: 8,
    step: 0.1,
    unit: 'm/s',
  },
  {
    key: 'strafeSpeed',
    label: 'tuning.enemies.strafeSpeed.label',
    hint: 'tuning.enemies.strafeSpeed.hint',
    min: 0,
    max: 6,
    step: 0.1,
    unit: 'm/s',
  },
  {
    key: 'sightRange',
    label: 'tuning.enemies.sightRange.label',
    hint: 'tuning.enemies.sightRange.hint',
    min: 4,
    max: 40,
    step: 1,
    unit: 'm',
  },
  {
    key: 'fireInterval',
    label: 'tuning.enemies.fireInterval.label',
    hint: 'tuning.enemies.fireInterval.hint',
    min: 0.3,
    max: 6,
    step: 0.1,
    unit: 's',
  },
  {
    key: 'windup',
    label: 'tuning.enemies.windup.label',
    hint: 'tuning.enemies.windup.hint',
    min: 0.1,
    max: 2,
    step: 0.05,
    unit: 's',
  },
  {
    key: 'volleyGap',
    label: 'tuning.enemies.volleyGap.label',
    hint: 'tuning.enemies.volleyGap.hint',
    min: 0,
    max: 3,
    step: 0.05,
    unit: 's',
  },
  {
    key: 'aimLead',
    label: 'tuning.enemies.aimLead.label',
    hint: 'tuning.enemies.aimLead.hint',
    min: 0,
    max: 1,
    step: 0.05,
    unit: '×',
  },
  {
    key: 'burst',
    label: 'tuning.enemies.burst.label',
    hint: 'tuning.enemies.burst.hint',
    min: 1,
    max: 30,
    step: 1,
    unit: '',
  },
  {
    key: 'spread',
    label: 'tuning.enemies.spread.label',
    hint: 'tuning.enemies.spread.hint',
    min: 0,
    max: 10,
    step: 0.25,
    unit: '°',
  },
  {
    key: 'damageShare',
    label: 'tuning.enemies.damageShare.label',
    hint: 'tuning.enemies.damageShare.hint',
    min: 0,
    max: 1,
    step: 0.01,
    unit: '×',
  },
  {
    key: 'height',
    label: 'tuning.enemies.height.label',
    hint: 'tuning.enemies.height.hint',
    min: 1.2,
    max: 2.6,
    step: 0.05,
    unit: 'm',
  },
  {
    key: 'runFrom',
    label: 'tuning.enemies.runFrom.label',
    hint: 'tuning.enemies.runFrom.hint',
    min: 1,
    max: 8,
    step: 0.1,
    unit: 'm/s',
  },
  {
    key: 'stride',
    label: 'tuning.enemies.stride.label',
    hint: 'tuning.enemies.stride.hint',
    min: 0.5,
    max: 6,
    step: 0.1,
    unit: 'm',
  },
  {
    key: 'runStride',
    label: 'tuning.enemies.runStride.label',
    hint: 'tuning.enemies.runStride.hint',
    min: 0.5,
    max: 6,
    step: 0.1,
    unit: 'm',
  },
  {
    key: 'turn',
    label: 'tuning.enemies.turn.label',
    hint: 'tuning.enemies.turn.hint',
    min: 0,
    max: 270,
    step: 90,
    unit: '°',
  },
];

/**
 * The settings of one weapon's shots: every weapon has the same. The speed reaches the player's
 * flying tracers (60), which the enemies' bolts (the old "Bolt speed", 5 to 60) stay well under; a
 * hitscan weapon's shots do not fly, and the editor shows it no speed.
 */
const WEAPON_TUNING_FIELDS: Fields<WeaponTuning> = [
  {
    key: 'speed',
    label: 'tuning.weapons.speed.label',
    hint: 'tuning.weapons.speed.hint',
    min: 5,
    max: 80,
    step: 1,
    unit: 'm/s',
  },
  {
    key: 'damage',
    label: 'tuning.weapons.damage.label',
    hint: 'tuning.weapons.damage.hint',
    min: 0,
    max: 100,
    step: 5,
    unit: '',
  },
];

/**
 * How fast one weapon fires, in shots a minute: every weapon has it, and higher is faster. From a
 * launcher's slowest (one every 10 s) to the quickest automatic (a twentieth of a second apart).
 */
const FIRE_FIELDS: Fields<FireSettings> = [
  {
    key: 'rate',
    label: 'tuning.fires.rate.label',
    hint: 'tuning.fires.rate.hint',
    min: 6,
    max: 1200,
    step: 1,
    unit: '/min',
  },
];

/**
 * The settings of one launcher's rockets: every launcher has the same. A rocket leaves the tube at
 * its weapon's speed, and its weapon's damage is what a square hit adds to the blast.
 */
const LAUNCHER_FIELDS: Fields<LauncherSettings> = [
  {
    key: 'range',
    label: 'tuning.launchers.range.label',
    hint: 'tuning.launchers.range.hint',
    min: 5,
    max: 100,
    step: 1,
    unit: 'm',
  },
  {
    key: 'armDistance',
    label: 'tuning.launchers.armDistance.label',
    hint: 'tuning.launchers.armDistance.hint',
    min: 0,
    max: 30,
    step: 0.5,
    unit: 'm',
  },
  {
    key: 'backblastLength',
    label: 'tuning.launchers.backblastLength.label',
    hint: 'tuning.launchers.backblastLength.hint',
    min: 0,
    max: 10,
    step: 0.5,
    unit: 'm',
  },
  {
    key: 'backblastDamage',
    label: 'tuning.launchers.backblastDamage.label',
    hint: 'tuning.launchers.backblastDamage.hint',
    min: 0,
    max: 100,
    step: 5,
    unit: '',
  },
  {
    key: 'blastRadius',
    label: 'tuning.launchers.blastRadius.label',
    hint: 'tuning.launchers.blastRadius.hint',
    min: 0.5,
    max: 10,
    step: 0.25,
    unit: 'm',
  },
  {
    key: 'blastDamage',
    label: 'tuning.launchers.blastDamage.label',
    hint: 'tuning.launchers.blastDamage.hint',
    min: 0,
    max: 100,
    step: 5,
    unit: '',
  },
  {
    key: 'edgeDamage',
    label: 'tuning.launchers.edgeDamage.label',
    hint: 'tuning.launchers.edgeDamage.hint',
    min: 0,
    max: 1,
    step: 0.05,
    unit: '×',
  },
  {
    key: 'blastPush',
    label: 'tuning.launchers.blastPush.label',
    hint: 'tuning.launchers.blastPush.hint',
    min: 0,
    max: 1000,
    step: 10,
    unit: 'N·s',
  },
  {
    key: 'knockback',
    label: 'tuning.launchers.knockback.label',
    hint: 'tuning.launchers.knockback.hint',
    min: 0,
    max: 20,
    step: 0.5,
    unit: 'm/s',
  },
  {
    key: 'thrust',
    label: 'tuning.launchers.thrust.label',
    hint: 'tuning.launchers.thrust.hint',
    min: 0,
    max: 1000,
    step: 10,
    unit: 'N',
  },
  {
    key: 'motorBurn',
    label: 'tuning.launchers.motorBurn.label',
    hint: 'tuning.launchers.motorBurn.hint',
    min: 0,
    max: 3,
    step: 0.05,
    unit: 's',
  },
];

/** A weapon's magazine: how many rounds, and how long it takes to fill again. */
const MAGAZINE_FIELDS: Fields<MagazineSettings> = [
  {
    key: 'rounds',
    label: 'tuning.magazines.rounds.label',
    hint: 'tuning.magazines.rounds.hint',
    min: 1,
    max: 100,
    step: 1,
    unit: '',
  },
  {
    key: 'reload',
    label: 'tuning.magazines.reload.label',
    hint: 'tuning.magazines.reload.hint',
    min: 0.2,
    max: 8,
    step: 0.1,
    unit: 's',
  },
];

/**
 * How far a hitscan weapon's shot reaches: from the length of a fight at close quarters to past
 * where the crosshair finds anything (`SHOOTING.maxRange`, 120 m).
 */
const HITSCAN_FIELDS: Fields<HitscanTuning> = [
  {
    key: 'range',
    label: 'tuning.hitscans.range.label',
    hint: 'tuning.hitscans.range.hint',
    min: 10,
    max: 120,
    step: 1,
    unit: 'm',
  },
];

/** A beam's heat: how long it stays on from cold, and how long it takes to cool right down. */
const HEAT_FIELDS: Fields<HeatTuning> = [
  {
    key: 'beam',
    label: 'tuning.heats.beam.label',
    hint: 'tuning.heats.beam.hint',
    min: 0.5,
    max: 20,
    step: 0.5,
    unit: 's',
  },
  {
    key: 'cool',
    label: 'tuning.heats.cool.label',
    hint: 'tuning.heats.cool.hint',
    min: 0.5,
    max: 10,
    step: 0.5,
    unit: 's',
  },
];

/** How a weapon kicks as she fires it: drawn only, never her aim. */
const RECOIL_FIELDS: Fields<RecoilTuning> = [
  {
    key: 'kick',
    label: 'tuning.recoils.kick.label',
    hint: 'tuning.recoils.kick.hint',
    min: 0,
    max: 0.3,
    step: 0.01,
    unit: 'm',
  },
  {
    key: 'climb',
    label: 'tuning.recoils.climb.label',
    hint: 'tuning.recoils.climb.hint',
    min: 0,
    max: 30,
    step: 1,
    unit: '°',
  },
  {
    key: 'view',
    label: 'tuning.recoils.view.label',
    hint: 'tuning.recoils.view.hint',
    min: 0,
    max: 5,
    step: 0.1,
    unit: '°',
  },
  {
    key: 'settle',
    label: 'tuning.recoils.settle.label',
    hint: 'tuning.recoils.settle.hint',
    min: 0.05,
    max: 1,
    step: 0.05,
    unit: 's',
  },
];

/**
 * How a weapon handles as she fires it, in the rules (`lib/handling.ts`): each row turned up does
 * more of what it says (a wider spread, a stronger kick, a quicker recovery). Its spread at rest
 * is a fraction of a degree; its spread from firing, moving and jumping a few degrees; its kick a
 * fraction of a degree a shot.
 */
const HANDLING_FIELDS: Fields<HandlingTuning> = [
  {
    key: 'spread',
    label: 'tuning.handlings.spread.label',
    hint: 'tuning.handlings.spread.hint',
    min: 0,
    max: 5,
    step: 0.05,
    unit: '°',
  },
  {
    key: 'bloom',
    label: 'tuning.handlings.bloom.label',
    hint: 'tuning.handlings.bloom.hint',
    min: 0,
    max: 1,
    step: 0.01,
    unit: '°',
  },
  {
    key: 'maxBloom',
    label: 'tuning.handlings.maxBloom.label',
    hint: 'tuning.handlings.maxBloom.hint',
    min: 0,
    max: 10,
    step: 0.1,
    unit: '°',
  },
  {
    key: 'moving',
    label: 'tuning.handlings.moving.label',
    hint: 'tuning.handlings.moving.hint',
    min: 0,
    max: 5,
    step: 0.1,
    unit: '°',
  },
  {
    key: 'jumping',
    label: 'tuning.handlings.jumping.label',
    hint: 'tuning.handlings.jumping.hint',
    min: 0,
    max: 10,
    step: 0.1,
    unit: '°',
  },
  {
    key: 'vertical',
    label: 'tuning.handlings.vertical.label',
    hint: 'tuning.handlings.vertical.hint',
    min: 0,
    max: 2,
    step: 0.01,
    unit: '°',
  },
  {
    key: 'horizontal',
    label: 'tuning.handlings.horizontal.label',
    hint: 'tuning.handlings.horizontal.hint',
    min: 0,
    max: 2,
    step: 0.01,
    unit: '°',
  },
  {
    key: 'recovery',
    label: 'tuning.handlings.recovery.label',
    hint: 'tuning.handlings.recovery.hint',
    min: 1,
    max: 40,
    step: 0.5,
    unit: '°/s',
  },
];

/**
 * How fast she switches to a weapon and from it, in times a second (turned up, faster): from a
 * second to a twentieth of one, each way.
 */
const SWITCH_FIELDS: Fields<SwitchTuning> = [
  {
    key: 'equip',
    label: 'tuning.switches.equip.label',
    hint: 'tuning.switches.equip.hint',
    min: 1,
    max: 20,
    step: 0.5,
    unit: '/s',
  },
  {
    key: 'unequip',
    label: 'tuning.switches.unequip.label',
    hint: 'tuning.switches.unequip.hint',
    min: 1,
    max: 20,
    step: 0.5,
    unit: '/s',
  },
];

/** How fast the mouse aims with a weapon in her hand: from a quarter of the camera's to twice it. */
const AIM_FIELDS: Fields<AimTuning> = [
  {
    key: 'speed',
    label: 'tuning.aims.speed.label',
    hint: 'tuning.aims.speed.hint',
    min: 0.25,
    max: 2,
    step: 0.05,
    unit: '×',
  },
];

/** The launchers' row for `key`: a grenade's blast is a rocket's, held to the same ranges. */
function blastRow<
  K extends 'blastRadius' | 'blastDamage' | 'edgeDamage' | 'blastPush' | 'knockback',
>(key: K): TuningField<K> {
  return LAUNCHER_FIELDS.find((field) => field.key === key) as TuningField<K>;
}

/**
 * What the editor changes of a grenade launcher's grenades: the fuse, the bounce, and its blast,
 * whose rows are the launchers' (the same blast, the same text).
 */
const GRENADE_FIELDS: Fields<GrenadeSettings> = [
  {
    key: 'fuse',
    label: 'tuning.grenades.fuse.label',
    hint: 'tuning.grenades.fuse.hint',
    min: 0.1,
    max: 10,
    step: 0.1,
    unit: 's',
  },
  {
    key: 'restitution',
    label: 'tuning.grenades.restitution.label',
    hint: 'tuning.grenades.restitution.hint',
    min: 0,
    max: 1,
    step: 0.05,
    unit: '',
  },
  blastRow('blastRadius'),
  blastRow('blastDamage'),
  blastRow('edgeDamage'),
  blastRow('blastPush'),
  blastRow('knockback'),
];

/**
 * How far out a blast is at its full, for a weapon whose file shapes its blast; its curve, a word,
 * is picked (`Tuning.blasts`).
 */
const BLAST_SHAPE_FIELDS: Fields<Pick<BlastShape, 'innerRadius'>> = [
  {
    key: 'innerRadius',
    label: 'tuning.blasts.innerRadius.label',
    hint: 'tuning.blasts.innerRadius.hint',
    min: 0,
    max: 10,
    step: 0.25,
    unit: 'm',
  },
];

/** A burst's shrapnel: how many pieces go out, what one takes, and how far it goes. */
const SHRAPNEL_FIELDS: Fields<ShrapnelTuning> = [
  {
    key: 'count',
    label: 'tuning.shrapnels.count.label',
    hint: 'tuning.shrapnels.count.hint',
    min: 1,
    max: 96,
    step: 1,
    unit: '',
  },
  {
    key: 'damage',
    label: 'tuning.shrapnels.damage.label',
    hint: 'tuning.shrapnels.damage.hint',
    min: 1,
    max: 100,
    step: 1,
    unit: '',
  },
  {
    key: 'range',
    label: 'tuning.shrapnels.range.label',
    hint: 'tuning.shrapnels.range.hint',
    min: 1,
    max: 30,
    step: 0.5,
    unit: 'm',
  },
];

/** A throw by hand: how far over the crosshair it leaves. How fast is its weapon's speed. */
const THROW_FIELDS: Fields<ThrowSettings> = [
  {
    key: 'loft',
    label: 'tuning.throws.loft.label',
    hint: 'tuning.throws.loft.hint',
    min: 0,
    max: 60,
    step: 1,
    unit: '°',
  },
];

/**
 * A charge she plants: how far from her, how long it takes to place and to arm, and its blast,
 * whose rows are the launchers' (the same blast, the same text).
 */
const PLANT_FIELDS: Fields<PlantSettings> = [
  {
    key: 'reach',
    label: 'tuning.plants.reach.label',
    hint: 'tuning.plants.reach.hint',
    min: 2,
    max: 10,
    step: 0.25,
    unit: 'm',
  },
  {
    key: 'place',
    label: 'tuning.plants.place.label',
    hint: 'tuning.plants.place.hint',
    min: 0,
    max: 5,
    step: 0.1,
    unit: 's',
  },
  {
    key: 'arm',
    label: 'tuning.plants.arm.label',
    hint: 'tuning.plants.arm.hint',
    min: 0,
    max: 10,
    step: 0.1,
    unit: 's',
  },
  blastRow('blastRadius'),
  // Further than a rocket's: as much as anyone's health goes to.
  { ...blastRow('blastDamage'), max: 250 },
  blastRow('edgeDamage'),
  blastRow('blastPush'),
  blastRow('knockback'),
];

/**
 * The salvo a grenade launcher charges: how far, how quickly, over how wide a circle, and how many
 * grenades how far apart. How fast they fly, their blast and the wait after them are the weapon's
 * other groups' (`weapons`, `grenades`, `fires`).
 */
const SALVO_FIELDS: Fields<SalvoTuning> = [
  {
    key: 'minRange',
    label: 'tuning.salvos.minRange.label',
    hint: 'tuning.salvos.minRange.hint',
    min: 2,
    max: 30,
    step: 0.5,
    unit: 'm',
  },
  {
    key: 'maxRange',
    label: 'tuning.salvos.maxRange.label',
    hint: 'tuning.salvos.maxRange.hint',
    min: 2,
    max: 40,
    step: 0.5,
    unit: 'm',
  },
  {
    key: 'chargeDuration',
    label: 'tuning.salvos.chargeDuration.label',
    hint: 'tuning.salvos.chargeDuration.hint',
    min: 0.1,
    max: 5,
    step: 0.1,
    unit: 's',
  },
  {
    key: 'radius',
    label: 'tuning.salvos.radius.label',
    hint: 'tuning.salvos.radius.hint',
    min: 0.5,
    max: 10,
    step: 0.5,
    unit: 'm',
  },
  {
    key: 'count',
    label: 'tuning.salvos.count.label',
    hint: 'tuning.salvos.count.hint',
    min: 1,
    max: 30,
    step: 1,
    unit: '',
  },
  {
    key: 'interval',
    label: 'tuning.salvos.interval.label',
    hint: 'tuning.salvos.interval.hint',
    min: 0.05,
    max: 1,
    step: 0.05,
    unit: 's',
  },
];

/**
 * A charge of a weapon's own: how long its trigger is held, from empty, before it fires by itself,
 * and how far round the crosshair it locks onto an enemy (`lockOn`). Its laser's look is its
 * file's alone; its shot's damage, reach and reload are the weapon's other
 * groups' (`weapons`, `hitscans`, `magazines`).
 */
const CHARGE_FIELDS: Fields<ChargeSettings> = [
  {
    key: 'duration',
    label: 'tuning.charges.duration.label',
    hint: 'tuning.charges.duration.hint',
    min: 0.2,
    max: 5,
    step: 0.05,
    unit: 's',
  },
  {
    key: 'aimArea',
    label: 'tuning.charges.aimArea.label',
    hint: 'tuning.charges.aimArea.hint',
    min: 0,
    max: 15,
    step: 0.5,
    unit: '°',
  },
];

/**
 * A scope: how many times nearer its lens shows what she aims at, and how long it takes to come up
 * to her eye (and to go back down). Seen only: nothing of it changes where her shots go.
 */
const SCOPE_FIELDS: Fields<ScopeTuning> = [
  {
    key: 'zoom',
    label: 'tuning.scopes.zoom.label',
    hint: 'tuning.scopes.zoom.hint',
    min: 1.5,
    max: 8,
    step: 0.25,
    unit: '×',
  },
  {
    key: 'time',
    label: 'tuning.scopes.time.label',
    hint: 'tuning.scopes.time.hint',
    min: 0.05,
    max: 0.6,
    step: 0.01,
    unit: 's',
  },
];

/** The rows of every group. */
export interface TuningFields {
  characters: Fields<CharacterTuning>;
  drones: Fields<DroneTuning>;
  squad: Fields<SquadTuning>;
  enemies: Fields<EnemyTuning>;
  weapons: Fields<WeaponTuning>;
  fires: Fields<FireSettings>;
  hitscans: Fields<HitscanTuning>;
  launchers: Fields<LauncherSettings>;
  magazines: Fields<MagazineSettings>;
  heats: Fields<HeatTuning>;
  recoils: Fields<RecoilTuning>;
  handlings: Fields<HandlingTuning>;
  aims: Fields<AimTuning>;
  switches: Fields<SwitchTuning>;
  grenades: Fields<GrenadeSettings>;
  blasts: Fields<Pick<BlastShape, 'innerRadius'>>;
  shrapnels: Fields<ShrapnelTuning>;
  salvos: Fields<SalvoTuning>;
  throws: Fields<ThrowSettings>;
  plants: Fields<PlantSettings>;
  charges: Fields<ChargeSettings>;
  scopes: Fields<ScopeTuning>;
}

/**
 * The rows of each group. The enemies' are those of one type: each type has them all, so their
 * values are at `enemies.<type>.<key>`; the characters' likewise, at
 * `characters.<character>.<key>`; the drones' at `drones.<type of drone>.<key>`; the weapons' at
 * `weapons.<weapon>.<key>`, and
 * the other weapons' groups (`WEAPON_GROUPS`: fires, hitscans, launchers, magazines, heats,
 * recoils, handlings, aims, switches, grenades, blasts, shrapnels, salvos, throws, plants, charges,
 * scopes) at `<group>.<weapon>.<key>`, for the weapons that have one.
 */
export const TUNING_FIELDS: TuningFields = {
  characters: [
    {
      key: 'health',
      label: 'tuning.character.health.label',
      hint: 'tuning.character.health.hint',
      min: 5,
      max: 250,
      step: 5,
      unit: '',
    },
    {
      key: 'speed',
      label: 'tuning.character.speed.label',
      hint: 'tuning.character.speed.hint',
      min: 2,
      max: 12,
      step: 0.1,
      unit: 'm/s',
    },
    {
      key: 'walkSpeed',
      label: 'tuning.character.walkSpeed.label',
      hint: 'tuning.character.walkSpeed.hint',
      min: 1,
      max: 8,
      step: 0.1,
      unit: 'm/s',
    },
    {
      key: 'runFrom',
      label: 'tuning.character.runFrom.label',
      hint: 'tuning.character.runFrom.hint',
      min: 1,
      max: 12,
      step: 0.5,
      unit: 'm/s',
    },
    {
      key: 'height',
      label: 'tuning.character.height.label',
      hint: 'tuning.character.height.hint',
      min: 1.2,
      max: 2.6,
      step: 0.05,
      unit: 'm',
    },
    {
      key: 'stride',
      label: 'tuning.character.stride.label',
      hint: 'tuning.character.stride.hint',
      min: 0.5,
      max: 6,
      step: 0.1,
      unit: 'm',
    },
    {
      key: 'runStride',
      label: 'tuning.character.runStride.label',
      hint: 'tuning.character.runStride.hint',
      min: 0.5,
      max: 6,
      step: 0.1,
      unit: 'm',
    },
    {
      key: 'backStride',
      label: 'tuning.character.backStride.label',
      hint: 'tuning.character.backStride.hint',
      min: 0.5,
      max: 6,
      step: 0.1,
      unit: 'm',
    },
    {
      key: 'turn',
      label: 'tuning.character.turn.label',
      hint: 'tuning.character.turn.hint',
      min: 0,
      max: 270,
      step: 90,
      unit: '°',
    },
    {
      key: 'beatSpeed',
      label: 'tuning.character.beatSpeed.label',
      hint: 'tuning.character.beatSpeed.hint',
      min: 0.1,
      max: 1,
      step: 0.05,
      unit: '×',
    },
    {
      key: 'beatLength',
      label: 'tuning.character.beatLength.label',
      hint: 'tuning.character.beatLength.hint',
      min: 0,
      max: 1.5,
      step: 0.05,
      unit: 's',
    },
  ],
  drones: [
    {
      key: 'orbitSpeed',
      label: 'tuning.drones.orbitSpeed.label',
      hint: 'tuning.drones.orbitSpeed.hint',
      min: 0,
      max: 4,
      step: 0.1,
      unit: '×',
    },
    {
      key: 'orbitSize',
      label: 'tuning.drones.orbitSize.label',
      hint: 'tuning.drones.orbitSize.hint',
      min: 1,
      max: 2,
      step: 0.1,
      unit: '×',
    },
    {
      key: 'range',
      label: 'tuning.drones.range.label',
      hint: 'tuning.drones.range.hint',
      min: 4,
      max: 25,
      step: 1,
      unit: 'm',
    },
    {
      key: 'repairRate',
      label: 'tuning.drones.repairRate.label',
      hint: 'tuning.drones.repairRate.hint',
      min: 0,
      max: 20,
      step: 0.5,
      unit: '/s',
    },
    {
      key: 'repairRange',
      label: 'tuning.drones.repairRange.label',
      hint: 'tuning.drones.repairRange.hint',
      min: 1,
      max: 15,
      step: 0.5,
      unit: 'm',
    },
    {
      key: 'interceptRange',
      label: 'tuning.drones.interceptRange.label',
      hint: 'tuning.drones.interceptRange.hint',
      min: 1,
      max: 15,
      step: 0.5,
      unit: 'm',
    },
    {
      key: 'bulletAmmo',
      label: 'tuning.drones.bulletAmmo.label',
      hint: 'tuning.drones.bulletAmmo.hint',
      min: 0,
      max: 60,
      step: 1,
      unit: '',
    },
    {
      key: 'bulletRecharge',
      label: 'tuning.drones.bulletRecharge.label',
      hint: 'tuning.drones.bulletRecharge.hint',
      min: 0,
      max: 30,
      step: 0.5,
      unit: 's',
    },
    {
      key: 'projectileAmmo',
      label: 'tuning.drones.projectileAmmo.label',
      hint: 'tuning.drones.projectileAmmo.hint',
      min: 0,
      max: 10,
      step: 1,
      unit: '',
    },
    {
      key: 'projectileRecharge',
      label: 'tuning.drones.projectileRecharge.label',
      hint: 'tuning.drones.projectileRecharge.hint',
      min: 0,
      max: 60,
      step: 0.5,
      unit: 's',
    },
  ],
  // The squad's rows keep the text they had while they were the drones' (`tuning.drones.…`).
  squad: [
    {
      key: 'volleyGap',
      label: 'tuning.drones.volleyGap.label',
      hint: 'tuning.drones.volleyGap.hint',
      min: 0,
      max: 2,
      step: 0.05,
      unit: 's',
    },
  ],
  enemies: ENEMY_FIELDS,
  weapons: WEAPON_TUNING_FIELDS,
  fires: FIRE_FIELDS,
  hitscans: HITSCAN_FIELDS,
  launchers: LAUNCHER_FIELDS,
  magazines: MAGAZINE_FIELDS,
  heats: HEAT_FIELDS,
  recoils: RECOIL_FIELDS,
  handlings: HANDLING_FIELDS,
  aims: AIM_FIELDS,
  switches: SWITCH_FIELDS,
  grenades: GRENADE_FIELDS,
  blasts: BLAST_SHAPE_FIELDS,
  shrapnels: SHRAPNEL_FIELDS,
  salvos: SALVO_FIELDS,
  throws: THROW_FIELDS,
  plants: PLANT_FIELDS,
  charges: CHARGE_FIELDS,
  scopes: SCOPE_FIELDS,
};

/**
 * A value as the editor shows it: no more decimals than its step has, then the unit, as given
 * (the row's symbol, or the player's language's).
 */
export function formatSetting(
  field: TuningField,
  value: number,
  unit: string = field.unit,
): string {
  const decimals = (String(field.step).split('.')[1] ?? '').length;
  const text = value.toFixed(decimals);

  return unit === '' ? text : `${text} ${unit}`;
}
