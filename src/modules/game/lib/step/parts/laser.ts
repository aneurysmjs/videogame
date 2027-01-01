import {
  type CuttableSolid,
  type LaserPort,
  solidsOf,
  sweepLaser,
} from '@/modules/game/lib/cuttables';
import { type Enemy, newlyDown } from '@/modules/game/lib/enemies';
import type { CutPiece, Fragments } from '@/modules/game/lib/fragments';
import {
  beamEnd,
  beamSwing,
  castBeam,
  type LaserWeapon,
  type ShownBeam,
} from '@/modules/game/lib/laser';
import type { Vec3 } from '@/modules/game/lib/level';
import { rocketBody, type Rockets } from '@/modules/game/lib/rockets';
import { aimPoint, muzzleFor, type Shot } from '@/modules/game/lib/shooting';
import { type BeamLanding, hum, type LoopTone, sizzle } from '@/modules/game/lib/sound';
import {
  GAME_CUTTABLES,
  type GameCutBefore,
  type GameCutWorld,
} from '@/modules/game/lib/step/cuttables';
import type { AimRay } from '@/modules/game/lib/step/input';
import type { AimShotParams } from '@/modules/game/lib/step/parts/aim';
import { sounded, type StepLog, type StepScene } from '@/modules/game/lib/step/parts/scene';
import type { Hold } from '@/modules/game/lib/weapon';

/**
 * Her laser in a step (`lib/game.ts`, part 9): its beam, where it goes, and what it cuts through.
 * Its work on meshes goes through the port (`LaserPort`, `lib/cuttables.ts`): the step hands the
 * solids back and never sees a mesh.
 */

