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
import { playerId } from '@/modules/game/lib/seats';
import {
  EMPTY_FLIGHT,
  EMPTY_SHOTS,
  type Flight,
  launch,
  muzzleFor,
  type ShotStyle,
  stepFlight,
  fireShot,
  type FireShotParams,
  flyShots,
  type ShotFired,
  type Shot,
  type Shots,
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

interface StepShootingParams extends FireShotParams {
  /** The shot fired in this step, or `null`. */
  shot: Shot | null;
  dt: number;
}

/** A step of a gun, as the game takes it: what is in flight goes on, then `shot` is fired. */
function stepShooting(shots: Shots, { shot, ...params }: StepShootingParams): ShotFired {
  const flown = flyShots(shots, params);
  const fired = shot && fireShot(flown.state, shot, params);

  return fired ? { ...fired, hits: [...flown.hits, ...fired.hits] } : { ...flown, fired: null };
}

/**
 * The shipped weapons (`content/weapons/`): she carries the weapon she had when her weapon was
 * part of her own definition, so she is drawn and fights as she did; the enemies that fire shots
 * carry a weapon of hers, as the checks let them (the soldiers and the runners had single-shot
 * rifles of their own, until they were given her assault rifle); and which weapon a character
 * carries is one line of its definition.
 */

/** What she carried when her weapon was part of her definition. */
interface CarriedAsItWas {
  /** Its `hold`, with the muzzle's distance (`length`) in it. */
  hold: Hold;
  /** Its `weapon`. */
  design: WeaponDesign;
  /** Its `shot`. */
  shot: ShotStyle;
  /** `SHOOTING.projectileSpeed`. */
  speed: number;
}

/**
 * Her weapon as her definition had it before weapons were definitions of their own, frozen here:
 * what the weapon she now carries is held to. Change a weapon in its file, then here with it,
 * only on purpose.
 */
const AS_SHE_WAS: CarriedAsItWas = {
  hold: { side: 0.17, height: 1.3, forward: 0.06, length: 0.5 },
  design: { body: '#596070', accent: '#ffe066', bulk: 1.15, grip: 0.13, support: 0.28 },
  shot: { color: '#ffe066', impactColor: '#fff2b0', width: 0.07, length: 0.9, impactSize: 0.25 },
  speed: 60,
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
  /** Each type's bolts: how fast they fly and what they take off the player (`damageShare` of its weapon's). */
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

/** The enemies' side of a fight: who they are, and what their bolts do. */
type Theirs = Pick<Arms, 'roster' | 'bolts'>;

/** The enemies' arms as the game takes them from the content now (`createGame`'s way). */
function theirArms(enemies: readonly EnemyDefinition[]): Theirs {
  return {
    roster: rosterOf({ enemies, weapons: CONTENT.weapons }, DEFAULT_TUNING),
    bolts: Object.fromEntries(
      enemies.map((each) => {
        const { speed, damage } =
          DEFAULT_TUNING.weapons[carriedBy(each, CONTENT.weapons).weapon.id];

        return [each.id, { speed, damage: damage * DEFAULT_TUNING.enemies[each.id].damageShare }];
      }),
    ),
  };
}

/** Arms with hers as they were: the numbers of `AS_SHE_WAS`, against the enemies as they are. */
function armsAsSheWas(enemies: readonly EnemyDefinition[]): Arms {
  return {
    ...theirArms(enemies),
    hold: AS_SHE_WAS.hold,
    // `SHOOTING.fireInterval`, hers whatever she carried, before every weapon had a `fire`.
    interval: 0.12,
    gun: { speed: AS_SHE_WAS.speed, damage: A_HIT },
    // `VITALS.maxHealth`, the same for every character before her tuning held it.
    health: 100,
  };
}

/** Arms as the game takes them from the content now (`createGame`'s way). */
function armsNow(enemies: readonly EnemyDefinition[]): Arms {
  const hers = carriedBy(wielderOf('player'), CONTENT.weapons);

  return {
    ...theirArms(enemies),
    hold: hers.hold,
    interval: intervalOf(DEFAULT_TUNING.fires[hers.weapon.id]),
    gun: DEFAULT_TUNING.weapons[hers.weapon.id],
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
        me: playerId(0),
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
            to: playerId(0),
            amount: arms.bolts[type].damage,
            kind: 'shot',
            from: null,
          })),
          untouchable: false,
          me: playerId(0),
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
  it('she carries the weapon she had: held, drawn and shooting as before', () => {
    const { weapon, hold, design } = carriedBy(wielderOf('player'), CONTENT.weapons);

    expect(hold).toEqual(AS_SHE_WAS.hold);
    expect(design).toEqual(AS_SHE_WAS.design);
    expect(weapon.shot).toEqual(AS_SHE_WAS.shot);
    expect(DEFAULT_TUNING.weapons[weapon.id].speed).toBe(AS_SHE_WAS.speed);
  });

  /** The types of enemy that fire shots: the fight below flies no rockets. */
  const SHOOTERS = CONTENT.enemies.filter(
    (each) => !carriedBy(each, CONTENT.weapons).weapon.launcher,
  );

  it.each(SHOOTERS.map(({ id }) => id))(
    '%s carries a weapon whole: its shots fly at its speed, out of its magazine, at its rate',
    (type) => {
      const { weapon } = carriedBy(wielderOf(type), CONTENT.weapons);
      const kind = rosterOf(CONTENT, DEFAULT_TUNING).find(({ id }) => id === type);

      expect(kind?.weapon).toEqual(DEFAULT_TUNING.weapons[weapon.id]);
      expect(kind?.fire).toEqual({ ...weapon.fire, ...DEFAULT_TUNING.fires[weapon.id] });
      expect(kind?.magazine).toEqual(weapon.magazine ? DEFAULT_TUNING.magazines[weapon.id] : null);
      expect(kind?.rocket).toBeNull();
    },
  );

  it('she fights as she did: on the yard, every step is the same', () => {
    const enemies = levelEnemies(SHOOTERS, levelOf(CONTENT, GAME_LEVEL));
    const before = fight(armsAsSheWas(enemies));
    const after = fight(armsNow(enemies));

    // A fight that happened: bolts were fired and hurt, enemies went down.
    expect(before.fired).toBeGreaterThan(0);
    expect(before.downed).toBeGreaterThan(0);
    expect(before.hurt).toBe(true);
    expect(after.steps).toEqual(before.steps);
  });
});

describe("a character's weapon", () => {
  // A type carrying another's weapon: the runner with a weapon that is not its own, as shipped.
  const second = CONTENT.enemies[1];
  const first = CONTENT.enemies.find(({ weapon }) => weapon !== second.weapon) as EnemyDefinition;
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
