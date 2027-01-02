import type { CameraSettings } from '@/modules/game/lib/camera';
import type { ChargeTuning } from '@/modules/game/lib/charge';
import {
  type CharacterDefinition,
  type Content,
  type DroneDefinition,
  type EnemyDefinition,
  type LevelDefinition,
  type Loadout,
  type PropDefinition,
  type WeaponDefinition,
} from '@/modules/game/lib/content';
import type { DroneTuning, SquadPlan, SquadTuning } from '@/modules/game/lib/drones';
import type { EnemyKind, EnemyTuning, Roster } from '@/modules/game/lib/enemies';
import type { AnimationSound, EnemyTypeSounds } from '@/modules/game/lib/enemySounds';
import { type FireTuning, fireSettingsOf } from '@/modules/game/lib/fire';
import { type GrenadeTuning, grenadeSettingsOf } from '@/modules/game/lib/grenades';
import type { HandlingTuning } from '@/modules/game/lib/handling';
import type { HeatTuning } from '@/modules/game/lib/heat';
import type { HitscanTuning } from '@/modules/game/lib/hitscan';
import type { SwitchTuning } from '@/modules/game/lib/inventory';
import { at, block, cover, type Level, pillar } from '@/modules/game/lib/level';
import type { MagazineTuning } from '@/modules/game/lib/magazine';
import type { PlayerInput } from '@/modules/game/lib/online/protocol';
import type { PlantTuning } from '@/modules/game/lib/planted';
import type { RecoilTuning } from '@/modules/game/lib/recoil';
import { type LauncherTuning, launcherSettingsOf } from '@/modules/game/lib/rockets';
import type { SalvoTuning } from '@/modules/game/lib/salvo';
import type { ScopeTuning } from '@/modules/game/lib/scope';
import type { ShrapnelTuning } from '@/modules/game/lib/shrapnel';
import type { NamedSounds } from '@/modules/game/lib/sound';
import type { ThrowTuning } from '@/modules/game/lib/throw';
import type { Tuning } from '@/modules/game/lib/tuning';
import type { Hold, HoldPlace, WeaponTuning } from '@/modules/game/lib/weapon';
import { type CarriedWeapon, carriedBy } from '@/modules/game/lib/weaponRegistry';

/**
 * The numbers rule tests play with: the game's tuning as it was when they were written, frozen.
 *
 * The shipped defaults (`DEFAULT_TUNING`, gathered from `content/`) are for playing, and the
 * editor exists to change them. A test about how enemies take cover that read them would fail
 * when the game is retuned, which says nothing true about the rule. So a rule test takes its
 * numbers from here, and only tests about the defaults themselves (the schema, saved settings,
 * the editor) read the shipped ones.
 *
 * Change a value here only to change what a test exercises, never to follow the game.
 */

/** The first type, the soldier. */
const SOLDIER: EnemyTuning = {
  share: 1,
  health: 75,
  respawnDelay: 5,
  patrolSpeed: 2.2,
  chaseSpeed: 3.6,
  strafeSpeed: 2.6,
  sightRange: 22,
  fireInterval: 1.8,
  windup: 0.5,
  volleyGap: 0.5,
  aimLead: 0.9,
  burst: 1,
  spread: 0,
  damageShare: 1,
  height: 1.6,
  runFrom: 3,
  stride: 1.4,
  runStride: 2.8,
  turn: 0,
};

/** The second type, the runner: quicker, frailer, hurting half as much. */
const RUNNER: EnemyTuning = {
  share: 1,
  health: 50,
  respawnDelay: 4,
  patrolSpeed: 2.6,
  chaseSpeed: 4.4,
  strafeSpeed: 3.4,
  sightRange: 24,
  fireInterval: 1.5,
  windup: 0.45,
  volleyGap: 0.4,
  aimLead: 0.9,
  burst: 1,
  spread: 0,
  damageShare: 1,
  height: 1.75,
  runFrom: 3.4,
  stride: 1.4,
  runStride: 2.8,
  turn: 0,
};

/** The soldier's rifle's bolts: slow enough to sidestep, a tenth of the player's health each. */
const RIFLE_SHOTS: WeaponTuning = { speed: 18, damage: 10 };

/** The runner's light rifle's: faster, hurting half as much. */
const LIGHT_RIFLE_SHOTS: WeaponTuning = { speed: 22, damage: 5 };

/** The player's compact gun's: her tracers, each taking 25 off the enemy it hits. */
const GUN_SHOTS: WeaponTuning = { speed: 60, damage: 25 };

/** Her gun fires as long as the trigger is held, 500 shots a minute (0.12 s apart). */
export const TEST_GUN_FIRE: FireTuning = Object.freeze({ mode: 'automatic', rate: 500 });

/** The drone gun's shots: as fast as her gun's, taking 25 off whom they hit. */
const DRONE_GUN_SHOTS: WeaponTuning = { speed: 60, damage: 25 };

/**
 * The drone gun fires 25 shots a minute: a shot every 2.4 s (`60 / 25` is the same number as 2.4),
 * the drone's own wait between shots before it carried a weapon. Its mode means nothing in a
 * drone's hands.
 */
export const TEST_DRONE_GUN_FIRE: FireTuning = Object.freeze({ mode: 'automatic', rate: 25 });

/** The enemies' rifles: automatic, 600 a minute at most (they fire far less often). */
const RIFLE_FIRE: FireTuning = Object.freeze({ mode: 'automatic', rate: 600 });

/** The rocket launcher's rockets in flight: slow enough to see coming, 10 more on a square hit. */
const ROCKET_SHOTS: WeaponTuning = { speed: 18, damage: 10 };

/** The rocket launcher: one rocket a press, 20 a minute at most (3 s apart). */
export const TEST_ROCKET_FIRE: FireTuning = Object.freeze({ mode: 'single', rate: 20 });

/**
 * What the rocket launcher's rockets do: bursting 60 m out at the latest,
 * a blast 3.5 m across its radius taking 40 at its centre and a quarter of that at its edge,
 * throwing her 9 m/s at its centre and pushing the pieces with 200 N·s. Each leaves the tube at
 * its weapon's 18 m/s and flies in the physics engine's world as a 2 kg rod, its motor lit 0.2 s
 * out and pushing 120 N for a second.
 */
export const TEST_ROCKETS: LauncherTuning = Object.freeze({
  range: 60,
  // Armed out of the tube, as before its fuze took a distance to arm: the tests of arming give it
  // `TEST_ARMED_ROCKETS`.
  armDistance: 0,
  blastRadius: 3.5,
  blastDamage: 40,
  edgeDamage: 0.25,
  blastPush: 200,
  knockback: 9,
  // Its motor: lit a fifth of a second out of the tube, pushing 120 N for a second.
  thrust: 120,
  motorBurn: 1,
  motorDelay: 0.2,
  // Its body: 2 kg, dragged as a rocket is, under the Earth's gravity (of the world's 25).
  mass: 2,
  dragCoefficient: 0.4,
  gravityScale: 0.4,
  // A backblast 4 m long and 60° across that hurts and throws no one, as before it had one: the
  // tests of it give it `TEST_BACKBLAST_ROCKETS`.
  backblastLength: 4,
  backblastAngle: 60,
  backblastDamage: 0,
  backblastThrow: 0,
});

