import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createPhysicsWorld,
  loadPhysics,
  type PhysicsWorld,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import { STEP } from '@/modules/game/lib/clock';
import { type Content, defaultTuning } from '@/modules/game/lib/content';
import {
  TEST_ARMED_ROCKETS,
  TEST_ASSAULT_RIFLE,
  TEST_BACKBLAST_ROCKETS,
  TEST_BURST_FIRE,
  TEST_C4,
  TEST_CAMERA,
  TEST_CHARGED_RIFLE,
  TEST_CONTENT,
  TEST_DRONE,
  TEST_FRAG_GRENADE,
  TEST_GUN,
  TEST_HER_FOUR,
  TEST_HOT_LASER,
  TEST_INTERCEPTOR,
  TEST_LASER,
  TEST_LAUNCHER,
  TEST_LEVEL_DEFINITION,
  TEST_MAGAZINE,
  TEST_MEDIC,
  TEST_RIFLE,
  TEST_SALVO_LAUNCHER,
  TEST_SAPPER,
  TEST_SAPPER_CONTENT,
  TEST_SWITCH,
  TEST_GRENADE_LAUNCHER,
} from '@/modules/game/lib/fixtures';
import { type GameStep, stepGame } from '@/modules/game/lib/game';
import { inHand } from '@/modules/game/lib/inventory';
import type { Vec3 } from '@/modules/game/lib/level';
import type { GameEvent } from '@/modules/game/lib/step/events';
import type { AimRay, GameInput } from '@/modules/game/lib/step/input';
import { type GameSetup, gameSetup } from '@/modules/game/lib/step/setup';
import { createGameState, type GameState } from '@/modules/game/lib/step/state';
import { createBoxLaserPort } from '@/modules/game/lib/testLaserPort';
import { sub, unit } from '@/modules/game/lib/vec3';
import { benchPlan, stageAt } from '@/modules/studio/lib/bench';
import {
  botInput,
  botStep,
  nearestPlace,
  routePlaces,
  routeRound,
  startBot,
} from '@/modules/studio/lib/benchBot';

/**
 * The step as it played when this record was written, to the last digit: four scripted games,
 * every state each step left and every event it caused, each as a hash. Changing how the step is
 * put together changes none of it; changing what it does changes a line, and the test names the
 * first step that differs.
 *
 * There is a record for each kind of processor the test runs on: `recorded.arm64.txt` for a Mac,
 * `recorded.x64.txt` for the runner (and the game server's droplet). Node's `Math.sin`, `Math.cos`,
 * `Math.atan2` and their kin differ in the last bit between the two for a few inputs in a thousand,
 * and the game makes more of it: from the same inputs, a fight plays differently on each from its
 * fifteenth second. Each record holds the step on its own processor, and a change to how the step
 * is put together must keep both. On a processor with no record of its own, the test fails.
 *
 * A record is written only by `RECORD_STEP=1 pnpm exec vitest run` on this file, by a change that
 * means to change what the step does, and says so, and it writes the record of the processor it
 * runs on. CI never writes one, and nothing else does: not Vitest's `-u`, which rewrites snapshots
 * unseen. On a Mac, the x64 record is written in a Linux container on `--platform linux/amd64`
 * (the Mac runs it translated, to the runner's last digit), from a clone of its own: the
 * container's `pnpm install` is not to touch this checkout's packages or its hooks.
 */

/** Where the record of this processor is kept. */
const RECORD = join(process.cwd(), `src/modules/game/lib/step/recorded.${process.arch}.txt`);
/** Writing the record, not checking against it. */
const RECORDING = process.env.RECORD_STEP === '1';
/** Seconds a game of 3,600 steps may take here: about 2 s on an M4, ten times that on a runner. */
const TIMEOUT = 60_000;

/**
 * `value` written out whole and in one way: an object's keys sorted, nothing left out (`undefined`
 * as itself), and every number as itself, so −0, NaN and the infinities are each told apart from
 * the rest. Only what a state holds is written: anything else is refused, not guessed at.
 */
function canonical(value: unknown, out: string[]): void {
  if (value === null) {
    out.push('null');

    return;
  }
  switch (typeof value) {
    case 'number':
      // `String` gives each number the shortest digits that read back as it, the infinities and
      // NaN by name; only −0 it writes as 0.
      out.push(Object.is(value, -0) ? '-0' : String(value));

      return;
    case 'string':
      out.push(JSON.stringify(value));

      return;
    case 'boolean':
    case 'undefined':
      out.push(String(value));

      return;
    case 'object':
      break;
    default:
      throw new Error(`The record writes no ${typeof value}.`);
  }
  if (Array.isArray(value)) {
    out.push('[');
    value.forEach((each, n) => {
      if (n > 0) {
        out.push(',');
      }
      canonical(each, out);
    });
    out.push(']');

    return;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error(`The record writes plain objects only: ${String(value)}.`);
  }
  out.push('{');
  Object.keys(value)
    .sort()
    .forEach((key, n) => {
      if (n > 0) {
        out.push(',');
      }
      out.push(JSON.stringify(key), ':');
      canonical(Reflect.get(value, key), out);
    });
  out.push('}');
}

