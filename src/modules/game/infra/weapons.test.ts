import { describe, expect, it } from 'vitest';
import sounds from '@/modules/game/content/sounds.json';
import {
  CHARACTER_FILES,
  CONTENT,
  DEFAULT_TUNING,
  ENEMY_FILES,
  GAME_LEVEL,
} from '@/modules/game/infra/content';
import { type ContentFiles, readContent } from '@/modules/game/infra/content.schema';
import { SOUND_FILES } from '@/modules/game/infra/soundFiles';
import { characterTuningOf } from '@/modules/game/lib/character';
import { STEP } from '@/modules/game/lib/clock';
import {
  contentProblems,
  type EnemyDefinition,
  levelEnemies,
  levelOf,
  rosterOf,
} from '@/modules/game/lib/content';
import { resolveDamage } from '@/modules/game/lib/damage';
import {
  boltLifetime,
  createEnemies,
  createEnemyWorld,
  type Enemy,
  enemyTargets,
  type Roster,
  stepEnemies,
} from '@/modules/game/lib/enemies';
import { intervalOf } from '@/modules/game/lib/fire';
import type { Vec3 } from '@/modules/game/lib/level';
import { defaultCharacter } from '@/modules/game/lib/loadout';
import { playerBox } from '@/modules/game/lib/physics';
import { ROCKET } from '@/modules/game/lib/rockets';
import {
  EMPTY_FLIGHT,
  EMPTY_SHOTS,
  type Flight,
  launch,
  muzzleFor,
  type ShotStyle,
  stepFlight,
  stepShooting,
} from '@/modules/game/lib/shooting';
import { freshVitals, isAlive, stepVitals } from '@/modules/game/lib/vitals';
import type { Hold, WeaponDesign, WeaponTuning } from '@/modules/game/lib/weapon';
import { carriedBy, heldAt, type Wielder } from '@/modules/game/lib/weaponRegistry';
import {
  canFire,
  countDown,
  fire,
  READY_WEAPON,
  type WeaponContext,
} from '@/modules/game/lib/weaponState';

/**
 * The shipped weapons (`content/weapons/`): every character carries the weapon it had when its
 * weapon was part of its own definition, so the game is drawn and fought as it was; and which
 * weapon a character carries is one line of its definition.
 */

/** What a character carried when its weapon was part of its definition. */
interface CarriedAsItWas {
  /** Its `hold`, with the muzzle's distance (`length`) in it. */
  hold: Hold;
  /** Its `weapon`. */
  design: WeaponDesign;
  /** Its `bolt` (an enemy's) or `shot` (the player's). */
  shot: ShotStyle;
  /** Its `boltSpeed` (the player's: `SHOOTING.projectileSpeed`). */
  speed: number;
  /** Its `boltDamage`; none for the player, whose shots took one hit off an enemy (`A_HIT`). */
  damage?: number;
}

/**
 * Each character's weapon as its definition had it before weapons were definitions of their own,
 * frozen here: what the weapons it now carries are held to. Change a weapon in its file, then
 * here with it, only on purpose.
 */
const AS_THEY_WERE: Record<string, CarriedAsItWas> = {
  player: {
    hold: { side: 0.17, height: 1.3, forward: 0.06, length: 0.5 },
    design: { body: '#596070', accent: '#ffe066', bulk: 1.15, grip: 0.13, support: 0.28 },
    shot: { color: '#ffe066', impactColor: '#fff2b0', width: 0.07, length: 0.9, impactSize: 0.25 },
    speed: 60,
  },
  enemyType1: {
    hold: { side: 0.14, height: 1.2, forward: 0.02, length: 0.56 },
    design: { body: '#4a4d57', accent: '#ff5a3c', bulk: 1.3, grip: 0.16, support: 0.36 },
    shot: { color: '#ff5a3c', impactColor: '#ffb199', width: 0.2, length: 0.55, impactSize: 0.35 },
    speed: 18,
    damage: 10,
  },
  enemyType2: {
    hold: { side: 0.14, height: 1.2, forward: 0.02, length: 0.56 },
    design: { body: '#5a5560', accent: '#ff4fd8', bulk: 0.9, grip: 0.16, support: 0.36 },
    shot: { color: '#ff4fd8', impactColor: '#ffb3ef', width: 0.14, length: 0.75, impactSize: 0.26 },
    speed: 22,
    damage: 5,
  },
};

