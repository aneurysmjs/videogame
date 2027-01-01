import { addBackblast, type Backblasts, backblastWounds } from '@/modules/game/lib/backblast';
import type { Mover } from '@/modules/game/lib/bodies';
import { type Damage, resolveDamage } from '@/modules/game/lib/damage';
import { type Enemy, throwEnemies } from '@/modules/game/lib/enemies';
import {
  addExplosion,
  blastShoves,
  blastWounds,
  type Burst,
  type Explosions,
  type Heft,
  type Wound,
} from '@/modules/game/lib/explosions';
import { type Fragments, heftOf, shoveFragments } from '@/modules/game/lib/fragments';
import type { Grenades } from '@/modules/game/lib/grenades';
import type { Vec3 } from '@/modules/game/lib/level';
import { knock, type PlayerState } from '@/modules/game/lib/physics';
import {
  type ProjectileDefinitions,
  type Projectiles,
  stepProjectiles,
} from '@/modules/game/lib/projectiles';
import { ROCKET, rocketBody, type Rockets } from '@/modules/game/lib/rockets';
import { isPlayer } from '@/modules/game/lib/seats';
import { castShrapnel } from '@/modules/game/lib/shrapnel';
import { clankLoudness } from '@/modules/game/lib/sound';
import {
  type FiredBackblast,
  type GunHit,
  knocked,
  moversOf,
  rocketTargets,
  sounded,
  type StepScene,
} from '@/modules/game/lib/step/parts/scene';
import { blastOf, tunedWeaponOf } from '@/modules/game/lib/step/tables';
import { add, ZERO } from '@/modules/game/lib/vec3';
import type { Vitals } from '@/modules/game/lib/vitals';

/**
 * What lands in a step (`lib/game.ts`): her shots' and the drones' hits (part 6), and what the
 * launchers fired, flown in the physics engine's world, with every burst an explosion and every
 * backblast behind a tube (part 7). Every hurt of them goes through the one damage resolver
 * (`resolveDamage`, `lib/damage.ts`), a moment at a time.
 */

/** Everyone a step's hurts land on, and what they have come to so far. */
interface Casualties {
  enemies: Enemy[];
  vitals: Vitals;
  /** How the blasts threw her this step, all together: she is thrown once, after the last. */
  thrown: Vec3;
  /** How many enemies have gone down since the game started. */
  enemiesDown: number;
}

interface HurtParams {
  scene: StepScene;
  /** What lands at this moment of the step, on whom. */
  damages: readonly Damage[];
  /** Whom it throws, and how. */
  wounds?: readonly Wound[];
}

/** No one thrown: what a hurt that is no blast's throws. */
const NO_WOUNDS: readonly Wound[] = Object.freeze([]);

/**
 * Takes `damages` off everyone at once (`lib/damage.ts`) and throws whom `wounds` throw: her by
 * `thrown`, the enemies at once. Those it fells cry out and are counted. The same casualties when
 * nothing lands.
 */
function hurt(
  casualties: Casualties,
  { scene, damages, wounds = NO_WOUNDS }: HurtParams,
): Casualties {
  if (damages.length === 0 && wounds.length === 0) {
    return casualties;
  }

  const { log } = scene;
  const struck = resolveDamage(casualties, {
    damages,
    untouchable: scene.setup.untouchable,
    me: scene.me,
  });
  for (const enemy of struck.downed) {
    sounded(log, 'enemyDown', enemy.position);
    log.noises.push({ kind: 'cry', at: enemy.position });
  }
  const thrown = wounds
    .filter(({ id }) => id === scene.me)
    .reduce((sum, wound) => add(sum, wound.knock), casualties.thrown);
  // Those it felled are thrown with the rest: they slide from the next step on.
  const enemies = throwEnemies(
    struck.enemies,
    wounds.filter(({ id }) => !isPlayer(id)),
  );
  let { enemiesDown } = casualties;
  if (struck.downed.length > 0) {
    enemiesDown += struck.downed.length;
    log.events.push({ kind: 'enemiesDown', total: enemiesDown });
  }

  return { enemies, vitals: struck.vitals, thrown, enemiesDown };
}

/**
 * The grenades as the blast of `burst` sees them: where each is, and what it weighs. A salvo's
 * grenades still on their arcs are not pushed by one another's (`Grenade.steady`).
 */
function grenadeHefts(
  { grenades }: ProjectileDefinitions,
  { flying }: Grenades,
  burst: Burst,
): Heft[] {
  return flying.flatMap(({ id, weapon, by, position, steady }) => {
    const grenade = grenades[weapon]?.grenade;
    const its = steady && weapon === burst.weapon && by === burst.by;

    return grenade && !its ? [{ id, at: position, mass: grenade.mass }] : [];
  });
}

/**
 * The rockets in flight a blast can push, each by its body's id in the world (`rocketBody`): how
 * heavy each is, its launcher's.
 */