/**
 * Sixty-four bits of `text`, as sixteen hex digits: cyrb53's two lanes, both kept. Its own here, so
 * that nothing the game hashes with can change the record.
 */
function hash64(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let n = 0; n < text.length; n++) {
    const code = text.charCodeAt(n);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);

  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

/** The hash of `value` written out (`canonical`). */
function hashOf(value: unknown): string {
  const out: string[] = [];
  canonical(value, out);

  return hash64(out.join(''));
}

/** A step's line: the state it left, then what it caused with the camera's yaw it left. */
function lineOf({ state, events, cameraYaw }: GameStep): string {
  return `${hashOf(state)} ${hashOf({ events, cameraYaw })}`;
}

/** The record as written: each game's lines, by its name. */
function readRecord(): Map<string, string[]> {
  if (!existsSync(RECORD)) {
    throw new Error(
      `No record of the step for ${process.arch}: ${RECORD}. Write one from a commit whose step ` +
        'is known good, with RECORD_STEP=1 on this file.',
    );
  }
  const games = new Map<string, string[]>();
  let lines: string[] | null = null;
  for (const line of readFileSync(RECORD, 'utf8').split('\n')) {
    if (line.startsWith('@ ')) {
      lines = [];
      games.set(line.slice(2).split(' ')[0], lines);
    } else if (line !== '' && !line.startsWith('#')) {
      lines?.push(line);
    }
  }

  return games;
}

/** The record's text: what it is, then each game's name and length and its lines. */
function writeRecord(games: ReadonlyMap<string, readonly string[]>): string {
  const head = [
    `# The step as recorded on ${process.arch} (\`recorded.test.ts\`): a line a step, the hash of`,
    '# the state it left, then of what it caused with the camera yaw it left. Written by',
    '# `RECORD_STEP=1`, never by hand.',
  ];
  const body = [...games].flatMap(([name, lines]) => [`@ ${name} ${lines.length}`, ...lines]);

  return [...head, ...body, ''].join('\n');
}

/** Where two games' lines first part: the step, and each line there. */
interface Parting {
  step: number;
  recorded: string | null;
  played: string | null;
}

/** The first step at which `played` is not `recorded`, or `null`: none. */
function partingOf(recorded: readonly string[], played: readonly string[]): Parting | null {
  const steps = Math.max(recorded.length, played.length);
  for (let step = 0; step < steps; step++) {
    if (recorded[step] !== played[step]) {
      return { step, recorded: recorded[step] ?? null, played: played[step] ?? null };
    }
  }

  return null;
}

/** The crosshair's line, from `camera` through `point`. */
function aimAt(point: Vec3, camera: Vec3): AimRay {
  return { origin: camera, direction: unit(sub(point, camera)) ?? { x: 0, y: 0, z: -1 }, near: 3 };
}

/** Where the camera is, 3 m behind her and 2.2 m over her feet, turned to `yaw`. */
function cameraOf(feet: Vec3, yaw: number): Vec3 {
  return { x: feet.x + Math.sin(yaw) * 3, y: feet.y + 2.2, z: feet.z + Math.cos(yaw) * 3 };
}

/** The nearest enemy up, from her feet, if any. */
function nearestUp({ enemies, player }: GameState): GameState['enemies'][number] | undefined {
  const feet = player.position;
  const away = (point: Vec3) => Math.hypot(point.x - feet.x, point.z - feet.z);

  return enemies
    .filter((enemy) => enemy.downFor === null)
    .sort((a, b) => away(a.position) - away(b.position))[0];
}

/** What she aims at: the nearest enemy up, at its chest, swaying; else 10 m ahead on the floor. */
function targetOf(state: GameState, n: number): Vec3 {
  const nearest = nearestUp(state);
  const feet = state.player.position;

  return nearest
    ? { ...nearest.position, y: nearest.position.y + 0.9 + 0.3 * Math.sin(n / 7) }
    : { x: feet.x, y: 0, z: feet.z - 10 };
}

/** What a scripted player sees of the step about to run. */
interface ScriptView {
  /** The step's number, from 0. */
  n: number;
  state: GameState;
  /** The camera's yaw as the last step left it. */
  yaw: number;
  setup: GameSetup;
}