/**
 * What one of her shots took off an enemy then, one hit, in points (health was counted in hits
 * until phase 8 of the weapon spec, a hit worth 25 of a blast's damage).
 */
const A_HIT = 25;

/**
 * A character of the shipped content by who it is: `player` (with the first weapon of her own
 * loadout, on key 1), or a type of enemy's id.
 */
function wielderOf(who: string): Wielder {
  if (who !== 'player') {
    return CONTENT.enemies.find(({ id }) => id === who) as EnemyDefinition;
  }
  const her = defaultCharacter(CONTENT);
  const [weapon] = her.loadout.weapons;

  return { hold: heldAt(her, weapon), weapon };
}

/** What a fight is fought with: who carries what, and how their shots fly and hurt. */
interface Arms {
  roster: Roster;
  /** Each type's bolts: how fast they fly and what they take off the player. */
  bolts: Record<string, WeaponTuning>;
  /** Where the player holds her weapon (its muzzle is where her shots leave from). */
  hold: Hold;
  /** The fewest seconds between her shots: what her gun's fire rate leaves. */
  interval: number;
  /** How fast her shots fly, and what each takes off the enemy it hits. */
  gun: WeaponTuning;
  /** All of her health: what she starts with, heals up to and comes back with. */
  health: number;
}

/** Arms as they were: the roster and numbers of `AS_THEY_WERE`. */
function armsAsTheyWere(enemies: readonly EnemyDefinition[]): Arms {
  const was = ({ speed, damage: hurt = 0 }: CarriedAsItWas): WeaponTuning => ({
    speed,
    damage: hurt,
  });

  return {
    roster: enemies.map(({ id }) => ({
      id,
      tuning: DEFAULT_TUNING.enemies[id],
      hold: AS_THEY_WERE[id].hold,
      weapon: was(AS_THEY_WERE[id]),
      // Nothing held a gun back then but its holder's own rhythm: no wait of its own.
      fire: { mode: 'automatic', rate: Number.POSITIVE_INFINITY },
      rocket: null,
    })),
    bolts: Object.fromEntries(enemies.map(({ id }) => [id, was(AS_THEY_WERE[id])])),
    hold: AS_THEY_WERE.player.hold,
    // `SHOOTING.fireInterval`, hers whatever she carried, before every weapon had a `fire`.
    interval: 0.12,
    gun: { ...was(AS_THEY_WERE.player), damage: A_HIT },
    // `VITALS.maxHealth`, the same for every character before her tuning held it.
    health: 100,
  };
}

/** Arms as the game takes them from the content now (`createGame`'s way). */
function armsNow(enemies: readonly EnemyDefinition[]): Arms {
  const weaponOf = (who: Wielder) =>
    DEFAULT_TUNING.weapons[carriedBy(who, CONTENT.weapons).weapon.id];

  return {
    roster: rosterOf({ enemies, weapons: CONTENT.weapons }, DEFAULT_TUNING),
    bolts: Object.fromEntries(enemies.map((each) => [each.id, weaponOf(each)])),
    hold: carriedBy(wielderOf('player'), CONTENT.weapons).hold,
    interval: intervalOf(
      DEFAULT_TUNING.fires[carriedBy(wielderOf('player'), CONTENT.weapons).weapon.id],
    ),
    gun: weaponOf(wielderOf('player')),
    health: characterTuningOf({ tuning: DEFAULT_TUNING, character: defaultCharacter(CONTENT) })
      .health,
  };
}

/** What a fight did, step by step, and how much of it there was. */
interface Fight {
  steps: unknown[];
  fired: number;
  downed: number;
  hurt: boolean;
}

/**
 * A fight on the yard with `arms`: the player walks in from the spawn, then stands, firing at the
 * nearest enemy up every other step; the enemies fight back. Everything a weapon decides is in
 * it: where her shots leave and how fast they fly, how fast bolts fly, how far, and what they
 * take off her. Pure, so the same arms give the same fight.
 */