/**
 * The rocket launcher's rockets with a fuze that arms 5 m out of the tube: nearer than that, what a
 * rocket touches it does not burst on (a dud). In no content until a test puts it in.
 */
export const TEST_ARMED_ROCKETS: LauncherTuning = Object.freeze({
  ...TEST_ROCKETS,
  armDistance: 5,
});

/**
 * The rocket launcher's rockets with a backblast that takes 30 off whoever is right behind the tube
 * and throws them back at 6 m/s, nothing 4 m back. In no content until a test puts it in.
 */
export const TEST_BACKBLAST_ROCKETS: LauncherTuning = Object.freeze({
  ...TEST_ROCKETS,
  backblastDamage: 30,
  backblastThrow: 6,
});

/** The grenade launcher's shells as they leave it: in a visible arc, 25 more on a square hit. */
const GRENADE_SHOTS: WeaponTuning = { speed: 25, damage: 25 };

/**
 * The grenade launcher without a salvo: 75 grenades a minute (0.8 s apart) while the trigger is
 * held. With one (`TEST_SALVO_LAUNCHER`), it is charged instead (`TEST_SALVO_FIRE`).
 */
export const TEST_GRENADE_FIRE: FireTuning = Object.freeze({ mode: 'automatic', rate: 75 });

/** The grenade launcher with a salvo: held, it charges; let go, the salvo leaves. */
export const TEST_SALVO_FIRE: FireTuning = Object.freeze({ mode: 'charge', rate: 75 });

/**
 * Her laser: its beam on while the trigger is held, and as many beams a minute as 1200 can come
 * on (0.05 s, 3 steps, from one coming on to the next).
 */
export const TEST_LASER_FIRE: FireTuning = Object.freeze({ mode: 'continuous', rate: 1200 });

/**
 * A burst: three shots a press, 600 a minute (0.1 s, 6 steps, apart). No shipped weapon fires so:
 * `TEST_BURST_RIFLE` does.
 */
export const TEST_BURST_FIRE: FireTuning = Object.freeze({ mode: 'burst', rate: 600, burst: 3 });

/**
 * A shot that hits at once, 30 m at most: what makes `TEST_HITSCAN_GUN` a hitscan gun. Shorter
 * than the shipped rifle's, so a test can put something past it.
 */
export const TEST_HITSCAN: HitscanTuning = Object.freeze({ range: 30 });

/**
 * A charge of half a second (30 steps) with a red warning laser: what makes `TEST_CHARGED_RIFLE`
 * fire on a charge.
 */
export const TEST_CHARGE: ChargeTuning = Object.freeze({
  duration: 0.5,
  aimArea: 0,
  laser: Object.freeze({ color: '#ff3030', width: 0.02 }),
});

/** Fired on a charge (`TEST_CHARGE`), at most once a second. */
export const TEST_CHARGE_FIRE: FireTuning = Object.freeze({ mode: 'charge', rate: 60 });

/** A magazine of one round, reloaded in a second (60 steps): a charged shot, then a reload. */
export const TEST_ONE_ROUND: MagazineTuning = Object.freeze({ rounds: 1, reload: 1 });

/**
 * A scope: what is in its lens 4 times as large, up to her eye in a fifth of a second. What makes
 * `TEST_SCOPED_GUN` a weapon she looks through.
 */
export const TEST_SCOPE: ScopeTuning = Object.freeze({ zoom: 4, time: 0.2 });

/**
 * What the grenade launcher's grenades do: bursting on the first thing they
 * touch or after 3 s, a blast 6 m across its radius taking 100 at its centre and nothing at its
 * edge, throwing her 12 m/s and pushing what moves freely with 400 N·s; a ball 12 cm across its
 * radius, of 230 g, that bounces a quarter back.
 */
export const TEST_GRENADES: GrenadeTuning = Object.freeze({
  fuse: 3,
  detonation: 'impact',
  radius: 0.12,
  mass: 0.23,
  restitution: 0.25,
  friction: 0.6,
  gravityScale: 1,
  spinDamping: 5,
  rollingDrag: 5,
  inherit: 0,
  blastRadius: 6,
  blastDamage: 100,
  edgeDamage: 0,
  blastPush: 400,
  knockback: 12,
});

/**
 * What a thrown grenade does: bursting two seconds after it leaves her hand, whatever it touches,
 * a blast 5 m across its radius, at its full 1 m out and falling slowly at first; a ball 8 cm
 * across its radius, that bounces three tenths back and carries off all of her going.
 */
export const TEST_FRAG: GrenadeTuning = Object.freeze({
  ...TEST_GRENADES,
  fuse: 2,
  detonation: 'timed',
  radius: 0.08,
  mass: 0.4,
  restitution: 0.3,
  inherit: 1,
  blastRadius: 5,
  innerRadius: 1,
  falloff: 'quadratic',
});

/** How she throws it: 20° over the crosshair, its fuse running from the throw. */
export const TEST_THROW: ThrowTuning = Object.freeze({ loft: 20, cook: false });

/** Its shrapnel: 40 pieces, 10 points each, out to 10 m. */
export const TEST_SHRAPNEL: ShrapnelTuning = Object.freeze({ count: 40, damage: 10, range: 10 });

/**
 * What a charge she plants does: within 3 m of her, placed in 0.2 s and armed 0.3 s later, never
 * expiring, all of its blast within 1 m of 4, then by the quadratic curve.
 */
export const TEST_PLANT: PlantTuning = Object.freeze({
  reach: 3,
  place: 0.2,
  arm: 0.3,
  expires: null,
  blastRadius: 4,
  innerRadius: 1,
  falloff: 'quadratic',
  blastDamage: 100,
  edgeDamage: 0,
  blastPush: 300,
  knockback: 8,
});

/** What she carries of the charges: one in her hand, and half a second's cooldown to have another. */
export const TEST_C4_ROUNDS: MagazineTuning = Object.freeze({ rounds: 1, reload: 0.5 });

/** What she carries of them: one in her hand, half a second to take another, three spare. */
export const TEST_FRAG_ROUNDS: MagazineTuning = Object.freeze({
  rounds: 1,
  reload: 0.5,
  reserve: 3,
});

/**
 * The grenade launcher's magazine: three grenades, so a test empties it in three lobs (1.6 s at
 * its fire rate), then a second and a half to fill it again.
 */
export const TEST_MAGAZINE: MagazineTuning = Object.freeze({ rounds: 3, reload: 1.5 });