/** One step of a game played: what it was asked, the game before it, and the step. */
interface Played {
  n: number;
  setup: GameSetup;
  input: GameInput;
  was: GameState;
  step: GameStep;
}

/** A scripted game: what it is played on and by, and what it must have shown to count. */
interface Game {
  name: string;
  steps: number;
  setup: GameSetup;
  /** Steps before the physics engine's world is in, as the page loads it after the game starts. */
  bodiesFrom: number;
  /** Her player, new for each game played: her input from what she sees. */
  script(): (view: ScriptView) => GameInput;
  /** The setup at step `n`, where the game changes it. */
  setupAt?(n: number, setup: GameSetup): GameSetup;
  /** Each thing the game must show, and whether a step shows it. */
  shows: Readonly<Record<string, (played: Played) => boolean>>;
}

/** What a game played came to: its lines, and which of the things it had to show it showed. */
interface Outcome {
  lines: string[];
  shown: Record<string, boolean>;
}

/** An event's kind, to pick the events of one kind out of `GameEvent`. */
interface OfKind<K extends GameEvent['kind']> {
  kind: K;
}

/** The events of `kind` in `events`. */
function ofKind<K extends GameEvent['kind']>(
  events: readonly GameEvent[],
  kind: K,
): Extract<GameEvent, OfKind<K>>[] {
  return events.filter((event): event is Extract<GameEvent, OfKind<K>> => event.kind === kind);
}

/** Whether a sound named `name` was heard in `events`. */
function heardSound(events: readonly GameEvent[], name: string): boolean {
  return ofKind(events, 'sound').some(({ cue }) => cue.name === name);
}

/** Whether an enemy that was not chasing her lost health in the step: it comes looking. */
function hurtUnaware({ was, step }: Played): boolean {
  return step.state.enemies.some(({ id, health }) => {
    const before = was.enemies.find((each) => each.id === id);

    return before !== undefined && before.mood !== 'chase' && health < before.health;
  });
}

/** Whether a rocket turned a dud in the step: it touched something before its fuze armed. */
function turnedDud({ was, step }: Played): boolean {
  return step.state.rockets.flying.some(
    ({ id, dud }) =>
      dud !== null && was.rockets.flying.some((each) => each.id === id && each.dud === null),
  );
}

/** Whether a frag grenade burst in her hand in the step: within reach of where she stood. */
function burstInHand({ was, step }: Played): boolean {
  const feet = was.player.position;

  return ofKind(step.events, 'exploded').some(
    ({ at, weapon }) =>
      weapon === TEST_FRAG_GRENADE.id && Math.hypot(at.x - feet.x, at.z - feet.z) < 1.5,
  );
}

/** The id she has as a shooter and a target, today's `ROCKET.player`. */
const HER = -1;

let rapier: RapierModule;

beforeAll(async () => {
  rapier = await loadPhysics();
});

/** `game` played from its start, every step's line kept, and what it showed. */
function play(game: Game): Outcome {
  const port = createBoxLaserPort();
  let world: PhysicsWorld | null = null;
  let setup = game.setup;
  let state = createGameState(setup);
  let yaw = Math.PI;
  const input = game.script();
  const lines: string[] = [];
  const shown = Object.fromEntries(Object.keys(game.shows).map((name) => [name, false]));
  try {
    for (let n = 0; n < game.steps; n++) {
      setup = game.setupAt?.(n, setup) ?? setup;
      if (n === game.bodiesFrom) {
        world = createPhysicsWorld(rapier, { level: setup.level });
      }
      const asked = input({ n, state, yaw, setup });
      const step = stepGame(state, {
        input: asked,
        dt: STEP,
        setup,
        ports: { laser: port, ...(world ? { bodies: world } : {}) },
      });
      lines.push(lineOf(step));
      const played = { n, setup, input: asked, was: state, step };
      for (const [name, shows] of Object.entries(game.shows)) {
        shown[name] ||= shows(played);
      }
      state = step.state;
      yaw = step.cameraYaw;
    }
  } finally {
    world?.dispose();
  }

  return { lines, shown };
}

/** Where her camera's yaw turns it to look along `toward` from behind her. */
function yawToward(toward: Vec3): number {
  return Math.atan2(-toward.x, -toward.z);
}

/** The point on the floor `metres` ahead of her, as the camera looks. */
function aheadOf(feet: Vec3, yaw: number, metres: number): Vec3 {
  return { x: feet.x - Math.sin(yaw) * metres, y: 0.05, z: feet.z - Math.cos(yaw) * metres };
}