/** How far apart two points are, as three.js measures it (the aim was measured so). */
function distanceBetween(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;

  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export interface AimLaserParams<S, P extends CutPiece> extends Omit<AimShotParams, 'targets'> {
  port: LaserPort<S, P>;
  solids: readonly CuttableSolid<S>[];
}

/**
 * The laser's aim: like a shot's, but at the very surface the crosshair is on (the meshes, not
 * their boxes), so the beam lands where the player points and the cut starts there.
 */
function aimLaser<S, P extends CutPiece>({
  aim,
  level,
  feet,
  hold,
  port,
  solids,
}: AimLaserParams<S, P>): Shot {
  const beyond = aimPoint({
    origin: aim.origin,
    direction: aim.direction,
    level,
    minDistance: aim.near,
  });
  const surface = port.meet({
    origin: aim.origin,
    direction: aim.direction,
    near: aim.near,
    far: distanceBetween(aim.origin, beyond),
    solids,
  });
  const target = surface?.point ?? beyond;

  return { origin: muzzleFor(feet, target, hold), target };
}

/** Her laser's hum in this step: `null`, it is off. */
function hummed(log: StepLog, tone: LoopTone | null): void {
  log.events.push({ kind: 'loop', seat: log.seat, name: 'laserHum', tone });
}

/** And it sizzles where it lands, louder cutting into something. */
function sizzled(log: StepLog, landed: BeamLanding): void {
  log.events.push({ kind: 'loop', seat: log.seat, name: 'laserSizzle', tone: sizzle(landed) });
}

/** What her laser cuts, what it is doing, and the score a kill by it adds to. */
export interface Lasered {
  enemies: Enemy[];
  fragments: Fragments;
  rockets: Rockets;
  /** What her laser's beam is doing: the beam, what it cuts into, the cuts waiting their turn. */
  laser: LaserWeapon;
  enemiesDown: number;
}

export interface StepLaserParams<S, P extends CutPiece> {
  scene: StepScene;
  port: LaserPort<S, P>;
  /** The enemies, the rockets and the pieces as the step began: where each was. */
  before: GameCutBefore;
  /**
   * The line through the crosshair, while its beam is on in this step: its trigger is held, and it
   * may fire (the weapon's part). `null`: its beam is off.
   */
  sight: AimRay | null;
  /** Where she stands now, and how she holds it. */
  feet: Vec3;
  hold: Hold;
}

/** The laser after its part of a step, and what is drawn of it. */
export interface LaserStepped extends Lasered {
  /** The beam as this step leaves it, for drawing: `null` while the laser is off. */
  beam: ShownBeam | null;
  /** What the beam is on, if it is: where her weapon points. */
  aim: Vec3 | null;
}

/**
 * Part 9 of the step, the laser: its beam, on as her weapon's part found it, cast, swept and
 * traced. The beam is followed across what it meets, through the places in between where it
 * swung or what it meets moved, and each cut is made at once, up to a step's most (the rest wait,
 * the ones waiting first); one that is off (or points nowhere) lets go of whatever it was cutting
 * into. An enemy cut is down at once, a rocket cut is gone from the physics engine's world too.
 */
export function stepLaser<S, P extends CutPiece>(
  { enemies, fragments, rockets, laser, enemiesDown }: Lasered,
  { scene, port, before, sight, feet, hold }: StepLaserParams<S, P>,
): LaserStepped {
  const { setup, dt, bodies, log } = scene;
  const { level } = setup;
  const world: GameCutWorld = { enemies, fragments, rockets, before };
  const solids =
    sight || laser.stroke || laser.queued.length > 0
      ? solidsOf(world, { kinds: GAME_CUTTABLES, port, dt })
      : [];
  const lasered = sight ? aimLaser({ aim: sight, level, feet, hold, port, solids }) : null;
  const beam = lasered && castBeam(lasered, level);
  const swept = sweepLaser(world, {
    port,
    kinds: GAME_CUTTABLES,
    solids,
    beam,
    from: laser.beam,
    stroke: laser.stroke,
    queued: laser.queued,
    level,
    back: hold.length,
    dt,
  });
  // A rocket the laser cut is gone from the world too: its pieces fall as pieces.
  if (bodies) {
    const left = new Set(swept.world.rockets.flying.map(({ id }) => id));
    for (const { id } of rockets.flying) {
      if (!left.has(id)) {
        bodies.remove(rocketBody(id));
      }
    }
  }
  for (const made of swept.cuts) {
    sounded(log, 'laserCut', made.at);
  }

  // The laser is heard coming on and going off, and hums in between: higher and louder the
  // faster its beam swings.
  if (beam && !laser.beam) {
    sounded(log, 'laserOn', null);
  } else if (!beam && laser.beam) {
    sounded(log, 'laserOff', null);
  }
  hummed(log, beam && hum(beamSwing(laser.beam, beam, dt)));

  const shown: ShownBeam | null = beam && {
    origin: beam.origin,
    end: beamEnd(beam, swept.landed ?? beam.length),
    striking: swept.landed !== null || beam.blocked,
  };
  sizzled(log, { striking: shown?.striking ?? false, cutting: swept.landed !== null });

  // An enemy cut is down at once (`ENEMY_CUTTABLE`): it cries out like one shot down.
  const cutDown = newlyDown(enemies, swept.world.enemies);
  for (const enemy of cutDown) {
    sounded(log, 'enemyDown', enemy.position);
    log.noises.push({ kind: 'cry', at: enemy.position });
  }
  let total = enemiesDown;
  if (cutDown.length > 0) {
    total += cutDown.length;
    log.events.push({ kind: 'enemiesDown', total });
    // A beat of slow motion: the clock's, not the rules' (R7).
    log.events.push({ kind: 'cutDown', seat: log.seat });
  }

  return {
    enemies: swept.world.enemies,
    fragments: swept.world.fragments,
    rockets: swept.world.rockets,
    laser: { beam, stroke: swept.stroke, queued: swept.queued },
    enemiesDown: total,
    beam: shown,
    aim: lasered && beam ? lasered.target : null,
  };
}

export interface HoldLaserParams {
  /** The beam as the last step left it, for drawing. */
  beam: ShownBeam | null;
  log: StepLog;
}

/**
 * Part 9 of a step she asked nothing of (her input is late): her beam, on as the last step left it,
 * stays there and cuts nothing more, and is heard as one that does not swing. Her page goes on
 * firing meanwhile, so turning it off here would only be put back.
 */
export function holdLaser(lasered: Lasered, { beam, log }: HoldLaserParams): LaserStepped {
  hummed(log, hum(0));
  sizzled(log, { striking: beam?.striking ?? false, cutting: false });

  return { ...lasered, beam, aim: null };
}