/**
 * The grenade launcher's magazine with four spare rounds (`reserve`): the first reload fills it
 * from three of them, the next puts the last one in, and then it reloads no more. No shipped
 * weapon has a reserve: the tests of spare rounds give it one.
 */
export const TEST_RESERVE: MagazineTuning = Object.freeze({ ...TEST_MAGAZINE, reserve: 4 });

/**
 * A beam's heat: on for a second from cold (60 steps) it overheats, and it cools right down in
 * half a second (30). No fixture weapon has it but `TEST_HOT_LASER`.
 */
export const TEST_HEAT: HeatTuning = Object.freeze({ beam: 1, cool: 0.5 });

/**
 * A salvo, for a grenade launcher given one (`TEST_SALVO_LAUNCHER`): from 8 m to 18 m in a second,
 * three grenades (its magazine's) a fifth of a second apart over a circle 2 m in radius.
 */
export const TEST_SALVO: SalvoTuning = Object.freeze({
  minRange: 8,
  maxRange: 18,
  chargeDuration: 1,
  radius: 2,
  count: 3,
  interval: 0.2,
});

/**
 * How a gun handles, in the rules (`lib/handling.ts`): its first shot within 1° of its line
 * standing, each shot 0.5° wider to 2° more, 2° more at her full speed and 4° more in the air; each
 * shot kicks her aim 1° up and up to 0.5° aside, all back at 10° a second once it stops firing.
 * Coarser than the shipped rifle's, so a test sees each part. What makes `TEST_HANDLING_GUN`.
 */
export const TEST_HANDLING: HandlingTuning = Object.freeze({
  spread: 1,
  bloom: 0.5,
  maxBloom: 2,
  moving: 2,
  jumping: 4,
  vertical: 1,
  horizontal: 0.5,
  recovery: 10,
});

/**
 * How fast a weapon of hers is switched to and from: up in a quarter second (15 steps), away in a
 * sixth (10). No fixture weapon has it: `TEST_SWITCHING_CONTENT` gives it to hers.
 */
export const TEST_SWITCH: SwitchTuning = Object.freeze({ equip: 4, unequip: 6 });

/**
 * A slower switch, her launcher's in `TEST_SWITCHING_CONTENT`: up in half a second (30 steps), away
 * in a third (20).
 */
export const TEST_HEAVY_SWITCH: SwitchTuning = Object.freeze({ equip: 2, unequip: 3 });

/** How the grenade launcher kicks: 8 cm back, 8° up, the view 1.5°, all back in a quarter second. */
export const TEST_RECOIL: RecoilTuning = Object.freeze({
  kick: 0.08,
  climb: 8,
  view: 1.5,
  settle: 0.25,
});

const SILENT: AnimationSound = { file: '', volume: 0.6 };

const NO_ANIMATION_SOUNDS: EnemyTypeSounds['animations'] = {
  idle: SILENT,
  walk: SILENT,
  run: SILENT,
  back: SILENT,
  death: SILENT,
};

/**
 * What a type with no interceptor has of the interceptors' settings, as every type has every
 * setting: no ammo of either kind, and nothing reads the rest.
 */
const NO_INTERCEPTORS = {
  interceptRange: 5,
  bulletAmmo: 0,
  bulletRecharge: 3,
  projectileAmmo: 0,
  projectileRecharge: 15,
} satisfies Partial<DroneTuning>;

/**
 * The drone's numbers as they were when it was the only one: a lap in about 6 s, shooting out to
 * 11 m (a shot every 2.4 s is its gun's: `TEST_DRONE_GUN`).
 */
const TEST_DRONE_TUNING: DroneTuning = {
  orbitSpeed: 1,
  orbitSize: 1,
  range: 11,
  repairRate: 0,
  repairRange: 6,
  ...NO_INTERCEPTORS,
};

/** Drones taking turns 0.6 s apart. */
const TEST_SQUAD_TUNING: SquadTuning = { volleyGap: 0.6 };

export const TEST_TUNING: Tuning = {
  characters: {
    'test-player': {
      health: 100,
      speed: 6,
      walkSpeed: 3,
      height: 1.8,
      runFrom: 3.5,
      stride: 1.4,
      runStride: 2.8,
      backStride: 1.2,
      turn: 0,
      beatSpeed: 0.35,
      beatLength: 0.5,
    },
  },
  drones: { 'test-drone': TEST_DRONE_TUNING },
  squad: TEST_SQUAD_TUNING,
  enemies: { enemyType1: SOLDIER, enemyType2: RUNNER },
  weapons: {
    rifle: RIFLE_SHOTS,
    'light-rifle': LIGHT_RIFLE_SHOTS,
    'compact-gun': GUN_SHOTS,
    'rocket-launcher': ROCKET_SHOTS,
    'grenade-launcher': GRENADE_SHOTS,
    'drone-gun': DRONE_GUN_SHOTS,
  },
  fires: {
    rifle: fireSettingsOf(RIFLE_FIRE),
    'light-rifle': fireSettingsOf(RIFLE_FIRE),
    'compact-gun': fireSettingsOf(TEST_GUN_FIRE),
    'rocket-launcher': fireSettingsOf(TEST_ROCKET_FIRE),
    'grenade-launcher': fireSettingsOf(TEST_GRENADE_FIRE),
    laser: fireSettingsOf(TEST_LASER_FIRE),
    'drone-gun': fireSettingsOf(TEST_DRONE_GUN_FIRE),
  },
  launchers: { 'rocket-launcher': launcherSettingsOf(TEST_ROCKETS) },
  magazines: { 'grenade-launcher': TEST_MAGAZINE },
  // Her gun as it was, its shots flying: the tests of hitscan give her `TEST_HITSCAN_GUN`.
  hitscans: {},
  // Her laser as it was, never hot: the tests of heat give her `TEST_HOT_LASER`.
  heats: {},
  recoils: { 'grenade-launcher': TEST_RECOIL },
  // Her gun as it was, every shot to the crosshair: the tests of handling give her
  // `TEST_HANDLING_GUN`. And every weapon aims at the camera's own speed.
  handlings: {},
  aims: {},
  // Every weapon of hers comes and goes at once, as before switching took time: the tests of
  // switching give hers `TEST_SWITCH` (`TEST_SWITCHING_CONTENT`), and read it from their files.
  switches: {},
  grenades: { 'grenade-launcher': grenadeSettingsOf(TEST_GRENADES) },
  // The test launcher fires a grenade at a time: a salvo's tests give it one (`TEST_SALVO`).
  salvos: {},
  // No weapon of the fixtures' content is thrown or planted, shapes its blast or throws shrapnel: the
  // tests of those give her `TEST_FRAG_GRENADE` or `TEST_C4`, and read them from its file.
  throws: {},
  plants: {},
  blasts: {},
  shrapnels: {},
  // No weapon of the fixtures' content charges: the tests of charging give her
  // `TEST_CHARGED_RIFLE`, and read its charge from its file.
  charges: {},
  // No weapon of the fixtures' content has a scope: the tests of scopes give her
  // `TEST_SCOPED_GUN`, and read its scope from its file.
  scopes: {},
  enemySounds: {
    enemyType1: { animations: NO_ANIMATION_SOUNDS, behaviours: [] },
    enemyType2: {
      animations: NO_ANIMATION_SOUNDS,
      behaviours: [
        { file: 'enemy-type-2_voice-1.mp3', when: 'always', min: 20, max: 45, volume: 0.6 },
      ],
    },
  },
};