/**
 * A fight she can lose. Her four weapons on keys 1 to 4 (her gun, her launcher, her grenade
 * launcher, her laser), the launcher's fuze arming 5 m out and its backblast hurting, the laser
 * overheating; a Sentinel, a Medic and an Interceptor with her, the Interceptor with a bullet every
 * 8 s, so bolts get through; the runners carry her launcher, the soldiers' rifles a magazine. Each
 * ten seconds she walks, backs up, strafes and jumps twice without firing, for the enemies to fire
 * at her; then her gun in bursts; then she runs up to the nearest enemy and fires her launcher from
 * inside its fuze's 5 m, a dud, then at the floor before her and at the enemy; then her grenade
 * launcher, every other time its first grenade 2 m before her, which throws her, and in time puts
 * her down; then her laser swept, onto a piece at the end. In the second and fifth rounds the
 * enemies patrol, the soldiers stepping and calling out as they go, and stand still for her
 * launcher's turn. She holds her gun's fire then and runs up to the nearest enemy, which is not
 * chasing her: in the second round her dud strikes it, and in the fifth she fires turned away from
 * it, so her backblast does.
 */
const FIGHT: Game = (() => {
  /** The type of the game's first enemy, from seed 3: given her launcher, it fires from the start. */
  const RUNNER = 'enemyType2';
  const SOLDIER = 'enemyType1';
  const launcher = { ...TEST_ARMED_ROCKETS, ...TEST_BACKBLAST_ROCKETS, armDistance: 5 };
  /** The soldiers' footsteps, and a voice every 2 to 5 s they chase her: part 11's cues. */
  const sound = (file: string) => ({ file, volume: 0.5 });
  const soldierSounds = {
    animations: {
      idle: sound(''),
      walk: sound('soldier-walk.wav'),
      run: sound('soldier-run.wav'),
      back: sound('soldier-back.wav'),
      death: sound('soldier-death.wav'),
    },
    behaviours: [
      { file: 'soldier-voice.wav', when: 'chase' as const, min: 2, max: 5, volume: 0.6 },
    ],
  };
  const content: Content = {
    ...TEST_CONTENT,
    enemies: TEST_CONTENT.enemies.map((enemy) =>
      enemy.id === RUNNER
        ? { ...enemy, weapon: TEST_LAUNCHER.id }
        : enemy.id === SOLDIER
          ? { ...enemy, sounds: soldierSounds }
          : enemy,
    ),
    drones: [TEST_DRONE, TEST_MEDIC, TEST_INTERCEPTOR],
    weapons: TEST_CONTENT.weapons.map((each) =>
      each.id === TEST_RIFLE.id
        ? { ...each, magazine: TEST_MAGAZINE }
        : each.id === TEST_LAUNCHER.id
          ? { ...each, launcher }
          : each.id === TEST_LASER.id
            ? TEST_HOT_LASER
            : each,
    ),
  };
  const tuning = defaultTuning(content);
  const setup = gameSetup({
    content,
    level: TEST_LEVEL_DEFINITION.id,
    tuning: {
      ...tuning,
      drones: {
        ...tuning.drones,
        [TEST_INTERCEPTOR.id]: { ...TEST_INTERCEPTOR.tuning, bulletAmmo: 1, bulletRecharge: 8 },
      },
    },
    seed: 3,
    mode: 'fighting',
    loadout: { ...TEST_HER_FOUR, drones: [TEST_DRONE.id, TEST_MEDIC.id, TEST_INTERCEPTOR.id] },
  });

  return {
    name: 'fight',
    steps: 3600,
    setup,
    bodiesFrom: 0,
    // In its second and fifth rounds the enemies patrol, and stand still for her launcher's turn.
    setupAt(n, now) {
      const cycle = n % 600;
      const mode =
        Math.floor(n / 600) % 3 !== 1
          ? 'fighting'
          : cycle >= 240 && cycle < 320
            ? 'frozen'
            : 'patrolling';

      return now.mode === mode ? now : { ...now, mode };
    },
    script:
      () =>
      ({ n, state, yaw }) => {
        const cycle = n % 600;
        const key = cycle < 240 ? 1 : cycle < 320 ? 2 : cycle < 400 ? 3 : 4;
        const feet = state.player.position;
        const nearest = nearestUp(state);
        const toward = nearest ? sub(nearest.position, feet) : null;
        const near = toward ? Math.hypot(toward.x, toward.z) : Infinity;
        // The rounds the enemies patrol, and stand still for her launcher: she holds her gun's
        // fire, runs up to the nearest enemy from the end of her gun's turn, and fires her launcher
        // only from close: at the enemy in the first such round (a dud), turned away from it in the
        // second (her backblast on it).
        const still = Math.floor(n / 600) % 3 === 1;
        const away = still && key === 2 && n >= 2400 && toward !== null && near <= 5;
        // Her launcher's turn begins with her running up to the nearest enemy, the camera on it.
        const closing =
          (still ? cycle >= 180 : key === 2) && cycle < 300 && toward !== null && near > 4;
        const camera =
          closing && toward
            ? yawToward(toward)
            : away && toward
              ? yawToward({ x: -toward.x, y: 0, z: -toward.z })
              : yaw;
        const [piece] = state.fragments.bodies;
        const target =
          key === 4 && cycle >= 540 && piece
            ? piece.position
            : away
              ? aheadOf(feet, camera, 10)
              : key === 2 && cycle === 310 && !still
                ? aheadOf(feet, yaw, 2.5)
                : key === 3 && cycle < 345 && n % 1200 >= 600
                  ? aheadOf(feet, yaw, 2)
                  : targetOf(state, n);
        const pressed =
          key === 2 && cycle % 10 === 0 && (still ? near <= 5 : cycle >= 300 || !closing);

        return {
          intent: {
            forward: cycle < 60 || closing ? 1 : cycle < 80 ? -1 : 0,
            strafe: cycle >= 80 && cycle < 110 ? 1 : 0,
            turn: key === 4 && cycle >= 460 ? (n % 40 < 20 ? 1 : -1) : 0,
            jump: cycle === 30 || cycle === 38,
          },
          cameraYaw: camera,
          trigger: {
            held: cycle >= 180 && (key === 1 ? !still && cycle % 30 < 20 : key !== 2 || pressed),
            pressed,
          },
          pick: key,
          run: closing,
          aim: aimAt(target, cameraOf(feet, camera)),
        };
      },
    shows: {
      herRocket: ({ step }) => step.state.rockets.flying.some(({ by }) => by === HER),
      enemyRocket: ({ step }) => step.state.rockets.flying.some(({ by }) => by >= 0),
      dud: ({ step }) => step.state.rockets.flying.some(({ dud }) => dud !== null),
      // A rocket turned a dud in this step, and an enemy not chasing her was hurt by the blow.
      dudHitUnaware: (played) => turnedDud(played) && hurtUnaware(played),
      voice: ({ step }) => ofKind(step.events, 'file').length > 0,
      herGrenade: ({ step }) => step.state.grenades.flying.some(({ by }) => by === HER),
      backblast: ({ step }) => step.state.backblasts.going.length > 0,
      // A backblast went out in this step, and an enemy not chasing her was hurt.
      backblastUnaware: (played) =>
        played.step.state.backblasts.going.some(({ age }) => age === 0) && hurtUnaware(played),
      stoppedRocket: ({ was, step }) =>
        step.state.interceptions.shown.some(
          ({ age, at }) =>
            age === 0 &&
            was.rockets.flying.some(
              ({ by, position }) => by >= 0 && Math.hypot(at.x - position.x, at.z - position.z) < 2,
            ),
        ),
      boltHurtHer: ({ was, step }) =>
        ofKind(step.events, 'exploded').length === 0 &&
        step.state.vitals.health < was.vitals.health,
      blastHurtHer: ({ was, step }) =>
        ofKind(step.events, 'exploded').length > 0 && step.state.vitals.health < was.vitals.health,
      down: ({ step }) => step.state.vitals.downFor !== null,
      respawned: ({ step }) => ofKind(step.events, 'respawned').length > 0,
      cut: ({ step }) => ofKind(step.events, 'cutDown').length > 0,
      overheated: ({ step }) => heardSound(step.events, 'laserOverheat'),
      enemyDown: ({ step }) => ofKind(step.events, 'enemiesDown').length > 0,
    },
  };
})();