function rocketHefts({ rockets: launchers }: ProjectileDefinitions, { flying }: Rockets): Heft[] {
  return flying.flatMap(({ id, weapon, position }) => {
    const launcher = launchers[weapon]?.launcher;

    return launcher ? [{ id: rocketBody(id), at: position, mass: launcher.mass }] : [];
  });
}

/** No one in the physics engine's world: what is given it while there is none. */
const NO_MOVERS: readonly Mover[] = Object.freeze([]);

/** What a burst changes of the game: whom it hurts and throws, what it leaves to draw, the pieces. */
interface Aftermath {
  casualties: Casualties;
  explosions: Explosions;
  fragments: Fragments;
}

interface ExplodeParams {
  scene: StepScene;
  burst: Burst;
  /** Her, as the step has moved her. */
  player: PlayerState;
  /** The rockets and the grenades still in flight, which its blast pushes. */
  flying: Projectiles;
}

/**
 * Everything one burst does, whatever burst, flown there or not: the one door for bursts. It is
 * heard; then, if its weapon has a blast (`blastOf`), it is an explosion, kept to be drawn and
 * told (`exploded`); it hurts everyone it sees in it, whoever it struck square by the weapon's
 * `damage` too, and whoever its shrapnel meets if its weapon has some (`castShrapnel`), in one call
 * of the resolver, and throws them; and it pushes the pieces of what was
 * cut and the bodies in the physics engine's world. The bursts of a step come through here one
 * after another, each on what the one before it left.
 */
function explode(
  before: Aftermath,
  { scene, burst, player, flying: { rockets, grenades } }: ExplodeParams,
): Aftermath {
  const { setup, armoury, bodies, log, me } = scene;
  const { blocks } = setup.level;
  const { id: burstId, at, weapon, by, struck } = burst;
  sounded(log, 'explosion', at);
  const blast = blastOf(setup, weapon);
  if (!blast) {
    return before;
  }

  // Who it went off among: the boxes it hurts and throws, kept with it for the debug view.
  const among = rocketTargets(scene, player, before.casualties.enemies);
  const radius = blast.blastRadius;
  const { shrapnel, tuning } = tunedWeaponOf(setup, weapon);
  const rays =
    shrapnel &&
    castShrapnel({
      at,
      shrapnel,
      roll: [setup.world.seed, burstId],
      blocks,
      targets: among,
    });
  const explosions = addExplosion(before.explosions, {
    at,
    radius,
    weapon,
    among,
    shrapnel: rays?.map(({ to }) => to),
  });
  log.events.push({ kind: 'exploded', at, radius, weapon });

  // Its damage and the square hit's (its weapon's `damage`, on whoever it struck) are taken off
  // everyone at once (`lib/damage.ts`). Enemies come looking where she is when it was hers, and
  // where it went off when it was an enemy's.
  const wounds = blastWounds({ at, blast, targets: among, blocks });
  const from = by === me ? player.position : at;
  const damages: Damage[] = wounds.map(({ id, damage }) => ({
    to: id,
    amount: damage,
    kind: 'blast',
    from,
  }));
  if (struck !== null) {
    damages.push({ to: struck, amount: tuning.damage, kind: 'strike', from });
  }
  if (shrapnel && rays) {
    for (const { target } of rays) {
      if (target !== null) {
        damages.push({ to: target, amount: shrapnel.damage, kind: 'shrapnel', from });
      }
    }
  }
  const casualties = hurt(before.casualties, { scene, damages, wounds });
  const fragments = shoveFragments(
    before.fragments,
    blastShoves({ at, blast, things: before.fragments.bodies.map(heftOf), blocks }),
  );
  // The grenades and the rockets still in the world are pushed there: they move from its next
  // step on.
  if (bodies) {
    const { projectiles } = armoury;
    const things = [
      ...grenadeHefts(projectiles, grenades, burst),
      ...rocketHefts(projectiles, rockets),
    ];
    for (const shove of blastShoves({ at, blast, things, blocks })) {
      bodies.push(shove.id, shove.impulse);
    }
  }

  return { casualties, explosions, fragments };
}

/** What a step's hits, bursts and backblasts change of the game. */
export interface Battlefield {
  /** Her, as the step has moved her: a blast throws her. */
  player: PlayerState;
  enemies: Enemy[];
  vitals: Vitals;
  enemiesDown: number;
  rockets: Rockets;
  grenades: Grenades;
  explosions: Explosions;
  backblasts: Backblasts;
  fragments: Fragments;
}

/** What of it the seats share: each seat's hits and bursts go on what the one before it left. */
export type SharedField = Pick<
  Battlefield,
  'enemies' | 'enemiesDown' | 'explosions' | 'backblasts' | 'fragments'
>;

export interface StepBlastsParams {
  scene: StepScene;
  /** Whom her guns' shots hit in this step, then whom the drones' did. */
  gunHits: readonly GunHit[];
  droneHits: readonly GunHit[];
  /** The backblasts of the rockets fired in this step: the enemies', then hers. */
  enemyBackblasts: readonly FiredBackblast[];
  herBackblasts: readonly FiredBackblast[];
  /**
   * What burst in this step without flying there: a grenade cooked too long in her hand, and the
   * charges she set off.
   */
  herBursts: readonly Burst[];
}