/** Where the enemies hold their weapons: both types the same, at their eye. */
const ENEMY_PLACE: HoldPlace = { side: 0.14, height: 1.2, forward: 0.02 };

/** Where the player holds hers. */
const PLAYER_PLACE: HoldPlace = { side: 0.17, height: 1.3, forward: 0.06 };

/** Where the player holds her launcher: on her right shoulder, higher than her gun. */
const PLAYER_SHOULDER: HoldPlace = { side: 0.2, height: 1.52, forward: 0 };

/** How the enemies hold their rifles: at their eye, the muzzle 0.56 m out. */
export const TEST_HOLD: Hold = { ...ENEMY_PLACE, length: 0.56 };

/** How the player holds her gun. */
export const TEST_PLAYER_HOLD: Hold = { ...PLAYER_PLACE, length: 0.5 };

/** The soldier's rifle: heavy, its bolts fat and red. The weapon most tests carry. */
export const TEST_RIFLE: WeaponDefinition = {
  id: 'rifle',
  label: 'Rifle',
  notes: '',
  look: { body: '#4a4d57', accent: '#ff5a3c', bulk: 1.3 },
  points: { grip: 0.16, support: 0.36, muzzle: 0.56 },
  shot: { color: '#ff5a3c', impactColor: '#ffb199', width: 0.2, length: 0.55, impactSize: 0.35 },
  cutFace: { color: '#3c3f44', glow: '#ffd27a' },
  tuning: RIFLE_SHOTS,
  fire: RIFLE_FIRE,
};

/** The runner's light rifle: slimmer, its bolts thin and pink. */
export const TEST_LIGHT_RIFLE: WeaponDefinition = {
  id: 'light-rifle',
  label: 'Light rifle',
  notes: '',
  look: { body: '#5a5560', accent: '#ff4fd8', bulk: 0.9 },
  points: { grip: 0.16, support: 0.36, muzzle: 0.56 },
  shot: { color: '#ff4fd8', impactColor: '#ffb3ef', width: 0.14, length: 0.75, impactSize: 0.26 },
  cutFace: { color: '#3e3a3e', glow: '#ffb3dc' },
  tuning: LIGHT_RIFLE_SHOTS,
  fire: RIFLE_FIRE,
};

/** The player's compact gun: short, its shots thin yellow tracers. */
export const TEST_GUN: WeaponDefinition = {
  id: 'compact-gun',
  label: 'Compact gun',
  notes: '',
  look: { body: '#596070', accent: '#ffe066', bulk: 1.15 },
  points: { grip: 0.13, support: 0.28, muzzle: 0.5 },
  shot: { color: '#ffe066', impactColor: '#fff2b0', width: 0.07, length: 0.9, impactSize: 0.25 },
  cutFace: { color: '#3a3d42', glow: '#ffd27a' },
  tuning: GUN_SHOTS,
  fire: TEST_GUN_FIRE,
};

/**
 * A weapon made of nothing but this file: long, thick, its bolts as slow as the rifle's and
 * hurting twice as much. The brute carries it; tests use it to show a new weapon needs no code.
 */
export const TEST_CANNON: WeaponDefinition = {
  id: 'cannon',
  label: 'Cannon',
  notes: '',
  look: { body: '#3b3f47', accent: '#ffa53c', bulk: 1.6 },
  points: { grip: 0.2, support: 0.45, muzzle: 0.7 },
  shot: { color: '#ffa53c', impactColor: '#ffd29a', width: 0.26, length: 0.6, impactSize: 0.4 },
  cutFace: { color: '#2f2b28', glow: '#ff7a33' },
  tuning: { speed: 18, damage: 20 },
  fire: { mode: 'automatic', rate: 120 },
};

/**
 * A rocket launcher: a long tube, its rockets 0.8 m long. The player switches to it with 2, and
 * tests of the rockets fire it.
 */
export const TEST_LAUNCHER: WeaponDefinition = {
  id: 'rocket-launcher',
  label: 'Rocket launcher',
  notes: '',
  look: { body: '#4b5a3a', accent: '#ff8a3d', bulk: 1.6, form: 'tube' },
  points: { grip: 0.3, support: 0.55, muzzle: 1.05 },
  shot: { color: '#ffb347', impactColor: '#ff6a1f', width: 0.14, length: 0.8, impactSize: 0.5 },
  cutFace: { color: '#33372a', glow: '#ff8a2a' },
  tuning: ROCKET_SHOTS,
  fire: TEST_ROCKET_FIRE,
  launcher: TEST_ROCKETS,
};

/** Her grenade launcher, on key 3: a short, fat gun held as her gun is. */
export const TEST_GRENADE_LAUNCHER: WeaponDefinition = {
  id: 'grenade-launcher',
  label: 'Grenade launcher',
  notes: '',
  look: { body: '#3f4a2c', accent: '#c9a227', bulk: 1.4 },
  points: { grip: 0.18, support: 0.42, muzzle: 0.7 },
  shot: { color: '#ffd23f', impactColor: '#ff6a1f', width: 0.24, length: 0.24, impactSize: 0.5 },
  cutFace: { color: '#2f3524', glow: '#ff8a2a' },
  tuning: GRENADE_SHOTS,
  fire: TEST_GRENADE_FIRE,
  magazine: TEST_MAGAZINE,
  recoil: TEST_RECOIL,
  grenade: TEST_GRENADES,
};

/** The grenade launcher with a salvo to charge (`TEST_SALVO`), for the tests that give her one. */
export const TEST_SALVO_LAUNCHER: WeaponDefinition = {
  ...TEST_GRENADE_LAUNCHER,
  fire: TEST_SALVO_FIRE,
  salvo: TEST_SALVO,
};

/**
 * A grenade she throws by hand (`TEST_THROW`, `TEST_FRAG`, `TEST_SHRAPNEL`), made only of fixture
 * data, at 16 m/s and one a second at most. Not in `TEST_CONTENT`: the tests of throws put it in.
 */