/**
 * Her other weapons, the enemies fighting and patrolling by turns of twelve seconds, the physics
 * engine in from 2 s as the page loads it. Each twelve seconds: an assault rifle (bursts of three,
 * the reload key between; it hits at once, climbs and spreads), a charged rifle that locks on, a
 * grenade launcher charging a salvo, and a frag grenade thrown by hand, cooked. Every other time
 * she holds the grenade too long, by the nearest enemy, standing still for it, so it bursts in her
 * hand. Every weapon takes time to come up; she picks by key and by Q, and runs and walks by
 * turns.
 */
const ARSENAL: Game = (() => {
  const switching = { switch: TEST_SWITCH };
  /** Two bursts a magazine, so the reload key has rounds to put back. */
  const sixRounds = { ...TEST_MAGAZINE, rounds: 6 };
  const weapons = [
    { ...TEST_ASSAULT_RIFLE, ...switching, fire: TEST_BURST_FIRE, magazine: sixRounds },
    { ...TEST_CHARGED_RIFLE, ...switching, charge: { ...TEST_CHARGED_RIFLE.charge!, aimArea: 5 } },
    { ...TEST_SALVO_LAUNCHER, ...switching },
    { ...TEST_FRAG_GRENADE, ...switching, throw: { ...TEST_FRAG_GRENADE.throw!, cook: true } },
  ];
  const content: Content = {
    ...TEST_CONTENT,
    weapons: [
      ...TEST_CONTENT.weapons.filter(({ id }) => id !== TEST_GRENADE_LAUNCHER.id),
      ...weapons,
    ],
  };
  const tuning = defaultTuning(content);
  /** She has no drones here, none to repair her: three times her health, to outlast her salvos. */
  const her = TEST_HER_FOUR.character;
  const setup = gameSetup({
    content,
    level: TEST_LEVEL_DEFINITION.id,
    tuning: {
      ...tuning,
      characters: {
        ...tuning.characters,
        [her]: { ...tuning.characters[her], health: 3 * tuning.characters[her].health },
      },
    },
    seed: 11,
    mode: 'fighting',
    loadout: { ...TEST_HER_FOUR, weapons: weapons.map(({ id }) => id), drones: [] },
  });
  /** Every other turn of the grenade she holds it too long, by the nearest enemy. */
  const tooLong = (n: number) => n % 1440 >= 1080;
  /** The weapon key of step `n`, and the step into that weapon's turn. */
  const turnOf = (n: number) => ({ key: Math.floor((n % 720) / 180) + 1, into: n % 180 });
  /** Whether the trigger is held in step `n`: each weapon's turn begins once it is up. */
  const heldAt = (n: number): boolean => {
    if (n < 0) {
      return false;
    }
    const { key, into } = turnOf(n);
    switch (key) {
      case 1:
        return (
          (into >= 30 && into < 34) || (into >= 60 && into < 85) || (into >= 100 && into < 125)
        );
      case 2:
        return into >= 30 && into % 60 < 45;
      case 3:
        return into >= 30 && into < 120;
      default:
        return into >= 30 && into < (tooLong(n) ? 175 : 90);
    }
  };

  return {
    name: 'arsenal',
    steps: 3600,
    setup,
    bodiesFrom: 120,
    // The enemies fight and patrol by turns: one patrolling comes looking where what hurt it came
    // from. They stand still while she holds the grenade too long, for her to go up to one.
    setupAt(n, now) {
      const mode =
        Math.floor(n / 720) % 2 === 0
          ? 'fighting'
          : tooLong(n) && turnOf(n).key === 4
            ? 'frozen'
            : 'patrolling';

      return now.mode === mode ? now : { ...now, mode };
    },
    script:
      () =>
      ({ n, state, yaw }) => {
        const { key, into } = turnOf(n);
        const held = heldAt(n);
        const before = heldAt(n - 1);
        // Q once a turn of her rifle, in place of its key: to the weapon before, and back.
        const swap = key === 1 && into === 150;
        // Holding the grenade too long, she goes up to the nearest enemy, the camera on it.
        const nearest = nearestUp(state);
        const toward = nearest ? sub(nearest.position, state.player.position) : null;
        const closing =
          key === 4 &&
          tooLong(n) &&
          into >= 30 &&
          toward !== null &&
          Math.hypot(toward.x, toward.z) > 3;
        const camera = closing && toward ? yawToward(toward) : yaw;

        return {
          intent: {
            forward: closing || into < 50 ? 1 : into < 60 ? -1 : 0,
            strafe: into >= 60 && into < 90 ? (key % 2 === 0 ? 1 : -1) : 0,
            turn: into >= 140 && into < 160 ? 1 : 0,
            jump: into === 45,
          },
          cameraYaw: camera,
          trigger: {
            held,
            pressed: held && !before,
            ...(before && !held ? { released: true } : {}),
          },
          pick: swap ? null : (key as 1 | 2 | 3 | 4),
          swap,
          reload: key === 1 && into === 40,
          run: Math.floor(n / 90) % 2 === 0,
          aim: aimAt(targetOf(state, n), cameraOf(state.player.position, camera)),
        };
      },
    shows: {
      switching: ({ step }) => step.state.switching !== null,
      swapped: ({ input, was, step }) => input.swap === true && step.state.armed !== was.armed,
      reloadKey: ({ input, step }) => input.reload === true && heardSound(step.events, 'reload'),
      rifleFired: ({ step }) => ofKind(step.events, 'playerFired').length > 0,
      lockedOn: ({ step }) => (step.state.charging?.locked ?? null) !== null,
      chargedShot: ({ step }) => heardSound(step.events, 'chargedShot'),
      salvo: ({ step }) => step.state.salvo.phase === 'firing',
      thrown: ({ step }) => heardSound(step.events, 'grenadeThrow'),
      burstInHand,
      // One that burst in her hand hurt an enemy not chasing her.
      burstByUnaware: (played) => burstInHand(played) && hurtUnaware(played),
      hurt: ({ was, step }) => step.state.vitals.health < was.vitals.health,
      ran: ({ input }) => input.run === true,
    },
  };
})();