function fight(arms: Arms): Fight {
  const level = levelOf(CONTENT, GAME_LEVEL);
  const world = createEnemyWorld(level, arms.roster, 3);
  const types = Object.keys(arms.bolts);
  let enemies: Enemy[] = createEnemies(world);
  let bolts: Record<string, Flight> = Object.fromEntries(types.map((type) => [type, EMPTY_FLIGHT]));
  let vitals = freshVitals(arms.health);
  let shots = EMPTY_SHOTS;
  let gun = READY_WEAPON;
  let position: Vec3 = level.spawn;
  const steps: unknown[] = [];
  let fired = 0;
  let downed = 0;
  let hurt = false;

  for (let step = 0; step < Math.round(30 / STEP); step++) {
    const alive = isAlive(vitals);
    const velocity =
      step < Math.round(3 / STEP) && alive ? { x: 0, y: 0, z: -4 } : { x: 0, y: 0, z: 0 };
    const thought = stepEnemies(enemies, {
      world,
      player: { position, alive, velocity },
      dt: STEP,
    });
    enemies = thought.enemies;
    for (const bolt of thought.shots) {
      fired += 1;
      bolts = {
        ...bolts,
        [bolt.type]: launch(bolts[bolt.type], bolt, arms.bolts[bolt.type].speed).state,
      };
    }
    position = { x: position.x + velocity.x * STEP, y: 0, z: position.z + velocity.z * STEP };

    const nearest = enemies
      .filter((enemy) => enemy.downFor === null)
      .sort(
        (a, b) =>
          Math.hypot(a.position.x - position.x, a.position.z - position.z) -
          Math.hypot(b.position.x - position.x, b.position.z - position.z),
      )[0];
    const aim = nearest && { ...nearest.position, y: 1 };
    // Her gun's cooldown counted down as the game's step does, then it fires if its lifecycle
    // says it may, and is told when it did.
    const was = { ...gun, cooldown: countDown(gun.cooldown, STEP) };
    const inHand: WeaponContext = {
      magazine: null,
      interval: arms.interval,
      held: alive,
      sending: false,
      switching: null,
    };
    const pulled = alive && aim !== undefined && step % 2 === 0;
    const shot = stepShooting(shots, {
      shot:
        aim && pulled && canFire(was, inHand)
          ? { origin: muzzleFor(position, aim, arms.hold), target: aim }
          : null,
      level,
      dt: STEP,
      targets: enemyTargets(enemies),
      weapon: arms.gun,
    });
    shots = shot.state;
    gun = shot.fired ? fire(was, inHand) : was;
    // What they hit, and what hit her, taken off as the game's step does (`resolveDamage`).
    const hit = resolveDamage(
      { enemies, vitals },
      {
        damages: shot.hits.map((id) => ({
          to: id,
          amount: arms.gun.damage,
          kind: 'shot',
          from: position,
        })),
        untouchable: false,
      },
    );
    enemies = hit.enemies;
    downed += hit.downed.length;

    let struck = vitals;
    for (const type of types) {
      const flown = stepFlight(bolts[type], {
        level,
        dt: STEP,
        targets: alive ? [{ id: 0, ...playerBox(position) }] : [],
        lifetime: boltLifetime(arms.bolts[type]),
      });
      bolts = { ...bolts, [type]: flown.state };
      struck = resolveDamage(
        { enemies, vitals: struck },
        {
          damages: flown.hits.map(() => ({
            to: ROCKET.player,
            amount: arms.bolts[type].damage,
            kind: 'shot',
            from: null,
          })),
          untouchable: false,
        },
      ).vitals;
    }
    const ticked = stepVitals(struck, { dt: STEP, maxHealth: arms.health });
    vitals = ticked.vitals;
    hurt ||= vitals.health < arms.health;
    if (ticked.respawned) {
      position = level.spawn;
    }
    steps.push([enemies, bolts, shots, gun, vitals, position]);
  }

  return { steps, fired, downed, hurt };
}

/** A definition with an id. */
interface Named {
  id: string;
}

/** Definitions as the files of a folder where each is named for its id: `levels/yard.json`. */
function named(folder: string, definitions: readonly Named[]): Record<string, unknown> {
  return Object.fromEntries(definitions.map((each) => [`${folder}/${each.id}.json`, each]));
}