export const TEST_FRAG_GRENADE: WeaponDefinition = {
  id: 'frag-grenade',
  label: 'Frag grenade',
  notes: '',
  look: { body: '#4a5236', accent: '#d8a13a', bulk: 1.5, form: 'ball' },
  points: { grip: 0.28, support: 0.3, muzzle: 0.34 },
  shot: { color: '#ffb03a', impactColor: '#ff6a1f', width: 0.16, length: 0.16, impactSize: 0.4 },
  cutFace: { color: '#2f3524', glow: '#ff8a2a' },
  tuning: { speed: 16, damage: 0 },
  fire: { mode: 'charge', rate: 60 },
  magazine: TEST_FRAG_ROUNDS,
  grenade: TEST_FRAG,
  throw: TEST_THROW,
  shrapnel: TEST_SHRAPNEL,
};

/**
 * A charge she plants by hand (`TEST_PLANT`), made only of fixture data. Not in `TEST_CONTENT`: the
 * tests of planting give it to `TEST_SAPPER` (`TEST_SAPPER_CONTENT`).
 */
export const TEST_C4: WeaponDefinition = {
  id: 'test-c4',
  label: 'Test C4',
  notes: '',
  look: { body: '#8a8466', accent: '#ff3b30', bulk: 1.2, form: 'slab' },
  points: { grip: 0.28, support: 0.3, muzzle: 0.34 },
  shot: { color: '#ff3b30', impactColor: '#ff6a1f', width: 0.24, length: 0.16, impactSize: 0.4 },
  cutFace: { color: '#4d4a3a', glow: '#ff8a2a' },
  tuning: { speed: 20, damage: 0 },
  fire: { mode: 'single', rate: 120 },
  magazine: TEST_C4_ROUNDS,
  plant: TEST_PLANT,
};

/**
 * Her laser, on key 4: held as her gun is, its muzzle where her gun's is, its shot its beam's look
 * (violet). It fires no shots: what they would do (`tuning`) is not read.
 */
export const TEST_LASER: WeaponDefinition = {
  id: 'laser',
  label: 'Laser',
  notes: '',
  look: { body: '#3a3346', accent: '#c45cff', bulk: 1.1 },
  points: { grip: 0.13, support: 0.28, muzzle: 0.5 },
  shot: { color: '#c45cff', impactColor: '#ffd9a8', width: 0.035, length: 1, impactSize: 0.3 },
  cutFace: { color: '#34303c', glow: '#e2a8ff' },
  tuning: { speed: 5, damage: 0 },
  fire: TEST_LASER_FIRE,
};

/**
 * A gun that fires in bursts (`TEST_BURST_FIRE`), made only of fixture data: her gun's tracers,
 * three a press. Not in `TEST_CONTENT`: the tests of bursts give it to her on key 1.
 */
export const TEST_BURST_RIFLE: WeaponDefinition = {
  ...TEST_GUN,
  id: 'burst-rifle',
  label: 'Burst rifle',
  fire: TEST_BURST_FIRE,
};

/**
 * Her gun with a hitscan (`TEST_HITSCAN`), made only of fixture data: its shots hit at once, up to
 * 30 m, drawn as tracers. Not in `TEST_CONTENT`: the tests of hitscan give it to her on key 1.
 */
export const TEST_HITSCAN_GUN: WeaponDefinition = {
  ...TEST_GUN,
  id: 'hitscan-gun',
  label: 'Hitscan gun',
  hitscan: TEST_HITSCAN,
};

/**
 * Her gun with a handling (`TEST_HANDLING`), made only of fixture data: its shots spread round the
 * crosshair and kick her aim. Not in `TEST_CONTENT`: the tests of handling give it to her on key 1.
 */
export const TEST_HANDLING_GUN: WeaponDefinition = {
  ...TEST_GUN,
  id: 'handling-gun',
  label: 'Handling gun',
  handling: TEST_HANDLING,
};

/**
 * Her gun with every part the shipped assault rifle has but its switch, made only of fixture data:
 * automatic (`TEST_GUN_FIRE`), a magazine of 3 rounds (`TEST_MAGAZINE`), shots that hit at once
 * out to 30 m (`TEST_HITSCAN`), climbing and spreading as it fires (`TEST_HANDLING`). Not in
 * `TEST_CONTENT`: the tests of an assault rifle give it to her on key 1.
 */
export const TEST_ASSAULT_RIFLE: WeaponDefinition = {
  ...TEST_GUN,
  id: 'assault-rifle',
  label: 'Assault rifle',
  magazine: TEST_MAGAZINE,
  hitscan: TEST_HITSCAN,
  handling: TEST_HANDLING,
};

/**
 * Her gun fired on a charge, made only of fixture data: held from a press for half a second
 * (`TEST_CHARGE`, `TEST_CHARGE_FIRE`), it fires by itself one shot that hits at once out to 30 m
 * (`TEST_HITSCAN`) and takes 100 off whom it hits, then reloads its one round for a second
 * (`TEST_ONE_ROUND`); its red laser shows along her aim while it charges. Every part the shipped
 * PTR41 plays with, but its recoil, aim and switch. Not in `TEST_CONTENT`: the tests of charging
 * give it to her on key 1.
 */
export const TEST_CHARGED_RIFLE: WeaponDefinition = {
  ...TEST_GUN,
  id: 'charged-rifle',
  label: 'Charged rifle',
  tuning: { speed: 60, damage: 100 },
  fire: TEST_CHARGE_FIRE,
  hitscan: TEST_HITSCAN,
  magazine: TEST_ONE_ROUND,
  charge: TEST_CHARGE,
};

/**
 * Her gun with a scope (`TEST_SCOPE`), made only of fixture data: she looks through it with the
 * right button held. Not in `TEST_CONTENT`: the tests of scopes give it to her on key 1.
 */
export const TEST_SCOPED_GUN: WeaponDefinition = {
  ...TEST_GUN,
  id: 'scoped-gun',
  label: 'Scoped gun',
  scope: TEST_SCOPE,
};

/**
 * Her laser with a heat (`TEST_HEAT`): its beam overheats after a second on, and is off for half a
 * second while it cools. Not in `TEST_CONTENT`: the tests of heat put it in, under the laser's id.
 */
export const TEST_HOT_LASER: WeaponDefinition = { ...TEST_LASER, heat: TEST_HEAT };

/** A missile, as a test flies one: how long and wide, and how fast it goes. */
export interface TestMissile {
  length: number;
  width: number;
  speed: number;
}

/**
 * A missile for the laser's tests, until a launcher fires real ones: a rod 1.2 m long and 0.2 m
 * across, flying nose first at 40 m/s. A step carries it two thirds of a metre, more than three
 * times its width and over half its length.
 */
export const TEST_MISSILE: TestMissile = Object.freeze({ length: 1.2, width: 0.2, speed: 40 });