/**
 * The workbench's benchmark on the fixtures: its bot (`lib/benchBot.ts`) through the five stages of
 * a full run, untouchable, her four weapons, the enemies patrolling or fighting as each stage says.
 */
const BOT: Game = (() => {
  const setup = gameSetup({
    content: TEST_CONTENT,
    level: TEST_LEVEL_DEFINITION.id,
    tuning: defaultTuning(TEST_CONTENT),
    seed: 7,
    mode: 'patrolling',
    untouchable: true,
    loadout: TEST_HER_FOUR,
  });
  const plan = benchPlan();
  const places = routePlaces(setup.world.grid, setup.level.halfExtent);
  const route = routeRound(setup.world.grid, {
    from: setup.level.spawn,
    places,
    first: nearestPlace(places, setup.level.spawn),
  });
  const script = { plan, route, lens: TEST_CAMERA, delay: 0 };

  return {
    name: 'bot',
    steps: plan.steps,
    setup,
    bodiesFrom: 0,
    setupAt(n, now) {
      const { mode } = stageAt(plan, n);

      return now.mode === mode ? now : { ...now, mode };
    },
    script() {
      let memory = startBot(TEST_CAMERA, createGameState(setup).player.facing);

      return ({ n, state, setup: now }) => {
        const turn = botStep(memory, { step: n, state, setup: now, script });
        const input = botInput({
          before: memory,
          decision: turn.decision,
          feet: state.player.position,
          lens: TEST_CAMERA,
          side: inHand(now.carried, state.armed).hold.side,
        });
        memory = turn.memory;

        return input;
      };
    },
    shows: {
      rockets: ({ step }) => step.state.rockets.flying.some(({ by }) => by === HER),
      grenades: ({ step }) => step.state.grenades.flying.some(({ by }) => by === HER),
      fired: ({ step }) => ofKind(step.events, 'playerFired').length > 0,
      cut: ({ step }) => ofKind(step.events, 'cutDown').length > 0,
      exploded: ({ step }) => ofKind(step.events, 'exploded').length > 0,
      patrolled: ({ input, was }) => input.intent.forward !== 0 && was.enemies.length > 0,
    },
  };
})();