/** `hits` as damage: each takes its weapon's off the enemy it hit, who comes looking at `from`. */
function shotDamages(damages: Damage[], hits: readonly GunHit[], from: Vec3): Damage[] {
  for (const { target, damage } of hits) {
    damages.push({ to: target, amount: damage, kind: 'shot', from });
  }

  return damages;
}

/**
 * Parts 6 and 7 of the step.
 *
 * One seat's, whose rockets and grenades `field` has. What is drawn of the last steps' blasts has
 * aged already, once a step (`ageExplosions`, `ageBackblasts`).
 *
 * 6. What the player's and the drones' shots hit: each takes its damage off the enemy it hit, all
 *    at once. Those hit come looking where she is.
 * 7. What the launchers fired flies in the physics engine's world (`lib/projectiles.ts`), stepped
 *    here, once a step: the rockets pushed by their motors and the air, bursting on what their
 *    noses meet once their fuzes have armed, or at their range; the grenades bursting as they are
 *    set to, and what never flew (`herBursts`): one cooked too long in her hand, her charges set
 *    off. The knocks of those that bounce, the duds' too, are heard. Every burst is an
 *    explosion (`explode`): it hurts everyone it sees in it, the one who set it off too, her as
 *    the enemies, and throws them; it pushes the pieces and the grenades, the lighter the further.
 *    Every backblast of the step hurts and throws whoever is behind the tube but the one who fired
 *    it, as a blast does, and is kept a moment to be drawn.
 */
export function stepBlasts(
  field: Battlefield,
  { scene, gunHits, droneHits, enemyBackblasts, herBackblasts, herBursts }: StepBlastsParams,
): Battlefield {
  const { setup, dt, armoury, bodies, log, me } = scene;
  const { level, untouchable } = setup;
  const { projectiles } = armoury;
  const { player } = field;
  let casualties: Casualties = {
    enemies: field.enemies,
    vitals: field.vitals,
    thrown: ZERO,
    enemiesDown: field.enemiesDown,
  };

  // 6.
  if (gunHits.length > 0 || droneHits.length > 0) {
    const damages = shotDamages(
      shotDamages([], gunHits, player.position),
      droneHits,
      player.position,
    );
    casualties = hurt(casualties, { scene, damages });
  }

  // 7.
  const flown = stepProjectiles(field, {
    dt,
    movers: bodies ? moversOf(scene, player, casualties.enemies) : NO_MOVERS,
    definitions: projectiles,
    port: bodies,
  });
  const { rockets, grenades, bursts } = flown;
  for (const bounce of flown.knocks) {
    knocked(log, 'grenadeBounce', { at: bounce.at, loudness: clankLoudness(bounce) });
  }
  // A rocket that hit someone before its fuze armed hurts them with the blow alone: no blast.
  if (flown.hits.length > 0) {
    casualties = hurt(casualties, {
      scene,
      damages: flown.hits.map(({ struck: to, by, at }) => ({
        to,
        amount: ROCKET.dudDamage,
        kind: 'strike',
        from: by === me ? player.position : at,
      })),
    });
  }
  let aftermath: Aftermath = {
    casualties,
    explosions: field.explosions,
    fragments: field.fragments,
  };
  // What burst without flying comes after what flew.
  for (const burst of herBursts.length > 0 ? [...bursts, ...herBursts] : bursts) {
    aftermath = explode(aftermath, { scene, burst, player, flying: { rockets, grenades } });
  }
  const { explosions, fragments } = aftermath;
  ({ casualties } = aftermath);

  let { backblasts } = field;
  const tubes = herBackblasts.length > 0 ? [...enemyBackblasts, ...herBackblasts] : enemyBackblasts;
  for (const { cone, tuning: backblast, weapon, by } of tubes) {
    const wounds = backblastWounds({
      cone,
      tuning: backblast,
      by,
      targets: rocketTargets(scene, player, casualties.enemies),
      blocks: level.blocks,
    });
    const from = by === me ? player.position : cone.from;
    casualties = hurt(casualties, {
      scene,
      damages: wounds.map(({ id, damage }) => ({ to: id, amount: damage, kind: 'blast', from })),
      wounds,
    });
    backblasts = addBackblast(backblasts, {
      cone,
      weapon,
      by,
      reach: backblast.backblastLength,
      angle: backblast.backblastAngle,
    });
  }

  return {
    // Untouchable, she is not thrown either. Her velocity is all it changes: the next step moves
    // her.
    player: !untouchable && casualties.thrown !== ZERO ? knock(player, casualties.thrown) : player,
    enemies: casualties.enemies,
    vitals: casualties.vitals,
    enemiesDown: casualties.enemiesDown,
    rockets,
    grenades,
    explosions,
    backblasts,
    fragments,
  };
}