/** The two types of enemy as the rules take them (`EnemyWorld.roster`), in order. */
export const TEST_ROSTER: Roster = [
  {
    id: 'enemyType1',
    tuning: SOLDIER,
    hold: TEST_HOLD,
    weapon: RIFLE_SHOTS,
    fire: RIFLE_FIRE,
    magazine: null,
    rocket: null,
  },
  {
    id: 'enemyType2',
    tuning: RUNNER,
    hold: TEST_HOLD,
    weapon: LIGHT_RIFLE_SHOTS,
    fire: RIFLE_FIRE,
    magazine: null,
    rocket: null,
  },
];

/** Which kinds `everyKind` tunes alike, and the weapon they all fire. */
export interface EveryKindParams {
  roster?: Roster;
  /** What every kind's bolts do: the first kind's, unless given. */
  weapon?: WeaponTuning;
}

/**
 * Every type tuned the same, firing the same bolts: so which type an enemy is changes nothing but
 * its look.
 */
export function everyKind(
  tuning: EnemyTuning,
  { roster = TEST_ROSTER, weapon = roster[0].weapon }: EveryKindParams = {},
): EnemyKind[] {
  return roster.map((kind) => ({ ...kind, tuning, weapon }));
}

/** The named sounds' recordings and volumes. */
export const TEST_SOUNDS: NamedSounds = {
  playerShot: { file: 'player-shot.mp3', volume: 0.35, variation: 0.04 },
  droneShot: { file: 'drone-shot.mp3', volume: 0.3, variation: 0.05 },
  droneIntercept: { file: 'drone-intercept.wav', volume: 0.3, variation: 0.15 },
  enemyShot: { file: 'enemy-shot.wav', volume: 0.55, variation: 0.05 },
  enemyDown: { file: 'enemy-down.wav', volume: 0.45, variation: 0.08 },
  playerDown: { file: 'player-down.wav', volume: 0.8, variation: 0 },
  jump: { file: 'jump.wav', volume: 0.25, variation: 0.06 },
  laserOn: { file: 'laser-on.wav', volume: 0.5, variation: 0.03 },
  laserOff: { file: 'laser-off.wav', volume: 0.45, variation: 0.03 },
  laserCut: { file: 'laser-cut.wav', volume: 0.5, variation: 0.12 },
  laserOverheat: { file: 'laser-overheat.wav', volume: 0.45, variation: 0.04 },
  rocketLaunch: { file: 'rocket-launch.wav', volume: 0.5, variation: 0.06 },
  explosion: { file: 'explosion.wav', volume: 0.8, variation: 0.08 },
  clank: { file: 'piece-clank.wav', volume: 0.5, variation: 0.15 },
  grenadeLaunch: { file: 'grenade-launch.wav', volume: 0.4, variation: 0.06 },
  grenadeBounce: { file: 'grenade-bounce.wav', volume: 0.5, variation: 0.2 },
  grenadePin: { file: 'grenade-pin.wav', volume: 0.4, variation: 0.05 },
  grenadeThrow: { file: 'grenade-throw.wav', volume: 0.3, variation: 0.06 },
  plant: { file: 'plant.wav', volume: 0.35, variation: 0.05 },
  plantArmed: { file: 'plant-armed.wav', volume: 0.2, variation: 0 },
  plantRefused: { file: 'plant-refused.wav', volume: 0.3, variation: 0.05 },
  detonate: { file: 'detonate.wav', volume: 0.5, variation: 0 },
  reload: { file: 'reload.wav', volume: 0.5, variation: 0.04 },
  reloaded: { file: 'reloaded.wav', volume: 0.5, variation: 0.04 },
  dryFire: { file: 'dry-fire.wav', volume: 0.4, variation: 0.08 },
  chargedShot: { file: 'charged-shot.wav', volume: 0.7, variation: 0.02 },
};

/** What a test says of a type of enemy: who it is, and anything that differs from the soldier. */
interface TestEnemyParams extends Partial<EnemyDefinition> {
  id: string;
  label: string;
  order: number;
  model: string;
  tuning: EnemyTuning;
}

/** A type of enemy as a test defines it: the soldier's look and rifle, under another id. */
function testEnemy(definition: TestEnemyParams): EnemyDefinition {
  return {
    notes: '',
    hold: ENEMY_PLACE,
    weapon: TEST_RIFLE.id,
    standIn: { body: '#d94c4c', head: '#a8323a' },
    cutFace: { color: '#26292e', glow: '#ff6a1f' },
    sounds: { animations: NO_ANIMATION_SOUNDS, behaviours: [] },
    ...definition,
  };
}

/**
 * A third type of enemy, made of nothing but this file: slow, hard to take down, hurting a lot
 * (its cannon does). Tests use it to show that a new type needs no table in the code.
 */
export const TEST_BRUTE = testEnemy({
  id: 'brute',
  label: 'Brute',
  order: 3,
  model: 'brute',
  tuning: { ...SOLDIER, health: 150, chaseSpeed: 2.8, height: 2 },
  // Broader than the others: its weapon is held further out (and the cannon is longer).
  hold: { side: 0.2, height: 1.2, forward: 0.05 },
  weapon: TEST_CANNON.id,
});

/**
 * A small level that keeps every rule `validateLevel` checks: each kind of block, cover a short
 * dash from everywhere, room round every block, two patrols clear of everything and of the spawn.
 * The checks' tests break it one rule at a time.
 */
export const TEST_LEVEL: Level = {
  halfExtent: 10,
  spawn: at(0, 6),
  blocks: [
    pillar(-6, -6),
    pillar(6, -6),
    pillar(-6, 6),
    pillar(6, 6),
    pillar(6, 0),
    cover('wall', { x: 0, z: -6, length: 4, along: 'x' }),
    cover('wall', { x: -6, z: 0, length: 4, along: 'z' }),
    cover('barricade', { x: 0, z: 2, length: 3, along: 'x' }),
    block({ x: 2, z: -1.5, width: 1.5, depth: 1.5, height: 0.75, color: '#7bbf5a' }),
  ],
  enemies: [{ patrol: [at(-3, -3), at(3, -3)] }, { patrol: [at(-8.5, -3), at(-8.5, 3)] }],
};

/** The test level as a level file has it: spawning every type, with no decor. */
export const TEST_LEVEL_DEFINITION: LevelDefinition = {
  ...TEST_LEVEL,
  id: 'test-level',
  name: 'Test level',
  notes: '',
  enemyTypes: 'all',
  decor: [],
};

/** A prop, stretched to its block's box. */
export const TEST_PROP: PropDefinition = {
  id: 'crate',
  label: 'Crate',
  notes: '',
  model: 'crate',
  fit: 'stretch',
};

/**
 * The camera's settings tests play with: close behind her and above, as it was when its numbers
 * became content. Frozen, like the tuning: a camera fitted again in the workbench fails no test
 * of the rules.
 */
export const TEST_CAMERA: CameraSettings = Object.freeze({
  distance: 3.2,
  tilt: 25,
  lookHeight: 1.75,
  fieldOfView: 60,
  shoulder: 0.6,
  tiltAtTop: 3,
  tiltAtBottom: 60,
  mouseSpeed: 17,
  trail: 0.06,
  trailUp: 0.2,
  droneFadeStart: 3,
  droneFadeEnd: 1.6,
  shake: 1.5,
});