/** The shipped files, as the registry finds them, with `changes` made. */
function files(changes: Partial<ContentFiles> = {}): ContentFiles {
  return {
    enemies: Object.fromEntries(
      CONTENT.enemies.map((each) => [`enemies/${ENEMY_FILES[each.id]}.json`, each]),
    ),
    characters: Object.fromEntries(
      CONTENT.characters.map((each) => [`characters/${CHARACTER_FILES[each.id]}.json`, each]),
    ),
    drones: named('drones', CONTENT.drones),
    squad: CONTENT.squad,
    camera: CONTENT.camera,
    sounds,
    weapons: named('weapons', CONTENT.weapons),
    props: named('props', CONTENT.props),
    levels: named('levels', CONTENT.levels),
    ...changes,
  };
}

describe('the weapon files', () => {
  it.each(Object.keys(AS_THEY_WERE))(
    '%s carries the weapon it had: held, drawn and shooting as before',
    (who) => {
      const was = AS_THEY_WERE[who];
      const { weapon, hold, design } = carriedBy(wielderOf(who), CONTENT.weapons);

      expect(hold).toEqual(was.hold);
      expect(design).toEqual(was.design);
      expect(weapon.shot).toEqual(was.shot);
      expect(DEFAULT_TUNING.weapons[weapon.id].speed).toBe(was.speed);
    },
  );

  /** The types of enemy there were then: a type added since had no weapon of its own. */
  const THEN = CONTENT.enemies.filter(({ id }) => id in AS_THEY_WERE);

  it.each(THEN.map(({ id }) => id))("%s's bolts take off the player what they did", (type) => {
    const { weapon } = carriedBy(wielderOf(type), CONTENT.weapons);

    expect(DEFAULT_TUNING.weapons[weapon.id].damage).toBe(AS_THEY_WERE[type].damage);
  });

  it('are fought with as they were: on the yard, every step is the same', () => {
    const enemies = levelEnemies(THEN, levelOf(CONTENT, GAME_LEVEL));
    const before = fight(armsAsTheyWere(enemies));
    const after = fight(armsNow(enemies));

    // A fight that happened: bolts were fired and hurt, enemies went down.
    expect(before.fired).toBeGreaterThan(0);
    expect(before.downed).toBeGreaterThan(0);
    expect(before.hurt).toBe(true);
    expect(after.steps).toEqual(before.steps);
  });
});

describe("a character's weapon", () => {
  // The second type carrying the first's weapon: the runner with the soldier's rifle, as shipped.
  const [first, second] = CONTENT.enemies;
  const armed: EnemyDefinition = { ...second, weapon: first.weapon };
  const path = `enemies/${ENEMY_FILES[second.id]}.json`;

  it('is one line of its definition', () => {
    const changed = Object.entries(armed).filter(
      ([key, value]) =>
        JSON.stringify(value) !== JSON.stringify(second[key as keyof EnemyDefinition]),
    );

    expect(changed.map(([key]) => key)).toEqual(['weapon']);
  });

  it('changed so, is valid content, and carried with its look, its points and its shots', () => {
    const content = readContent(files({ enemies: { ...files().enemies, [path]: armed } }));
    const carried = carriedBy(armed, content.weapons);
    const theirs = carriedBy(first, content.weapons);

    expect(contentProblems(content, Object.keys(SOUND_FILES))).toEqual([]);
    expect(carried.weapon).toEqual(theirs.weapon);
    expect(carried.design).toEqual(theirs.design);
    // Held where it holds a weapon, to the weapon's own muzzle.
    expect(carried.hold).toEqual({ ...second.hold, length: theirs.hold.length });
    // Its bolts fly and hurt as the weapon's do.
    const kind = rosterOf(content, DEFAULT_TUNING).find(({ id }) => id === second.id);
    expect(kind?.weapon).toEqual(DEFAULT_TUNING.weapons[first.weapon]);
  });

  it('must be a weapon there is: a definition naming another is refused, naming its file', () => {
    const unarmed = { ...second, weapon: 'no-such-weapon' };

    expect(() => readContent(files({ enemies: { ...files().enemies, [path]: unarmed } }))).toThrow(
      `${path} carries the weapon "no-such-weapon"`,
    );
  });
});