/** Whether one of hers is planted on `kind`: the level, or an enemy. */
function hersOn(planted: GameState['planted'], kind: 'level' | 'enemy'): boolean {
  return planted.flying.some(({ by, on }) => by === HER && on.kind === kind);
}

/** The charges of hers that burst in the step. */
function hersBurst({ step }: Played): boolean {
  return ofKind(step.events, 'exploded').some(({ weapon }) => weapon === TEST_C4.id);
}

/**
 * Her charges: the C4 on key 1 and her gun on 2, two planted at once at most, no drones, the
 * enemies fighting. Each ten seconds she asks for one at the sky first, which is refused; then she
 * runs up to the nearest enemy and plants one on it, and once she has another in her hand, one on
 * the floor before her; then she backs off while they arm. Every other round she sets both off
 * with F; in the others she fells the enemy carrying one with her gun, which takes its charge away
 * with no burst, and then sets off the floor's. With no drones to shield her, the enemies put her
 * down in time with charges out, and every one of hers bursts.
 */
const SAPPER: Game = (() => {
  const content = TEST_SAPPER_CONTENT;
  const setup = gameSetup({
    content,
    level: TEST_LEVEL_DEFINITION.id,
    tuning: defaultTuning(content),
    seed: 5,
    mode: 'fighting',
    loadout: { character: TEST_SAPPER.id, weapons: [TEST_C4.id, TEST_GUN.id], drones: [] },
  });
  /** Steps she holds the trigger, planting one. */
  const HOLD = 8;

  type Phase = 'sky' | 'close' | 'onEnemy' | 'onFloor' | 'back' | 'gun' | 'done';

  return {
    name: 'sapper',
    steps: 3600,
    setup,
    bodiesFrom: 0,
    script() {
      let phase: Phase = 'done';
      let since = 0;
      /** The enemy she planted one on, this round. */
      let carrier: number | null = null;

      return ({ n, state, yaw }) => {
        const cycle = n % 600;
        const go = (next: Phase) => {
          phase = next;
          since = n;
        };
        const feet = state.player.position;
        const nearest = nearestUp(state);
        const toward = nearest ? sub(nearest.position, feet) : null;
        const near = toward ? Math.hypot(toward.x, toward.z) : Infinity;
        const carrying = state.enemies.find(({ id }) => id === carrier);
        if (cycle === 0) {
          go('sky');
          carrier = null;
        } else if (phase === 'sky' && n - since > HOLD + 4) {
          go('close');
        } else if (phase === 'close' && nearest && near <= 2.2) {
          carrier = nearest.id;
          go('onEnemy');
        } else if (phase === 'close' && cycle >= 300) {
          go('onFloor');
        } else if (phase === 'onEnemy' && n - since > 40) {
          go('onFloor');
        } else if (phase === 'onFloor' && n - since > HOLD + 2) {
          go('back');
        } else if (phase === 'back' && n - since > 60) {
          go(Math.floor(n / 600) % 2 === 0 || !carrying ? 'done' : 'gun');
        } else if (
          phase === 'gun' &&
          (carrying === undefined || carrying.downFor !== null || cycle >= 560)
        ) {
          go('done');
        }
        const into = n - since;
        const planting = phase === 'sky' || phase === 'onEnemy' || phase === 'onFloor';
        const closing = phase === 'close' && toward !== null;
        const camera = closing && toward ? yawToward(toward) : yaw;
        const chest = (at: Vec3) => ({ ...at, y: at.y + 0.9 });
        const target =
          phase === 'sky'
            ? { x: feet.x, y: feet.y + 60, z: feet.z - 5 }
            : phase === 'onEnemy' && carrying
              ? chest(carrying.position)
              : phase === 'onFloor'
                ? aheadOf(feet, camera, 2)
                : phase === 'gun' && carrying
                  ? chest(carrying.position)
                  : targetOf(state, n);
        const held = planting ? into < HOLD : phase === 'gun' && into % 20 < 12;

        return {
          intent: {
            forward: closing ? 1 : phase === 'back' ? -1 : 0,
            strafe: phase === 'done' ? (n % 120 < 60 ? 1 : -1) : 0,
            turn: 0,
            jump: false,
          },
          cameraYaw: camera,
          trigger: {
            held,
            pressed: held && (planting ? into === 0 : into % 20 === 0),
            ...(planting && into === HOLD ? { released: true } : {}),
          },
          pick: phase === 'gun' ? 2 : 1,
          detonate: phase === 'done' && into === 0,
          run: closing || phase === 'back',
          aim: aimAt(target, cameraOf(feet, camera)),
        };
      };
    },
    shows: {
      refused: ({ step }) => heardSound(step.events, 'plantRefused'),
      planted: ({ step }) => heardSound(step.events, 'plant'),
      armed: ({ step }) => heardSound(step.events, 'plantArmed'),
      onLevel: ({ step }) => hersOn(step.state.planted, 'level'),
      onEnemy: ({ step }) => hersOn(step.state.planted, 'enemy'),
      // One on an enemy moved with it, in a step.
      carried: ({ was, step }) =>
        step.state.planted.flying.some(
          ({ id, on, position }) =>
            on.kind === 'enemy' &&
            was.planted.flying.some(
              (each) =>
                each.id === id &&
                (each.position.x !== position.x || each.position.z !== position.z),
            ),
        ),
      setOff: (played) => played.input.detonate === true && hersBurst(played),
      // An enemy carrying one went down in a step none of hers burst in: it went, unburst.
      carrierFelled: (played) =>
        !hersBurst(played) &&
        played.was.planted.flying.some(
          ({ id, on }) =>
            on.kind === 'enemy' &&
            played.step.state.enemies.some(
              (enemy) => enemy.id === on.enemy && enemy.downFor !== null,
            ) &&
            !played.step.state.planted.flying.some((each) => each.id === id),
        ),
      // She was down as the step began, with charges of hers out, and they burst in it.
      downWithCharges: (played) =>
        played.was.vitals.downFor !== null &&
        played.was.planted.flying.some(({ by }) => by === HER) &&
        hersBurst(played),
      gun: ({ step }) => ofKind(step.events, 'playerFired').length > 0,
    },
  };
})();

const GAMES: readonly Game[] = [FIGHT, ARSENAL, BOT, SAPPER];

describe('the step, as recorded', () => {
  const written = new Map<string, string[]>();
  const record = RECORDING ? new Map<string, string[]>() : readRecord();

  afterAll(() => {
    if (RECORDING && written.size === GAMES.length) {
      writeFileSync(RECORD, writeRecord(written));
    }
  });

  for (const game of GAMES) {
    it(
      `plays "${game.name}" again to the last digit, every state and every event`,
      () => {
        const { lines, shown } = play(game);

        expect(shown).toEqual(
          Object.fromEntries(Object.keys(game.shows).map((name) => [name, true])),
        );
        if (RECORDING) {
          written.set(game.name, lines);

          return;
        }
        expect(lines).toHaveLength(game.steps);
        expect(partingOf(record.get(game.name) ?? [], lines)).toBeNull();
      },
      TIMEOUT,
    );
  }
});