/** Her weapons in `TEST_CONTENT`, by id, in the order of her keys. */
/**
 * What the test drone fires: the shipped drone's shots as they were before it carried a weapon,
 * made of fixture data (60 m/s, 25 damage, a shot every 2.4 s, thin and cyan). No hands hold it.
 */
export const TEST_DRONE_GUN: WeaponDefinition = {
  id: 'drone-gun',
  label: 'Drone gun',
  notes: '',
  look: { body: '#3b4a5a', accent: '#7df9ff', bulk: 0.6 },
  points: { grip: 0.08, support: 0.16, muzzle: 0.3 },
  shot: { color: '#7df9ff', impactColor: '#d6fdff', width: 0.05, length: 0.7, impactSize: 0.18 },
  cutFace: { color: '#2c3640', glow: '#b5f4ff' },
  tuning: DRONE_GUN_SHOTS,
  fire: TEST_DRONE_GUN_FIRE,
};

/**
 * The one type of drone in `TEST_CONTENT`: the shipped drone as it was, made of fixture data,
 * carrying `TEST_DRONE_GUN`.
 */
export const TEST_DRONE: DroneDefinition = {
  id: 'test-drone',
  label: 'Test drone',
  order: 1,
  notes: '',
  role: 'assault',
  movement: { kind: 'orbit' },
  targeting: { kind: 'nearest' },
  interceptors: [],
  abilities: [{ kind: 'lift' }],
  weapons: [TEST_DRONE_GUN.id],
  tuning: TEST_DRONE_TUNING,
  look: {
    body: '#3b4a5a',
    idle: '#2fc4e0',
    locked: '#b5f4ff',
    firing: '#ffffff',
    repairing: '#7dffb0',
    off: '#22404a',
  },
};

/**
 * The test Medic's numbers: 4 points of her health a second, within 6 m. Its lap and its range are
 * there as every type has every setting, and nothing reads them.
 */
const TEST_MEDIC_TUNING: DroneTuning = {
  orbitSpeed: 1,
  orbitSize: 1,
  range: 11,
  repairRate: 4,
  repairRange: 6,
  ...NO_INTERCEPTORS,
};

/**
 * A second type of drone, made only of fixture data: it follows her (a spot of its own), aims at
 * nothing, carries no weapon and repairs her, 4 points a second within 6 m (`TEST_MEDIC_TUNING`).
 * In no content until a test puts it in (`TEST_MEDIC_CONTENT`), as `TEST_BURST_RIFLE`.
 */
export const TEST_MEDIC: DroneDefinition = {
  id: 'test-medic',
  label: 'Test medic',
  order: 2,
  notes: '',
  role: 'support',
  movement: { kind: 'follow' },
  targeting: { kind: 'none' },
  interceptors: [],
  abilities: [{ kind: 'repair' }],
  weapons: [],
  tuning: TEST_MEDIC_TUNING,
  look: {
    body: '#3a4d42',
    idle: '#2fbf74',
    locked: '#b5ffd6',
    firing: '#ffffff',
    repairing: '#8cffbe',
    off: '#1d3d2c',
  },
};

/**
 * The test Interceptor's numbers: it stops what comes within 6 m of it, 3 bullets (one back every
 * 2 s) and 1 rocket or grenade (back in 5 s): few, so a test runs it out in a few shots. Its range
 * and its repair are there as every type has every setting, and nothing reads them.
 */
const TEST_INTERCEPTOR_TUNING: DroneTuning = {
  orbitSpeed: 1,
  orbitSize: 1,
  range: 11,
  repairRate: 0,
  repairRange: 6,
  interceptRange: 6,
  bulletAmmo: 3,
  bulletRecharge: 2,
  projectileAmmo: 1,
  projectileRecharge: 5,
};

/**
 * A third type of drone, made only of fixture data: it flies a lap as `TEST_DRONE` does, aims at
 * nothing, carries no weapon, lifts no one, and stops what is fired at her with both kinds of
 * interceptor (`TEST_INTERCEPTOR_TUNING`). In no content until a test puts it in
 * (`TEST_INTERCEPTOR_CONTENT`), as `TEST_MEDIC`.
 */
export const TEST_INTERCEPTOR: DroneDefinition = {
  id: 'test-interceptor',
  label: 'Test interceptor',
  order: 3,
  notes: '',
  role: 'defense',
  movement: { kind: 'orbit' },
  targeting: { kind: 'none' },
  interceptors: [{ kind: 'bullets' }, { kind: 'projectiles' }],
  abilities: [],
  weapons: [],
  tuning: TEST_INTERCEPTOR_TUNING,
  look: {
    body: '#514636',
    idle: '#ffae1f',
    locked: '#ffd98a',
    firing: '#ffffff',
    repairing: '#7dffb0',
    off: '#4a3a1c',
  },
};

const HER_FOUR = [TEST_GUN.id, TEST_LAUNCHER.id, TEST_GRENADE_LAUNCHER.id, TEST_LASER.id];

/** Her own drones: four `TEST_DRONE`s, as many as her slots, as the game flew before her loadout said. */
const HER_DRONES: readonly string[] = [TEST_DRONE.id, TEST_DRONE.id, TEST_DRONE.id, TEST_DRONE.id];

/**
 * Her four weapons on keys 1 to 4 (her gun, her launcher, her grenade launcher, her laser), as a
 * loadout of `TEST_CONTENT`'s player: over her cap of two, which `gameSetup` does not hold a game
 * to. What the tests that take up her grenade launcher (3) or her laser (4) play with: her own
 * loadout carries two. Her own drones fly with her.
 */
export const TEST_HER_FOUR: Loadout = Object.freeze({
  character: 'test-player',
  weapons: HER_FOUR,
  drones: HER_DRONES,
});

/** The squad `TEST_TUNING` flies: four `TEST_DRONE`s, tuned as `TEST_TUNING` tunes them and their gun. */
export const TEST_SQUAD: SquadPlan = {
  types: [TEST_DRONE.id, TEST_DRONE.id, TEST_DRONE.id, TEST_DRONE.id],
  kinds: {
    [TEST_DRONE.id]: {
      id: TEST_DRONE.id,
      tuning: TEST_TUNING.drones[TEST_DRONE.id],
      movement: TEST_DRONE.movement,
      targeting: TEST_DRONE.targeting,
      interceptors: TEST_DRONE.interceptors,
      abilities: TEST_DRONE.abilities,
      weapon: {
        tuning: TEST_TUNING.weapons[TEST_DRONE_GUN.id],
        fire: { ...TEST_DRONE_GUN.fire, ...TEST_TUNING.fires[TEST_DRONE_GUN.id] },
      },
    },
  },
};

/** Content for tests of the views and the game: the two types as they were, and the brute. */
export const TEST_CONTENT: Content = {
  enemies: [
    testEnemy({
      id: 'enemyType1',
      label: 'Soldier',
      order: 1,
      model: 'enemy-type-1',
      tuning: SOLDIER,
    }),
    {
      ...testEnemy({
        id: 'enemyType2',
        label: 'Runner',
        order: 2,
        model: 'enemy-type-2',
        tuning: RUNNER,
      }),
      weapon: TEST_LIGHT_RIFLE.id,
      standIn: { body: '#5b616b', head: '#9aa3ad' },
      sounds: TEST_TUNING.enemySounds.enemyType2,
    },
    TEST_BRUTE,
  ],
  characters: [
    {
      id: 'test-player',
      label: 'Test player',
      order: 1,
      notes: '',
      model: 'player',
      tuning: TEST_TUNING.characters['test-player'],
      hold: PLAYER_PLACE,
      holds: { [TEST_LAUNCHER.id]: PLAYER_SHOULDER },
      // Her four weapons, in this order: her gun, her launcher, her grenade launcher and her laser.
      arsenal: HER_FOUR,
      // She carries 2 at most, and her own loadout the first two, on keys 1 and 2, as the shipped
      // one does. A game of all four is `TEST_HER_FOUR`. Four drones fly with her, four of
      // `TEST_DRONE` in her own loadout: as many as flew before a loadout said, not the game's 2.
      carries: { weapons: 2, drones: 4, charges: 1 },
      loadout: { weapons: [TEST_GUN.id, TEST_LAUNCHER.id], drones: HER_DRONES },
      specials: [],
    },
  ],
  // By id, as `readContent` sorts them, but for the drone gun, last: a weapon taken by its place
  // in this list is the one it was before drones carried weapons.
  weapons: [
    TEST_CANNON,
    TEST_GUN,
    TEST_GRENADE_LAUNCHER,
    TEST_LASER,
    TEST_LIGHT_RIFLE,
    TEST_RIFLE,
    TEST_LAUNCHER,
    TEST_DRONE_GUN,
  ],
  drones: [TEST_DRONE],
  squad: { notes: '', tuning: TEST_SQUAD_TUNING },
  camera: { notes: '', settings: TEST_CAMERA },
  sounds: {
    notes: '',
    named: TEST_SOUNDS,
    loops: {
      laserHum: { file: 'laser-hum.wav' },
      laserSizzle: { file: 'laser-sizzle.wav' },
    },
  },
  props: [TEST_PROP],
  levels: [TEST_LEVEL_DEFINITION],
};

/**
 * A character who may have two charges planted at once, made only of fixture data: her body and
 * numbers, `TEST_C4` on key 1 and her gun on 2, and no drones to do her work.
 */
export const TEST_SAPPER: CharacterDefinition = {
  ...TEST_CONTENT.characters[0],
  id: 'test-sapper',
  label: 'Test sapper',
  order: 2,
  arsenal: [TEST_C4.id, TEST_GUN.id],
  holds: {},
  carries: { weapons: 2, drones: 0, charges: 2 },
  loadout: { weapons: [TEST_C4.id, TEST_GUN.id], drones: [] },
};

/** `TEST_CONTENT` with `TEST_C4` and whoever plants it: `TEST_SAPPER` after the test player. */
export const TEST_SAPPER_CONTENT: Content = {
  ...TEST_CONTENT,
  weapons: [...TEST_CONTENT.weapons, TEST_C4],
  characters: [...TEST_CONTENT.characters, TEST_SAPPER],
};

/**
 * `TEST_CONTENT` with `TEST_MEDIC` among its types of drone, after `TEST_DRONE` (its order is 2): a
 * game on it can fly Medics. `TEST_CONTENT` keeps its one type.
 */
export const TEST_MEDIC_CONTENT: Content = { ...TEST_CONTENT, drones: [TEST_DRONE, TEST_MEDIC] };

/**
 * `TEST_CONTENT` with `TEST_INTERCEPTOR` among its types of drone, after `TEST_DRONE` (its order is
 * 3): a game on it can fly Interceptors. `TEST_CONTENT` keeps its one type.
 */
export const TEST_INTERCEPTOR_CONTENT: Content = {
  ...TEST_CONTENT,
  drones: [TEST_DRONE, TEST_INTERCEPTOR],
};

/**
 * `TEST_CONTENT` with switches that take time: her gun, grenade launcher and laser `TEST_SWITCH`
 * (up in 15 steps, away in 10), her launcher `TEST_HEAVY_SWITCH` (up in 30, away in 20). Read from
 * the files: `TEST_TUNING` has no switches of its own.
 */
export const TEST_SWITCHING_CONTENT: Content = {
  ...TEST_CONTENT,
  weapons: TEST_CONTENT.weapons.map((weapon) =>
    weapon.id === TEST_LAUNCHER.id
      ? { ...weapon, switch: TEST_HEAVY_SWITCH }
      : [TEST_GUN.id, TEST_GRENADE_LAUNCHER.id, TEST_LASER.id].includes(weapon.id)
        ? { ...weapon, switch: TEST_SWITCH }
        : weapon,
  ),
};

/**
 * Everyone who holds a weapon in the test content, by name, with the weapon they carry: how they
 * hold it, what it looks like.
 */
export const TEST_WIELDERS: Record<string, CarriedWeapon> = {
  /** Her gun, on key 1, where she holds it. */
  player: carriedBy({ hold: PLAYER_PLACE, weapon: TEST_GUN.id }, TEST_CONTENT.weapons),
  /** Her launcher, on key 2, on her shoulder. */
  launcher: carriedBy({ hold: PLAYER_SHOULDER, weapon: TEST_LAUNCHER.id }, TEST_CONTENT.weapons),
  /** Her laser, on key 4, where she holds her gun. */
  laser: carriedBy({ hold: PLAYER_PLACE, weapon: TEST_LASER.id }, TEST_CONTENT.weapons),
  ...Object.fromEntries(
    TEST_CONTENT.enemies.map((definition) => [
      definition.id,
      carriedBy(definition, TEST_CONTENT.weapons),
    ]),
  ),
};

/**
 * An online input but for its place in the sequence: no key pressed, the camera's yaw 0, and the
 * aim straight down at the level's middle, from above it.
 */
export const TEST_INPUT: Omit<PlayerInput, 'seq'> = Object.freeze({
  forward: 0,
  strafe: 0,
  turn: 0,
  jump: false,
  yaw: 0,
  run: true,
  trigger: { held: false, pressed: false, released: false },
  aim: { origin: { x: 0, y: 20, z: 0 }, direction: { x: 0, y: -1, z: 0 }, near: 0 },
  pick: null,
  swap: false,
  reload: false,
  detonate: false,
  seen: null,
});
