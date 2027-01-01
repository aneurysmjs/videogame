import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import {
  createPhysicsWorld,
  loadPhysics,
  type PhysicsWorld,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import type { BodiesPort, RodSpec, Touch } from '@/modules/game/lib/bodies';
import { characterTuningOf } from '@/modules/game/lib/character';
import { START_CLOCK, STEP, tick } from '@/modules/game/lib/clock';
import {
  type Content,
  defaultTuning,
  type LevelDefinition,
  type Loadout,
  type CharacterDefinition,
  type WeaponDefinition,
} from '@/modules/game/lib/content';
import { droneKindsOf } from '@/modules/game/lib/droneKinds';
import { type Drone, FULL_AMMO, squadRepair } from '@/modules/game/lib/drones';
import { type Enemy, ENEMY, enemyBox, offItsFeet } from '@/modules/game/lib/enemies';
import { EXPLOSION } from '@/modules/game/lib/explosions';
import { intervalOf } from '@/modules/game/lib/fire';
import {
  TEST_ASSAULT_RIFLE,
  TEST_BURST_FIRE,
  TEST_BURST_RIFLE,
  TEST_CAMERA,
  TEST_CHARGE,
  TEST_CHARGED_RIFLE,
  TEST_CONTENT,
  TEST_DRONE,
  TEST_DRONE_GUN,
  TEST_GRENADE_FIRE,
  TEST_GUN,
  TEST_GUN_FIRE,
  TEST_GRENADE_LAUNCHER,
  TEST_GRENADES,
  TEST_HANDLING,
  TEST_HEAVY_SWITCH,
  TEST_HANDLING_GUN,
  TEST_HEAT,
  TEST_HITSCAN,
  TEST_HITSCAN_GUN,
  TEST_HOT_LASER,
  TEST_LASER,
  TEST_LASER_FIRE,
  TEST_RIFLE,
  TEST_ARMED_ROCKETS,
  TEST_BACKBLAST_ROCKETS,
  TEST_LAUNCHER,
  TEST_LEVEL_DEFINITION,
  TEST_MAGAZINE,
  TEST_INTERCEPTOR,
  TEST_INTERCEPTOR_CONTENT,
  TEST_MEDIC,
  TEST_MEDIC_CONTENT,
  TEST_ONE_ROUND,
  TEST_RECOIL,
  TEST_RESERVE,
  TEST_ROCKET_FIRE,
  TEST_ROCKETS,
  TEST_ROSTER,
  TEST_SALVO,
  TEST_SALVO_LAUNCHER,
  TEST_SCOPE,
  TEST_SCOPED_GUN,
  TEST_SWITCH,
  TEST_HER_FOUR,
  TEST_SWITCHING_CONTENT,
  TEST_TUNING,
  TEST_WIELDERS,
} from '@/modules/game/lib/fixtures';
import {
  addFragments,
  FRAGMENTS,
  type FragmentSpec,
  lasting,
  NO_FRAGMENTS,
} from '@/modules/game/lib/fragments';
import { type GameStep, stepGame } from '@/modules/game/lib/game';
import {
  arcAhead,
  grenadeSettingsOf,
  launchGrenade,
  NO_GRENADES,
} from '@/modules/game/lib/grenades';
import { type HandlingTuning, turnAim } from '@/modules/game/lib/handling';
import { onKey, switchPhaseOf } from '@/modules/game/lib/inventory';
import {
  INITIAL_KEYBOARD,
  type KeyPress,
  keyDown,
  keyUp,
  readIntent,
  readReloadKey,
  readWeaponKey,
} from '@/modules/game/lib/keyboard';
import { LASER } from '@/modules/game/lib/laser';
import { at, type Block, type Vec3 } from '@/modules/game/lib/level';
import { defaultCharacter, defaultLoadout } from '@/modules/game/lib/loadout';
import type { Magazine } from '@/modules/game/lib/magazine';
import {
  buttonDown,
  buttonUp,
  initialMouse,
  type MouseState,
  readTrigger,
} from '@/modules/game/lib/mouse';
import { PLAYER_SIZE } from '@/modules/game/lib/physics';
import type { RecoilTuning } from '@/modules/game/lib/recoil';
import {
  fireRocket,
  launcherSettingsOf,
  NO_ROCKETS,
  ROCKET,
  rocketBody,
} from '@/modules/game/lib/rockets';
import { NO_SALVO, type SalvoTuning } from '@/modules/game/lib/salvo';
import { playerId } from '@/modules/game/lib/seats';
import {
  aimPoint,
  EMPTY_FLIGHT,
  type Impact,
  launch,
  muzzleFor,
  type Projectile,
  type Tracer,
  type Trigger,
} from '@/modules/game/lib/shooting';
import { CLATTER, LOOP_NAMES, SIZZLE } from '@/modules/game/lib/sound';
import type { GameEvent } from '@/modules/game/lib/step/events';
import type { AimRay, GameInput } from '@/modules/game/lib/step/input';
import {
  aimAreaOf,
  aimSpeedOf,
  aimTurnOf,
  chargeOf,
  herHeats,
  herMagazines,
  reloadingInHand,
  scopeOf,
  crosshairPoint,
  spreadOf,
} from '@/modules/game/lib/step/readouts';
import {
  type GameSetup,
  gameSetup,
  resquadSetup,
  retuneSetup,
  squadOf,
} from '@/modules/game/lib/step/setup';
import {
  createGameState,
  type GameState,
  resquadGame,
  retuneGame,
} from '@/modules/game/lib/step/state';
import { projectilesOf } from '@/modules/game/lib/step/tables';
import { distanceToLine } from '@/modules/game/lib/tactics';
import {
  type BoxLaserPort,
  createBoxLaserPort,
  type PieceAdded,
  type PortCall,
} from '@/modules/game/lib/testLaserPort';
import type { Tuning } from '@/modules/game/lib/tuning';
import { add, dot, rotate, sub, unit, UNTURNED, ZERO } from '@/modules/game/lib/vec3';
import { freshVitals, isAlive, VITALS } from '@/modules/game/lib/vitals';
import type { WeaponTuning } from '@/modules/game/lib/weapon';
import { READY_WEAPON, weaponStateOf } from '@/modules/game/lib/weaponState';

/** The fixtures' content as tuned by its own definitions (the brute included). */
const TUNING = defaultTuning(TEST_CONTENT);
/** Her as she starts and comes back, with all her health: hers in the fixtures. */
const FRESH = freshVitals(TEST_TUNING.characters['test-player'].health);

/** Weapon `id`'s magazine as the game keeps it: `null` while it is full and untouched. */
function magazineIn(state: GameState, id: string): Magazine | null {
  return weaponStateOf(state.weapons, id).magazine;
}

/** Seconds before her weapon `id` may fire again. */
function cooldownIn(state: GameState, id: string): number {
  return weaponStateOf(state.weapons, id).cooldown;
}

/** Her shots, every gun's together: those in flight, the impacts, the tracers. */
interface AllShots {
  projectiles: Projectile[];
  impacts: Impact[];
  tracers: Tracer[];
}

/** Every gun's shots of hers in `state`, together, in the order of her keys. */
function allShots({ shots }: Pick<GameState, 'shots'>): AllShots {
  const flights = Object.values(shots);

  return {
    projectiles: flights.flatMap(({ projectiles }) => projectiles),
    impacts: flights.flatMap(({ impacts }) => impacts),
    tracers: flights.flatMap(({ tracers }) => tracers),
  };
}

/** `state` with every tracer of hers taken away. */
function withoutTracers(state: GameState): GameState {
  const shots = Object.entries(state.shots).map(([id, flight]) => [id, { ...flight, tracers: [] }]);

  return { ...state, shots: Object.fromEntries(shots) };
}

/** Her definition with `id` her gun, on key 1, in place of `TEST_GUN`: in her arsenal and loadout. */
function armedWith(player: CharacterDefinition, id: string): CharacterDefinition {
  const swap = (ids: readonly string[]) => ids.map((each) => (each === TEST_GUN.id ? id : each));

  return {
    ...player,
    arsenal: swap(player.arsenal),
    loadout: { ...player.loadout, weapons: swap(player.loadout.weapons) },
  };
}

/**
 * `content` with her carrying `weapons`, on her keys in that order, and no drones: her loadout,
 * and her arsenal, which the step's tests play whole (`everyWeaponOf`) unless they say what she
 * carries.
 */
function carrying(content: Content, weapons: string[]): Content {
  return {
    ...content,
    characters: content.characters.map((each) => ({
      ...each,
      arsenal: weapons,
      loadout: { weapons, drones: [] },
    })),
  };
}

/**
 * Her whole arsenal on her keys in its order: what the step's tests play her with (her four on
 * keys 1 to 4 in the fixtures, `TEST_HER_FOUR`), not her own loadout of two. No drones fly: in the
 * tests of one step's order, nothing but her and the enemy acts.
 */
function everyWeaponOf({ characters: [player] }: Pick<Content, 'characters'>): Loadout {
  return { character: player.id, weapons: player.arsenal, drones: [] };
}

/** The first character's own loadout, with no drones: nothing but her and the enemies acts. */
function ownAlone(content: Pick<Content, 'characters'>): Loadout {
  return { ...defaultLoadout(defaultCharacter(content)), drones: [] };
}

/** Her own drones: four of the test drone, as many as her slots. */
const HER_DRONES = TEST_CONTENT.characters[0].loadout.drones;

/** Where the camera is, in the tests of one step: behind her at the spawn, a little up. */
const CAMERA: Vec3 = { x: 0, y: 2, z: 9 };

/** A ray from the camera through `point`. */
function aimAt(point: Vec3, from: Vec3 = CAMERA): AimRay {
  return { origin: from, direction: unit(sub(point, from)) ?? { x: 0, y: 0, z: -1 }, near: 3 };
}

/** Nothing asked: she stands, looking the way she faces at the spawn (−z). */
const IDLE: GameInput = {
  intent: { forward: 0, strafe: 0, turn: 0, jump: false },
  cameraYaw: Math.PI,
  trigger: { held: false, pressed: false },
  aim: aimAt(at(0, -10)),
};

/** Her laser taken up (key 4) and its trigger held: the beam on, for as long as it is held. */
const LASING: Pick<GameInput, 'pick' | 'trigger'> = {
  pick: 4,
  trigger: { held: true, pressed: false },
};

interface OpenGameParams {
  /** The one enemy's patrol: it appears at the first point, facing the second. */
  patrol: Vec3[];
  /** Other enemies' patrols, if there are more. */
  others?: Vec3[][];
  mode?: GameSetup['mode'];
  /** The game's tuning: the fixtures' unless given. */
  tuning?: Tuning;
  /** What it is made of: the fixtures' unless given. */
  content?: Content;
  /** What its enemies and rolls are rolled from: 1 unless given. */
  seed?: number;
  /** The drones that fly with her, unless `loadout` is given: none unless given. */
  drones?: readonly string[];
  /**
   * Who plays, with what: the first character's whole arsenal unless given (`everyWeaponOf`), and
   * `drones`.
   */
  loadout?: Loadout;
}

/**
 * A game on an open floor, the spawn at (0, 6), with one soldier on `patrol` and no drones unless
 * given, her whole arsenal on her keys (`everyWeaponOf`).
 */
function openGame({
  patrol,
  others = [],
  mode,
  tuning = TUNING,
  content = TEST_CONTENT,
  seed = 1,
  drones = [],
  loadout = { ...everyWeaponOf(content), drones },
}: OpenGameParams): GameSetup {
  const level: LevelDefinition = {
    ...TEST_LEVEL_DEFINITION,
    id: 'open',
    blocks: [],
    enemies: [patrol, ...others].map((each) => ({ patrol: each })),
    enemyTypes: ['enemyType1'],
  };

  return gameSetup({
    content: { ...content, levels: [level] },
    level: 'open',
    tuning,
    seed,
    mode,
    loadout,
  });
}

interface ScriptParams {
  /** The step's number, from 0. */
  n: number;
  state: GameState;
  /** The camera's yaw as the last step left it. */
  yaw: number;
}

/**
 * The player of a scripted game: she walks, backs up, strafes, jumps and turns, fires in bursts,
 * and takes up her laser (key 4) to sweep it, her gun (key 1) again after, aimed from behind her
 * at the nearest enemy up (or, now and then, at a piece of one). The same state gives the same
 * input, so a game replays.
 */
function scripted({ n, state, yaw }: ScriptParams): GameInput {
  const feet = state.player.position;
  const away = (point: Vec3) => Math.hypot(point.x - feet.x, point.z - feet.z);
  const [nearest] = state.enemies
    .filter((enemy) => enemy.downFor === null)
    .sort((a, b) => away(a.position) - away(b.position));
  const [piece] = state.fragments.bodies;
  const during = (from: number, to: number) => n >= from && n < to;
  const cycle = n % 1200;
  const lasing =
    (cycle >= 180 && cycle < 420) || during(600, 660) || (cycle >= 1000 && cycle < 1150);
  const onPiece = cycle >= 1000 && cycle < 1150 && piece;
  const target = onPiece
    ? piece.position
    : nearest
      ? { ...nearest.position, y: nearest.position.y + 0.9 + 0.3 * Math.sin(n / 7) }
      : { x: feet.x, y: 0, z: feet.z - 10 };
  const camera = { x: feet.x + Math.sin(yaw) * 3, y: feet.y + 2.2, z: feet.z + Math.cos(yaw) * 3 };
  const wobble = n % 40 < 20 ? 1 : -1;

  return {
    intent: {
      forward: during(0, 90) || during(700, 760) ? 1 : during(90, 110) ? -1 : 0,
      strafe: during(110, 140) ? 1 : 0,
      turn: (cycle >= 330 && cycle < 400) || onPiece ? wobble : during(140, 160) ? -1 : 0,
      jump: n === 30 || n === 31 || n === 720,
    },
    cameraYaw: yaw,
    trigger: {
      held: during(20, 110) || during(760, 820) || lasing,
      pressed: n === 15 || n === 761,
    },
    pick: lasing ? 4 : 1,
    aim: aimAt(target, camera),
  };
}

/** A game played: how it ended, what every step caused, and what the laser asked of the port. */
interface Played {
  state: GameState;
  events: GameEvent[][];
  calls: PortCall[];
  added: PieceAdded[];
}

interface PlayParams {
  seed: number;
  steps: number;
}

/**
 * A game on the fixtures' level, `steps` long, played by `scripted` with her four weapons
 * (`TEST_HER_FOUR`), with no WebGL anywhere.
 */
function play({ seed, steps }: PlayParams): Played {
  const setup = gameSetup({
    content: TEST_CONTENT,
    level: 'test-level',
    tuning: TUNING,
    seed,
    loadout: TEST_HER_FOUR,
  });
  const port = createBoxLaserPort();
  const events: GameEvent[][] = [];
  let state = createGameState(setup);
  let yaw = Math.PI;

  for (let n = 0; n < steps; n++) {
    const input = scripted({ n, state, yaw });
    const stepped = stepGame(state, { input, dt: STEP, setup, ports: { laser: port } });
    state = stepped.state;
    yaw = stepped.cameraYaw;
    events.push(stepped.events);
  }

  return { state, events, calls: port.calls, added: port.added };
}

/** An event's kind, to pick the events of one kind out of `GameEvent`. */
interface OfKind<K extends GameEvent['kind']> {
  kind: K;
}

/** Every event of `kind` in a game, in order. */
function eventsOf<K extends GameEvent['kind']>(
  events: readonly GameEvent[][],
  kind: K,
): Extract<GameEvent, OfKind<K>>[] {
  return events.flat().filter((event): event is Extract<GameEvent, OfKind<K>> => {
    return event.kind === kind;
  });
}

describe('a whole game, replayed', () => {
  const STEPS = 1500;
  let first: Played;

  beforeAll(() => {
    first = play({ seed: 7, steps: STEPS });
  });

  it('is the same game every time from the same input and seed', () => {
    const again = play({ seed: 7, steps: STEPS });

    expect(JSON.stringify(again.state)).toBe(JSON.stringify(first.state));
    expect(again.events).toEqual(first.events);
    expect(again.calls).toEqual(first.calls);
    expect(again.added).toEqual(first.added);
  });

  it('is a game: she fires, enemies fire back, go down and are cut up', () => {
    expect(eventsOf(first.events, 'playerFired').length).toBeGreaterThan(0);
    expect(eventsOf(first.events, 'enemyFired').length).toBeGreaterThan(0);
    expect(first.state.enemiesDown).toBeGreaterThan(0);
    expect(first.added.length).toBeGreaterThan(0);
    expect(eventsOf(first.events, 'health').length).toBeGreaterThan(0);
  });

  it('is another game with another seed', () => {
    const other = play({ seed: 8, steps: STEPS });

    expect(JSON.stringify(other.state)).not.toBe(JSON.stringify(first.state));
  });

  it("says the laser's loops every step, each sounding only while the beam is on", () => {
    for (const name of LOOP_NAMES) {
      const loops = first.events.map((step) =>
        step.filter((event) => event.kind === 'loop' && event.name === name),
      );

      expect(loops.every((step) => step.length === 1)).toBe(true);
      expect(loops.some(([loop]) => loop.kind === 'loop' && loop.tone !== null)).toBe(true);
      expect(loops.some(([loop]) => loop.kind === 'loop' && loop.tone === null)).toBe(true);
    }
  });

  it('hears the pieces land, a few a second at most, and the beam sizzle where it lands (R6)', () => {
    const clanks = first.events.map(
      (step) => step.filter((event) => event.kind === 'sound' && event.cue.name === 'clank').length,
    );
    const second = Math.round(1 / STEP);

    expect(clanks.reduce((sum, count) => sum + count, 0)).toBeGreaterThan(0);
    for (let from = 0; from + second <= clanks.length; from++) {
      const heard = clanks.slice(from, from + second).reduce((sum, count) => sum + count, 0);
      expect(heard).toBeLessThanOrEqual(CLATTER.together + CLATTER.rate);
    }
    // Off, on a block or the floor, and cutting into something.
    const sizzles = first.events.flatMap((step) =>
      step.flatMap((event) =>
        event.kind === 'loop' && event.name === 'laserSizzle' ? [event.tone?.volume ?? 0] : [],
      ),
    );
    expect(new Set(sizzles)).toEqual(new Set([0, SIZZLE.surface, SIZZLE.cutting]));
  });

  it('says when her laser cuts an enemy down, and at no other kill (R7)', () => {
    const beats = first.events.filter((step) => step.some((event) => event.kind === 'cutDown'));
    const kills = first.events.filter((step) => step.some((event) => event.kind === 'enemiesDown'));

    expect(beats.length).toBeGreaterThan(0);
    // Each in a step where an enemy went down to a cut, never to a shot alone.
    for (const step of beats) {
      expect(step.filter((event) => event.kind === 'cutDown')).toHaveLength(1);
      expect(eventsOf([step], 'sound').map(({ cue }) => cue.name)).toContain('laserCut');
    }
    expect(kills.length).toBeGreaterThan(beats.length);
  });

  it('reports her health in whole points, only when they change', () => {
    const reported = eventsOf(first.events, 'health').map(({ health }) => health);

    expect(reported.every(Number.isInteger)).toBe(true);
    expect(reported.every((health, index) => health !== (reported[index - 1] ?? 100))).toBe(true);
  });
});

describe('the order of a step, by its effects', () => {
  it('moves the enemies before the player: they see her where the step found her', () => {
    // A soldier 8 m in front of her, facing her; she is running at it.
    const setup = openGame({ patrol: [at(0, -2), at(0, 4)] });
    const start = createGameState(setup);
    const running: GameState = {
      ...start,
      player: { ...start.player, velocity: { x: 0, y: 0, z: -6 } },
    };
    const input: GameInput = { ...IDLE, intent: { ...IDLE.intent, forward: 1 } };

    const { state } = stepGame(running, { input, dt: STEP, setup, ports: { laser: port() } });
    const [enemy] = state.enemies;

    expect(enemy.mood).toBe('chase');
    expect(state.player.position.z).toBeLessThan(running.player.position.z - 0.05);
    expect(enemy.lastSeen).toEqual(running.player.position);
  });

  it('lets the enemies hear a noise made in one step in the next', () => {
    // A soldier 10 m off with its back to her: too far to hear her move, near enough to hear a shot.
    const setup = openGame({ patrol: [at(0, -4), at(0, -8)] });
    const firing: GameInput = {
      ...IDLE,
      trigger: { held: false, pressed: true },
      // To her right, away from the soldier.
      aim: aimAt({ x: 8, y: 1, z: 6 }),
    };

    const fired = stepGame(createGameState(setup), {
      input: firing,
      dt: STEP,
      setup,
      ports: { laser: port() },
    });

    expect(fired.events).toContainEqual({ kind: 'playerFired', recoil: null });
    expect(fired.state.noises).toEqual([{ kind: 'gunfire', at: fired.state.player.position }]);
    expect(fired.state.enemies[0].mood).toBe('patrol');

    const heard = stepGame(fired.state, { input: IDLE, dt: STEP, setup, ports: { laser: port() } });

    // It heard: it turns to where the shot came from (and sees her there).
    expect(heard.state.enemies[0].mood).not.toBe('patrol');
    expect(heard.state.enemies[0].lastSeen).toEqual(fired.state.player.position);
    expect(heard.state.noises).toEqual([]);
  });

  it('makes a cut at once, so the rest of the step’s beam meets the pieces', () => {
    // A soldier standing still 6 m in front of her; the beam on its left, then swept to its right.
    const setup = openGame({ patrol: [at(0, 0), at(0, -4)], mode: 'frozen' });
    const lasing: GameInput = {
      ...IDLE,
      ...LASING,
      aim: aimAt({ x: -1.5, y: 1, z: 0 }),
    };
    const left = stepGame(createGameState(setup), {
      input: lasing,
      dt: STEP,
      setup,
      ports: { laser: port() },
    });
    const sweeping = port();

    const swept = stepGame(left.state, {
      input: { ...lasing, aim: aimAt({ x: 1.5, y: 1, z: 0 }) },
      dt: STEP,
      setup,
      ports: { laser: sweeping },
    });
    const slice = sweeping.calls.findIndex(
      (call) => call.kind === 'slice' && call.targets.includes('enemy 0'),
    );
    const after = sweeping.calls.slice(slice + 1);
    const pieces = sweeping.added.map(({ id }) => `fragment ${id}`);

    expect(left.state.enemies[0].downFor).toBeNull();
    expect(slice).toBeGreaterThan(0);
    expect(pieces).toHaveLength(2);
    expect(after.length).toBeGreaterThan(0);
    for (const call of after) {
      expect(call.kind).toBe('meet');
      expect(call.targets).not.toContain('enemy 0');
      expect(call.targets).toEqual(expect.arrayContaining(pieces));
    }
    expect(swept.state.enemies[0].sliced).toBe(true);
    expect(swept.state.fragments.bodies).toHaveLength(2);
    expect(swept.events).toContainEqual({ kind: 'enemiesDown', total: 1 });
  });

  it('puts a body under every piece a cut leaves, and a crumb burns away, cut no more', () => {
    const setup = openGame({ patrol: [at(0, 0), at(0, -4)], mode: 'frozen' });
    const lasing: GameInput = {
      ...IDLE,
      ...LASING,
      aim: aimAt({ x: -1.5, y: 1, z: 0 }),
    };
    const left = stepGame(createGameState(setup), {
      input: lasing,
      dt: STEP,
      setup,
      ports: { laser: port() },
    });
    // The boxes' two pieces, and a crumb of the lower one: three lumps.
    const boxes = port();
    const crumbling: BoxLaserPort = {
      ...boxes,
      slice(solid, cut) {
        const sliced = boxes.slice(solid, cut);
        const crumb = sliced && {
          ...sliced.pieces[1],
          shape: { ...sliced.pieces[1].shape, volume: FRAGMENTS.minVolume / 2 },
          crumb: true,
        };

        return sliced && crumb && { ...sliced, pieces: [...sliced.pieces, crumb] };
      },
    };

    const swept = stepGame(left.state, {
      input: { ...lasing, aim: aimAt({ x: 1.5, y: 1, z: 0 }) },
      dt: STEP,
      setup,
      ports: { laser: crumbling },
    });
    const [crumbId] = boxes.added.slice(-1).map(({ id }) => id);
    const bodies = swept.state.fragments.bodies;
    const slice = boxes.calls.findIndex((call) => call.kind === 'slice');

    expect(boxes.added).toHaveLength(3);
    expect(bodies).toHaveLength(3);
    expect(bodies.map(lasting)).toEqual([true, true, false]);
    for (const call of boxes.calls.slice(slice + 1)) {
      expect(call.targets).not.toContain(`fragment ${crumbId}`);
    }
  });
});

describe('the laser, a cut a step (phase 6)', () => {
  it('makes the cuts of a sweep across three a step apart, the laser let go or not', () => {
    // Three soldiers side by side 6 m in front of her, still; one sweep across them all.
    const setup = openGame({
      patrol: [at(-1.5, 0), at(-1.5, -4)],
      others: [
        [at(0, 0), at(0, -4)],
        [at(1.5, 0), at(1.5, -4)],
      ],
      mode: 'frozen',
    });
    const lasing: GameInput = {
      ...IDLE,
      ...LASING,
      aim: aimAt({ x: -3, y: 1, z: 0 }),
    };
    let { state } = stepGame(createGameState(setup), {
      input: lasing,
      dt: STEP,
      setup,
      ports: { laser: port() },
    });
    const sliced: number[][] = [];
    const queued: number[] = [];
    const laserPort = port();

    // The sweep, then the button let go: what is left is cut all the same.
    for (const input of [{ ...lasing, aim: aimAt({ x: 3, y: 1, z: 0 }) }, IDLE, IDLE, IDLE]) {
      ({ state } = stepGame(state, { input, dt: STEP, setup, ports: { laser: laserPort } }));
      sliced.push(state.enemies.filter((enemy) => enemy.sliced).map(({ id }) => id));
      queued.push(state.laser.queued.length);
    }

    expect(sliced.map((ids) => ids.length)).toEqual([1, 2, 3, 3]);
    expect(queued).toEqual([2, 1, 0, 0]);
    expect(laserPort.calls.filter(({ kind }) => kind === 'slice')).toHaveLength(3);
  });

  it('burns through a soldier it is held still on once its burn time is out, and through no floor', () => {
    // A soldier standing still 6 m in front of her.
    const setup = openGame({ patrol: [at(0, 0), at(0, -4)], mode: 'frozen' });
    const [standing] = createGameState(setup).enemies;

    /** 30 steps of the beam held still on `point`: each state, and what was asked of the port. */
    function holdOn(point: Vec3) {
      const laserPort = port();
      const states: GameState[] = [];
      let state = createGameState(setup);

      for (let n = 0; n < 30; n++) {
        const input = { ...IDLE, ...LASING, aim: aimAt(point) };
        ({ state } = stepGame(state, { input, dt: STEP, setup, ports: { laser: laserPort } }));
        states.push(state);
      }

      return { states, slices: laserPort.calls.filter(({ kind }) => kind === 'slice') };
    }
    const chest = holdOn({ x: 0, y: 1, z: 0 });
    const cut = chest.states.findIndex(({ enemies }) => enemies[0].sliced);

    // Whole until the beam has been on it its burn time, then cut down at once, all its health.
    expect(chest.states.every(({ laser }) => laser.beam !== null)).toBe(true);
    expect((cut + 1) * STEP).toBeGreaterThanOrEqual(LASER.burnTime - 1e-9);
    expect((cut + 1) * STEP).toBeLessThan(LASER.burnTime + 3 * STEP);
    expect(
      chest.states.slice(0, cut).every(({ enemies }) => enemies[0].health === standing.health),
    ).toBe(true);
    expect(chest.states[cut].enemies[0]).toMatchObject({ health: 0, sliced: true });
    // Once: what is left of it is pieces, and the beam held on cuts it no more.
    expect(chest.slices).toHaveLength(1);
    // On the floor a step beside it, the beam does nothing however long it is held.
    const floor = holdOn(at(1.5, 0));
    expect(floor.slices).toEqual([]);
    expect(floor.states.at(-1)!.enemies[0]).toMatchObject({
      health: standing.health,
      sliced: false,
      downFor: null,
    });
  });
});

describe('her heading', () => {
  // A soldier far off in front of her, frozen: nothing but the pointer turns her.
  const setup = openGame({ patrol: [at(0, -12), at(0, -16)], mode: 'frozen' });

  /** One step of `input` from `state`: she stands, and the pointer is wherever `input` has it. */
  function step(state: GameState, input: GameInput): GameState {
    return stepGame(state, { input, dt: STEP, setup, ports: { laser: port() } }).state;
  }

  it('turns her to what the pointer is over, standing still', () => {
    const start = createGameState(setup);
    // The floor to her left (+x), then to her right (−x): she stands at (0, 6).
    const left = step(start, { ...IDLE, aim: aimAt(at(8, 6)) });
    const right = step(left, { ...IDLE, aim: aimAt(at(-8, 6)) });

    expect(start.player.facing).toBeCloseTo(Math.PI);
    expect(left.player.facing).toBeCloseTo(Math.PI / 2);
    expect(right.player.facing).toBeCloseTo(-Math.PI / 2);
    expect(right.player.position).toEqual(start.player.position);
  });

  it('turns her to an enemy the pointer is over, not to the floor behind it', () => {
    // A soldier ahead and to her left, the pointer on its middle: past it, the ray would reach
    // the floor at (12, −21), seen from her almost two degrees further round.
    const aside = openGame({ patrol: [at(6, -6), at(6, -10)], mode: 'frozen' });
    const start = createGameState(aside);
    const onIt = stepGame(start, {
      input: { ...IDLE, aim: aimAt({ x: 6, y: 1, z: -6 }) },
      dt: STEP,
      setup: aside,
      ports: { laser: port() },
    }).state;
    const toSoldier = Math.atan2(6, -6 - 6);
    const toFloorBehind = Math.atan2(12, -21 - 6);

    expect(Math.abs(onIt.player.facing - toSoldier)).toBeLessThan(0.01);
    expect(Math.abs(onIt.player.facing - toFloorBehind)).toBeGreaterThan(0.03);
  });

  it('does not turn her while she is down', () => {
    const start = createGameState(setup);
    const down: GameState = { ...start, vitals: { ...start.vitals, health: 0, downFor: 0 } };

    expect(step(down, { ...IDLE, aim: aimAt(at(8, 6)) }).player.facing).toBe(Math.PI);
  });
});

describe('walking, and running while Shift is held', () => {
  // Nothing in her way, the soldier far off and frozen.
  const setup = openGame({ patrol: [at(0, -40), at(0, -44)], mode: 'frozen' });
  const ahead =
    (run: boolean) =>
    (n: number): GameInput => ({
      ...IDLE,
      intent: { ...IDLE.intent, forward: 1 },
      run: run && n < 30,
    });
  /** Her speed over the floor after each step of `input`. */
  function speeds(input: (n: number) => GameInput, steps: number): number[] {
    let state = createGameState(setup);

    return Array.from({ length: steps }, (_, n) => {
      state = stepGame(state, { input: input(n), dt: STEP, setup, ports: { laser: port() } }).state;

      return Math.hypot(state.player.velocity.x, state.player.velocity.z);
    });
  }
  const { speed, walkSpeed, runFrom } = TEST_TUNING.characters['test-player'];

  it('walks at her walk speed without Shift, slow enough for her walk to play', () => {
    const walked = speeds(ahead(false), 30);

    expect(walked.at(-1)).toBeCloseTo(walkSpeed);
    expect(Math.max(...walked)).toBeLessThan(runFrom);
  });

  it('runs at her run speed while Shift is held, and is back to walking soon after it is let go', () => {
    // Shift held for the first 30 steps, then let go.
    const ran = speeds(ahead(true), 45);

    expect(ran[29]).toBeCloseTo(speed);
    // Her ground acceleration slows her: in (6 − 3) / 60 of a second, 3 steps.
    expect(ran[30]).toBeGreaterThan(walkSpeed);
    expect(ran[33]).toBeCloseTo(walkSpeed);
    expect(ran.at(-1)).toBeCloseTo(walkSpeed);
  });

  it('does not move her by itself: Shift alone leaves her standing', () => {
    const still = speeds(() => ({ ...IDLE, run: true }), 30);

    expect(Math.max(...still)).toBe(0);
  });

  it('walks and runs at the speeds of the character played, from that character’s own tuning', () => {
    const [her] = TEST_CONTENT.characters;
    const quick = { ...her, id: 'quick', label: 'Quick', order: 2 };
    const content = { ...TEST_CONTENT, characters: [her, quick] };
    const quickTuning = { ...her.tuning, speed: 9, walkSpeed: 4 };
    const tuning = { ...TUNING, characters: { ...TUNING.characters, quick: quickTuning } };
    const played = openGame({
      patrol: [at(0, -40), at(0, -44)],
      mode: 'frozen',
      content,
      tuning,
      loadout: { character: quick.id, weapons: quick.arsenal, drones: [] },
    });
    const speedsOf = (input: (n: number) => GameInput) => {
      let state = createGameState(played);

      return Array.from({ length: 30 }, (_, n) => {
        const ports = { laser: port() };
        state = stepGame(state, { input: input(n), dt: STEP, setup: played, ports }).state;

        return Math.hypot(state.player.velocity.x, state.player.velocity.z);
      });
    };

    expect(played.character).toBe(quick);
    // At step 20, before 9 m/s takes her to the floor's edge.
    expect(speedsOf(ahead(true))[20]).toBeCloseTo(9);
    expect(speedsOf(ahead(false))[20]).toBeCloseTo(4);
  });
});

describe('a jump made in the air', () => {
  /** The step of the first jump she jumps again on: a fifth of a second in, still rising. */
  const AGAIN = 12;
  const far: Vec3[] = [at(0, -12), at(0, -16)];

  /** A jump off the floor and another in the air: every step's state and what it caused. */
  function doubleJump(setup: GameSetup, steps = 40): GameStep[] {
    const played: GameStep[] = [];
    let state = createGameState(setup);

    for (let n = 0; n < steps; n++) {
      const input: GameInput = {
        ...IDLE,
        intent: { ...IDLE.intent, jump: n === 0 || n === AGAIN },
      };
      const stepped = stepGame(state, { input, dt: STEP, setup, ports: { laser: port() } });
      played.push(stepped);
      state = stepped.state;
    }

    return played;
  }

  /** The names of the sounds a step made, in order. */
  function soundsOf({ events }: GameStep): string[] {
    return events.flatMap((event) => (event.kind === 'sound' ? [event.cue.name] : []));
  }

  it('puts two drones under her feet in the step she makes it', () => {
    const played = doubleJump(openGame({ patrol: far, mode: 'frozen', drones: HER_DRONES }));
    const lifting = (n: number) => played[n].state.drones.filter((drone) => drone.lifting);
    const feet = (n: number) => played[n].state.player.position;

    expect(soundsOf(played[0])).toEqual(['jump']);
    // The drones go after her in the step: they are at it at once, not a step late.
    expect(soundsOf(played[AGAIN])).toEqual(['jump']);
    expect(lifting(AGAIN - 1)).toHaveLength(0);
    expect(lifting(AGAIN)).toHaveLength(2);

    // A tenth of a second on they are under her soles, and she is still going up.
    const soon = AGAIN + 8;
    expect(played[soon].state.player.velocity.y).toBeGreaterThan(0);
    for (const drone of lifting(soon)) {
      expect(drone.position.y).toBeLessThan(feet(soon).y);
      expect(
        Math.hypot(drone.position.x - feet(soon).x, drone.position.z - feet(soon).z),
      ).toBeLessThan(0.5);
    }

    // Once she stops rising they are let go, and nothing more is heard of it.
    const top = played.findIndex(({ state }, n) => n > AGAIN && state.player.velocity.y <= 0);
    expect(lifting(top - 1)).toHaveLength(2);
    expect(lifting(top)).toHaveLength(0);
    expect(played.flatMap(soundsOf)).toEqual(['jump', 'jump']);
  });

  it('is made the same with no drones', () => {
    const alone = doubleJump(openGame({ patrol: far, mode: 'frozen' }));
    const withDrones = doubleJump(openGame({ patrol: far, mode: 'frozen', drones: HER_DRONES }));

    expect(alone.flatMap(soundsOf)).toEqual(['jump', 'jump']);
    expect(alone[AGAIN].state.player.airJumps).toBe(1);
    expect(alone.map(({ state }) => state.player)).toEqual(
      withDrones.map(({ state }) => state.player),
    );
  });

  it('is made the same with drones of a type that cannot lift, none of them under her feet', () => {
    const grounded: Content = { ...TEST_CONTENT, drones: [{ ...TEST_DRONE, abilities: [] }] };
    const lifted = doubleJump(openGame({ patrol: far, mode: 'frozen', drones: HER_DRONES }));
    const unlifted = doubleJump(
      openGame({ patrol: far, mode: 'frozen', drones: HER_DRONES, content: grounded }),
    );

    expect(lifted[AGAIN].state.drones.filter((drone) => drone.lifting)).toHaveLength(2);
    for (const { state } of unlifted) {
      expect(state.drones).toHaveLength(HER_DRONES.length);
      expect(state.drones.some((drone) => drone.lifting)).toBe(false);
    }
    expect(unlifted.map(({ state }) => state.player)).toEqual(
      lifted.map(({ state }) => state.player),
    );
  });

  it('is made the same with only Medics, which never lift, as with Sentinels or none', () => {
    const medics = [TEST_MEDIC.id, TEST_MEDIC.id];
    const withMedics = doubleJump(
      openGame({ patrol: far, mode: 'frozen', content: TEST_MEDIC_CONTENT, drones: medics }),
    );
    const withSentinels = doubleJump(
      openGame({ patrol: far, mode: 'frozen', content: TEST_MEDIC_CONTENT, drones: HER_DRONES }),
    );
    const alone = doubleJump(
      openGame({ patrol: far, mode: 'frozen', content: TEST_MEDIC_CONTENT }),
    );

    expect(withMedics.flatMap(soundsOf)).toEqual(['jump', 'jump']);
    expect(withMedics.every(({ state }) => state.drones.every((drone) => !drone.lifting))).toBe(
      true,
    );
    const herPath = (played: GameStep[]) => played.map(({ state }) => state.player);
    expect(herPath(withMedics)).toEqual(herPath(alone));
    expect(herPath(withMedics)).toEqual(herPath(withSentinels));
  });

  it('is lifted by the Sentinel alone, of a Sentinel and a Medic', () => {
    const played = doubleJump(
      openGame({
        patrol: far,
        mode: 'frozen',
        content: TEST_MEDIC_CONTENT,
        drones: [TEST_DRONE.id, TEST_MEDIC.id],
      }),
    );
    const lifting = played[AGAIN].state.drones.filter((drone) => drone.lifting);

    expect(lifting.map(({ type }) => type)).toEqual([TEST_DRONE.id]);
  });

  it('lets go of her drones when she goes down on the way up', () => {
    const setup = openGame({ patrol: far, mode: 'frozen', drones: HER_DRONES });
    const rising = doubleJump(setup, AGAIN + 4).at(-1)?.state;
    const struck = rising && {
      ...rising,
      vitals: { ...rising.vitals, health: 0, downFor: 0 },
    };
    const down =
      struck && stepGame(struck, { input: IDLE, dt: STEP, setup, ports: { laser: port() } });

    expect(rising?.drones.filter((drone) => drone.lifting)).toHaveLength(2);
    expect(down?.state.drones.every((drone) => !drone.lifting)).toBe(true);
  });
});

describe('her drones’ weapon', () => {
  /** A soldier 6 m in front of her spawn, standing still: in reach of a drone on any lap. */
  const near: Vec3[] = [at(0, 0), at(0, -4)];
  /** One far off to the side, out of every drone's reach. */
  const away: Vec3[] = [at(20, -20), at(20, -24)];
  const GUN = TEST_DRONE_GUN.id;

  interface ArmedParams {
    /** What the drone gun's shots do. */
    gun: WeaponTuning;
    /** Its shots a minute. */
    rate: number;
  }

  /** One drone flies: its turn never waits for another's. */
  const ONE = [TEST_DRONE.id];

  /** The fixtures' tuning with a drone that never waits for a turn, its gun tuned as given. */
  function armed({ gun, rate }: ArmedParams): Tuning {
    return {
      ...TUNING,
      squad: { volleyGap: 0 },
      weapons: { ...TUNING.weapons, [GUN]: gun },
      fires: { ...TUNING.fires, [GUN]: { rate } },
    };
  }

  interface StandingParams {
    setup: GameSetup;
    steps: number;
    /** Where it starts: the game as it starts, unless given. */
    from?: GameState;
  }

  /** `steps` steps of her standing still on `setup`: each step, as it left the game. */
  function standing({ setup, steps, from = createGameState(setup) }: StandingParams): GameStep[] {
    const played: GameStep[] = [];
    let state = from;

    for (let n = 0; n < steps; n++) {
      const step = stepGame(state, { input: IDLE, dt: STEP, setup, ports: { laser: port() } });
      played.push(step);
      state = step.state;
    }

    return played;
  }

  /** The steps of `played` a drone fired in, by the sound each shot makes. */
  function firedIn(played: readonly GameStep[]): number[] {
    return played.flatMap(({ events }, n) =>
      events.some((event) => event.kind === 'sound' && event.cue.name === 'droneShot') ? [n] : [],
    );
  }

  it('fires its gun at its rate, its shots flying at its speed, each hit taking its damage', () => {
    const gun: WeaponTuning = { speed: 40, damage: 15 };
    const setup = openGame({
      patrol: near,
      mode: 'frozen',
      tuning: armed({ gun, rate: 60 }),
      drones: ONE,
    });
    const [enemy] = createGameState(setup).enemies;
    const played = standing({ setup, steps: 3 * 60 });
    const fired = firedIn(played);

    // 60 a minute is a shot a second: at once, then a second apart (to the step).
    expect(fired).toHaveLength(3);
    expect(fired[0]).toBe(0);
    for (const [i, n] of fired.slice(1).entries()) {
      expect(n - fired[i]).toBeGreaterThanOrEqual(60);
      expect(n - fired[i]).toBeLessThanOrEqual(61);
    }

    const [shot] = played[0].state.droneShots[TEST_DRONE.id].projectiles;
    const { x, y, z } = shot.velocity;
    expect(Math.hypot(x, y, z)).toBeCloseTo(gun.speed, 9);

    // Each of the three shots lands, and takes the gun's 15 off the soldier's 75, not 25.
    const health = played.map(({ state }) => state.enemies[0].health);
    const firstHit = health.findIndex((each) => each < enemy.health);
    expect(health[firstHit]).toBe(enemy.health - gun.damage);
    expect(health.at(-1)).toBe(enemy.health - 3 * gun.damage);
  });

  it('goes by a fire rate retuned in the game at once, from the drone’s time since its last shot', () => {
    const gun = TUNING.weapons[GUN];
    // 10 a minute: a shot every 6 s.
    const slow = openGame({
      patrol: near,
      mode: 'frozen',
      tuning: armed({ gun, rate: 10 }),
      drones: ONE,
    });
    const before = standing({ setup: slow, steps: 30 });

    expect(firedIn(before)).toEqual([0]);

    // Half a second after its shot, turned up to 120 a minute (a shot every half second): it
    // fires again within a step, not 6 s after the last.
    const fast = retuneSetup(slow, armed({ gun, rate: 120 }));
    const after = standing({ setup: fast, steps: 30, from: before[29].state });

    expect(firedIn(after)).toHaveLength(1);
    expect(firedIn(after)[0]).toBeLessThanOrEqual(1);
  });

  it('flies each type’s shots as far as its own range, two types sharing one gun', () => {
    const far = {
      ...TEST_DRONE,
      id: 'far-drone',
      label: 'Far drone',
      order: 2,
      tuning: { ...TEST_DRONE.tuning, range: 20 },
    };
    // No drones fly: the shots are put in flight by hand, one of each type, from one place, the
    // way neither type's drones fire.
    const content: Content = { ...TEST_CONTENT, drones: [TEST_DRONE, far] };
    const setup = openGame({ patrol: away, mode: 'frozen', content });
    const start = createGameState(setup);
    const shot = { origin: { x: 0, y: 1.2, z: 6 }, target: { x: -10, y: 1.2, z: 6 } };
    const speed = TUNING.weapons[GUN].speed;
    const played = standing({
      setup,
      steps: 40,
      from: {
        ...start,
        droneShots: {
          [TEST_DRONE.id]: launch(EMPTY_FLIGHT, shot, speed).state,
          [far.id]: launch(EMPTY_FLIGHT, shot, speed).state,
        },
      },
    });
    const flying = (n: number, type: string) => played[n].state.droneShots[type].projectiles;

    // One gun: the two fly alike, at its speed.
    expect(flying(10, far.id)).toEqual(flying(10, TEST_DRONE.id));
    // 11 m and 7 more at 60 m/s is 0.3 s (18 steps); 20 m and 7 more, 0.45 s (27 steps).
    expect(flying(15, TEST_DRONE.id)).toHaveLength(1);
    expect(flying(20, TEST_DRONE.id)).toHaveLength(0);
    expect(flying(20, far.id)).toHaveLength(1);
    expect(flying(30, far.id)).toHaveLength(0);
  });
});

describe('her launcher, and its rockets', () => {
  let rapier: RapierModule;

  beforeAll(async () => {
    rapier = await loadPhysics();
  });

  /** A soldier standing still 6 m in front of her, at (0, 0). */
  const facing = () => openGame({ patrol: [at(0, 0), at(0, -4)], mode: 'frozen' });
  /** One standing far off, out of the way. */
  const alone = () => openGame({ patrol: [at(8, -12), at(8, -16)], mode: 'frozen' });
  /** Her launcher in her hand. */
  const launcherIn = (input: GameInput): GameInput => ({ ...input, pick: 2 });

  /** The physics engine's world for a game on `setup`: its rockets fly in it. */
  function worldOf(setup: GameSetup): PhysicsWorld {
    const world = createPhysicsWorld(rapier, { level: setup.level });
    onTestFinished(() => world.dispose());

    return world;
  }

  interface StepsParams {
    setup: GameSetup;
    from?: GameState;
    input: (n: number) => GameInput;
    steps: number;
    /** The world it is played in: a new one unless given (the one `from` was played in). */
    world?: BodiesPort;
  }

  /** `steps` steps of `input`: the game after them, everything they caused, and its world. */
  function playOut({
    setup,
    from = createGameState(setup),
    input,
    steps,
    world = worldOf(setup),
  }: StepsParams) {
    let state = from;
    const events: GameEvent[] = [];

    for (let n = 0; n < steps; n++) {
      const stepped = stepGame(state, {
        input: input(n),
        dt: STEP,
        setup,
        ports: { laser: port(), bodies: world },
      });
      state = stepped.state;
      events.push(...stepped.events);
    }

    return { state, events, world };
  }

  /** The names of the sounds among `events`. */
  const sounds = (events: readonly GameEvent[]) =>
    events.flatMap((event) => (event.kind === 'sound' ? [event.cue.name] : []));

  it('puts her launcher in her hand with 2, and her gun back with 1', () => {
    const setup = alone();
    const two = stepGame(createGameState(setup), {
      input: launcherIn(IDLE),
      dt: STEP,
      setup,
      ports: { laser: port() },
    });
    const still = stepGame(two.state, {
      input: launcherIn(IDLE),
      dt: STEP,
      setup,
      ports: { laser: port() },
    });
    const one = stepGame(still.state, {
      input: { ...IDLE, pick: 1 },
      dt: STEP,
      setup,
      ports: { laser: port() },
    });

    expect(createGameState(setup).armed).toBe(1);
    expect([two.state.armed, still.state.armed, one.state.armed]).toEqual([2, 2, 1]);
    expect(two.events).toContainEqual({ kind: 'armed', key: 2 });
    expect(still.events.filter(({ kind }) => kind === 'armed')).toEqual([]);
    expect(one.events).toContainEqual({ kind: 'armed', key: 1 });
  });

  it('does nothing on 2 when she carries nothing there', () => {
    const setup = gameSetup({
      content: carrying(TEST_CONTENT, [TEST_GUN.id]),
      level: 'test-level',
      tuning: TUNING,
      seed: 1,
      mode: 'frozen',
    });
    const { state, events } = playOut({ setup, input: () => launcherIn(IDLE), steps: 2 });

    expect(onKey(setup.carried, 2)).toBeNull();
    expect(state.armed).toBe(1);
    expect(events.filter(({ kind }) => kind === 'armed')).toEqual([]);
  });

  it('fires a rocket where the crosshair is on a press, and one only, however long it is held', () => {
    const held = (n: number): GameInput =>
      launcherIn({
        ...IDLE,
        trigger: { held: true, pressed: n === 0 },
        aim: aimAt(at(-8, -9)),
      });
    // Longer than its rate leaves between two, twice over: held on, it sends no second rocket.
    const seconds = 2 * intervalOf(TEST_ROCKET_FIRE) + 1;
    const { state, events } = playOut({ setup: alone(), input: held, steps: seconds / STEP });
    const launched = sounds(events).filter((name) => name === 'rocketLaunch');

    expect(launched).toHaveLength(1);
    // Never her gun's shot.
    expect(sounds(events)).not.toContain('playerShot');
    expect(events.filter(({ kind }) => kind === 'playerFired')).toHaveLength(1);
    expect(events.filter(({ kind }) => kind === 'reloading')).toEqual([
      { kind: 'reloading', seconds: intervalOf(TEST_ROCKET_FIRE) },
    ]);
    expect(allShots(state).projectiles).toEqual([]);
  });

  it('fires the next rocket only on a press once its fire rate allows: one sooner is lost', () => {
    const interval = Math.round(intervalOf(TEST_ROCKET_FIRE) / STEP);
    // A press at once, one half way to the next it allows, and one as it is allowed.
    const presses = [0, Math.round(interval / 2), interval];
    const pressing = (n: number): GameInput =>
      launcherIn({
        ...IDLE,
        trigger: { held: false, pressed: presses.includes(n) },
        aim: aimAt(at(-8, -9)),
      });
    const { state, events } = playOut({ setup: alone(), input: pressing, steps: interval + 1 });
    const fired = events.flatMap((event, index) => (event.kind === 'playerFired' ? [index] : []));

    expect(fired).toHaveLength(2);
    expect(events.filter(({ kind }) => kind === 'reloading')).toEqual([
      { kind: 'reloading', seconds: intervalOf(TEST_ROCKET_FIRE) },
      { kind: 'reloading', seconds: intervalOf(TEST_ROCKET_FIRE) },
    ]);
    expect(cooldownIn(state, TEST_LAUNCHER.id)).toBeGreaterThan(0);
  });

  it('fires her gun as fast as its fire rate says, and slower as the editor turns it down', () => {
    const held: GameInput = {
      ...IDLE,
      trigger: { held: true, pressed: false },
      aim: aimAt(at(-8, -9)),
    };
    /** The steps of a second held on which her gun fired. */
    const stepsOf = (setup: GameSetup) => {
      const on: number[] = [];
      let state = createGameState(setup);

      for (let n = 0; n < Math.round(1 / STEP); n++) {
        const stepped = stepGame(state, { input: held, dt: STEP, setup, ports: { laser: port() } });
        if (stepped.events.some(({ kind }) => kind === 'playerFired')) {
          on.push(n);
        }
        state = stepped.state;
      }

      return on;
    };
    const setup = alone();
    const slower: GameSetup = {
      ...setup,
      tuning: {
        ...setup.tuning,
        fires: { ...setup.tuning.fires, [TEST_GUN.id]: { rate: 240 } },
      },
    };
    const gaps = (on: number[]) => on.slice(1).map((step, i) => (step - on[i]) * STEP);

    for (const [shots, interval] of [
      [stepsOf(setup), intervalOf(TEST_GUN_FIRE)],
      [stepsOf(slower), intervalOf({ rate: 240 })],
    ] as const) {
      // At once, then each interval, to the step.
      expect(shots[0]).toBe(0);
      expect(shots.length).toBeGreaterThan(2);
      for (const gap of gaps(shots)) {
        expect(gap).toBeGreaterThanOrEqual(interval - 1e-9);
        expect(gap).toBeLessThan(interval + STEP + 1e-9);
      }
    }
    expect(stepsOf(slower).length).toBeLessThan(stepsOf(setup).length);
  });

  it('sends a rocket off her shoulder: from where she holds her launcher, not her gun', () => {
    const setup = alone();
    const firing = launcherIn({
      ...IDLE,
      trigger: { held: true, pressed: true },
      aim: aimAt(at(-8, -9)),
    });
    // The rod as it goes into the world: where it left, its nose the way it left.
    const world = worldOf(setup);
    const sent: RodSpec[] = [];
    const watched: BodiesPort = {
      ...world,
      addRod(spec) {
        sent.push(spec);
        world.addRod(spec);
      },
    };
    const { state } = playOut({ setup, input: () => firing, steps: 1, world: watched });
    const [rod] = sent;
    const shoulder = TEST_WIELDERS.launcher.hold;
    // Where the launcher turns: its length behind where it left.
    const pivot = add(
      rod.position,
      rotate(rod.orientation, { x: 0, y: 0, z: 1 }),
      -shoulder.length,
    );
    const feet = state.player.position;

    expect(sent).toHaveLength(1);
    expect(onKey(setup.carried, 2)).toEqual(TEST_WIELDERS.launcher);
    expect(shoulder.height).toBeGreaterThan(setup.carried[0].hold.height);
    expect(pivot.y - feet.y).toBeCloseTo(shoulder.height, 6);
    expect(Math.hypot(pivot.x - feet.x, pivot.z - feet.z)).toBeCloseTo(
      Math.hypot(shoulder.side, shoulder.forward),
      6,
    );
  });

  it('bursts a rocket against an enemy: a hit square, and its blast, take parts of its health', () => {
    const setup = facing();
    const firing = (n: number): GameInput =>
      launcherIn({
        ...IDLE,
        trigger: {
          held: false,
          pressed: n === 0 || n === Math.round(intervalOf(TEST_ROCKET_FIRE) / STEP),
        },
        aim: aimAt({ x: 0, y: 1, z: 0 }),
      });
    const once = playOut({ setup, input: firing, steps: Math.round(1 / STEP) });
    const [hurt] = once.state.enemies;
    const twice = playOut({
      setup,
      from: once.state,
      world: once.world,
      input: (n) => firing(n + Math.round(1 / STEP)),
      steps: Math.round(intervalOf(TEST_ROCKET_FIRE) / STEP),
    });

    expect(sounds(once.events)).toContain('explosion');
    // A square hit (its weapon's damage), and its blast, more than half of it: in points, as hers.
    const full = setup.world.roster.find(({ id }) => id === hurt.type)?.tuning.health ?? 0;
    expect(hurt.health).toBeGreaterThan(0);
    expect(hurt.health).toBeLessThan(
      full - TEST_LAUNCHER.tuning.damage - TEST_ROCKETS.blastDamage / 2,
    );
    // She is out of it.
    expect(once.state.vitals.health).toBe(100);
    // The second goes through what is left of it.
    expect(twice.state.enemies[0].downFor).not.toBeNull();
    expect(twice.events).toContainEqual({ kind: 'enemiesDown', total: 1 });
  });

  it("takes its weapon's damage off an enemy it hits square, as off her, on top of its blast", () => {
    const setup = facing();
    const { weapons } = TUNING;
    const harmless = openGame({
      patrol: [at(0, 0), at(0, -4)],
      mode: 'frozen',
      tuning: {
        ...TUNING,
        weapons: { ...weapons, [TEST_LAUNCHER.id]: { ...weapons[TEST_LAUNCHER.id], damage: 0 } },
      },
    });
    const firing = (n: number): GameInput =>
      launcherIn({
        ...IDLE,
        trigger: { held: false, pressed: n === 0 },
        aim: aimAt({ x: 0, y: 1, z: 0 }),
      });
    const left = (played: GameSetup) =>
      playOut({ setup: played, input: firing, steps: Math.round(1 / STEP) }).state.enemies[0];

    expect(left(setup).downFor).toBeNull();
    expect(left(harmless).health - left(setup).health).toBeCloseTo(TEST_LAUNCHER.tuning.damage, 9);
  });

  it('hurts her with her own blast, as anyone in it; untouchable, it hurts her not', () => {
    // At the floor a step in front of her.
    const atHerFeet: GameInput = launcherIn({
      ...IDLE,
      trigger: { held: false, pressed: true },
      aim: aimAt({ x: 0, y: 0, z: 4.6 }),
    });
    // Past the shield she comes into a game with.
    const from = { ...createGameState(alone()), vitals: { ...FRESH, shield: 0 } };
    const blown = playOut({ setup: alone(), from, input: () => atHerFeet, steps: 20 });
    const spared = playOut({
      setup: { ...alone(), untouchable: true },
      from,
      input: () => atHerFeet,
      steps: 20,
    });

    expect(sounds(blown.events)).toContain('explosion');
    expect(blown.state.vitals.health).toBeLessThan(100);
    expect(blown.state.vitals.health).toBeGreaterThanOrEqual(100 - TEST_ROCKETS.blastDamage);
    expect(spared.state.vitals.health).toBe(100);
  });

  it('says where each blast went off, how far it reaches and whose it is, once', () => {
    const atHerFeet: GameInput = launcherIn({
      ...IDLE,
      trigger: { held: false, pressed: true },
      aim: aimAt({ x: 0, y: 0, z: 4.6 }),
    });
    const blown = playOut({
      setup: alone(),
      from: createGameState(alone()),
      input: () => atHerFeet,
      steps: 20,
    });
    const [blast] = blown.state.explosions.going;
    const exploded = blown.events.filter(({ kind }) => kind === 'exploded');

    expect(exploded).toEqual([
      {
        kind: 'exploded',
        at: blast.at,
        radius: TEST_ROCKETS.blastRadius,
        weapon: TEST_LAUNCHER.id,
      },
    ]);
  });

  it('throws her off her feet, away from a blast she is in; untouchable, not at all', () => {
    const atHerFeet: GameInput = launcherIn({
      ...IDLE,
      trigger: { held: false, pressed: true },
      aim: aimAt({ x: 0, y: 0, z: 4.6 }),
    });
    const from = { ...createGameState(alone()), vitals: { ...FRESH, shield: 0 } };

    /** 30 steps from `from` on `setup`: where she ends up, and whether she ever left the floor. */
    function thrownOn(setup: GameSetup) {
      const world = worldOf(setup);
      let state = from;
      let flew = false;
      for (let n = 0; n < 30; n++) {
        state = playOut({ setup, from: state, input: () => atHerFeet, steps: 1, world }).state;
        flew ||= !state.player.grounded;
      }
      return { state, flew };
    }

    const blown = thrownOn(alone());
    const spared = thrownOn({ ...alone(), untouchable: true });
    const [blast] = blown.state.explosions.going;
    const away = ({ player }: GameState) =>
      Math.hypot(player.position.x - blast.at.x, player.position.z - blast.at.z);

    expect(blast).toBeDefined();
    expect(blown.flew).toBe(true);
    expect(away(blown.state)).toBeGreaterThan(away(spared.state) + 0.3);
    expect(spared.flew).toBe(false);
    expect(spared.state.player.position).toEqual(from.player.position);
  });

  it('throws an enemy away from a blast it is in, and the body of one it fells', () => {
    const setup = facing();
    // At the floor beside the soldier, on her side of it: the blast is a metre and a half off.
    const beside: GameInput = launcherIn({
      ...IDLE,
      trigger: { held: false, pressed: true },
      aim: aimAt({ x: -1, y: 0, z: 1.2 }),
    });
    const from = createGameState(setup);
    const [soldier] = from.enemies;
    const blown = playOut({ setup, from, input: () => beside, steps: 60 });
    const weak = { ...from, enemies: [{ ...soldier, health: 0.1 }] };
    const felled = playOut({ setup, from: weak, input: () => beside, steps: 60 });
    // Where it burst: its blast has faded by the end.
    const [blast] = playOut({ setup, from, input: () => beside, steps: 20 }).state.explosions.going;
    const away = (enemy: Enemy) =>
      Math.hypot(enemy.position.x - blast.at.x, enemy.position.z - blast.at.z);

    expect(blast).toBeDefined();
    expect(away(blown.state.enemies[0])).toBeGreaterThan(away(soldier) + 0.6);
    expect(blown.state.enemies[0].downFor).toBeNull();
    // Over the floor, and done sliding.
    expect(blown.state.enemies[0].position.y).toBe(0);
    expect(offItsFeet(blown.state.enemies[0])).toBe(false);
    expect(felled.state.enemies[0].downFor).not.toBeNull();
    expect(away(felled.state.enemies[0])).toBeGreaterThan(away(soldier) + 0.6);
  });

  it('bursts a rocket fired at a wall she stands against on its face, her in the blast: never in it, nor behind her', () => {
    // She stands at the spawn, (0, 6), against a wall 0.6 m thick: its face at z 5.6, its back at 5.
    const level: LevelDefinition = {
      ...TEST_LEVEL_DEFINITION,
      id: 'against-a-wall',
      blocks: [
        {
          min: { x: -4, y: 0, z: 5 },
          max: { x: 4, y: 2.6, z: 5.6 },
          kind: 'wall',
          color: '#888888',
        },
      ],
      enemies: [{ patrol: [at(8, -12), at(8, -16)] }],
      enemyTypes: ['enemyType1'],
    };
    const setup = gameSetup({
      content: { ...TEST_CONTENT, levels: [level] },
      level: level.id,
      tuning: TUNING,
      seed: 1,
      mode: 'frozen',
      loadout: ownAlone(TEST_CONTENT),
    });
    const face = 5.6;
    // Past the shield she comes into a game with.
    const from = { ...createGameState(setup), vitals: { ...FRESH, shield: 0 } };
    // Behind her and to the right, as the camera follows her: aimed across her, at the wall's face
    // in front of her and to each side of her, low and high.
    const camera = { x: 0.6, y: 2.2, z: 9 };

    const outcomes = [-0.6, -0.2, 0, 0.2, 0.6].flatMap((x) =>
      [1.1, 1.5, 1.9].map((y) => {
        const { state, events } = playOut({
          setup,
          from,
          input: (n) =>
            launcherIn({
              ...IDLE,
              trigger: { held: false, pressed: n === 0 },
              aim: aimAt({ x, y, z: face }, camera),
            }),
          steps: 60,
        });
        const bursts = events.flatMap((event) => (event.kind === 'exploded' ? [event.at] : []));
        const feet = state.player.position;

        return {
          aim: [x, y],
          bursts: bursts.length,
          // On the face, between her and the wall: not in the wall, nor behind her.
          onTheFace: bursts.every(({ z }) => z >= face - 1e-6 && z < feet.z),
          // And she is in its blast, as anyone it can see.
          hurt: state.vitals.health < FRESH.health,
        };
      }),
    );

    expect(outcomes).toEqual(
      outcomes.map(({ aim }) => ({ aim, bursts: 1, onTheFace: true, hurt: true })),
    );
  });

  it('allows for the drop: her rocket comes down through the crosshair’s point 30 m off, her launcher pointed over it', () => {
    // A wall 30 m in front of her, on a map wide enough for it.
    const level: LevelDefinition = {
      ...TEST_LEVEL_DEFINITION,
      id: 'far-wall',
      halfExtent: 40,
      blocks: [
        {
          min: { x: -6, y: 0, z: -25 },
          max: { x: 6, y: 6, z: -24 },
          kind: 'wall',
          color: '#888888',
        },
      ],
      enemies: [{ patrol: [at(30, 30), at(30, 34)] }],
      enemyTypes: ['enemyType1'],
    };
    const setup = gameSetup({
      content: { ...TEST_CONTENT, levels: [level] },
      level: level.id,
      tuning: TUNING,
      seed: 1,
      mode: 'frozen',
      loadout: ownAlone(TEST_CONTENT),
    });
    const point = { x: 0, y: 1.2, z: -24 };
    const firing = (n: number) =>
      launcherIn({ ...IDLE, trigger: { held: false, pressed: n === 0 }, aim: aimAt(point) });
    const { state: fired } = playOut({ setup, input: firing, steps: 1 });
    const { events } = playOut({ setup, input: firing, steps: 120 });
    const bursts = events.flatMap((event) => (event.kind === 'exploded' ? [event.at] : []));

    // Her launcher, as drawn, is pointed metres over it: what the rocket falls on the way.
    expect(fired.aim?.y).toBeGreaterThan(point.y + 1);
    // It bursts on the wall's face, put back off it, near the height she aimed at.
    expect(bursts).toHaveLength(1);
    expect(bursts[0].z).toBeGreaterThan(-24);
    expect(bursts[0].z).toBeLessThan(-23.5);
    expect(bursts[0].y).toBeCloseTo(point.y, 0);
  });

  it('lets a rocketeer allow for the drop as she does: its rocket comes down on her, not the floor before her', () => {
    const rocketeers = {
      ...TEST_CONTENT,
      enemies: TEST_CONTENT.enemies.map((enemy) => ({ ...enemy, weapon: TEST_LAUNCHER.id })),
    };
    // One 14 m in front of her, fighting; she stands still, unshielded.
    const setup = openGame({
      patrol: [at(0, -8), at(0, -9)],
      mode: 'fighting',
      content: rocketeers,
    });
    const from = { ...createGameState(setup), vitals: { ...FRESH, shield: 0 } };
    const { events } = playOut({ setup, from, input: () => IDLE, steps: 60 * 6 });
    const [burst] = events.flatMap((event) => (event.kind === 'exploded' ? [event.at] : []));
    const feet = from.player.position;

    expect(events.some(({ kind }) => kind === 'enemyFired')).toBe(true);
    expect(burst).toBeDefined();
    // On her: over the floor, within reach of her middle.
    expect(Math.hypot(burst.x - feet.x, burst.z - feet.z)).toBeLessThan(1);
    expect(burst.y).toBeGreaterThan(0.4);
  });

  it('strikes a soldier pressed against her square, its burst between them', () => {
    // A soldier standing still 0.75 m in front of her: her launcher's muzzle is through it.
    const setup = openGame({ patrol: [at(0, 5.25), at(0, 1)], mode: 'frozen' });
    const from = { ...createGameState(setup), vitals: { ...FRESH, shield: 0 } };
    const [standing] = from.enemies;
    const { state, events } = playOut({
      setup,
      from,
      input: (n) =>
        launcherIn({
          ...IDLE,
          trigger: { held: false, pressed: n === 0 },
          aim: aimAt({ x: 0, y: 1, z: 5.25 }),
        }),
      steps: 10,
    });
    const bursts = events.flatMap((event) => (event.kind === 'exploded' ? [event.at] : []));

    expect(bursts).toHaveLength(1);
    expect(bursts[0].z).toBeGreaterThan(enemyBox(standing.position).max.z - 1e-6);
    expect(bursts[0].z).toBeLessThan(state.player.position.z);
    // Its square hit, and most of its blast (less across the soldier's box).
    expect(standing.health - state.enemies[0].health).toBeGreaterThan(
      TEST_LAUNCHER.tuning.damage + TEST_ROCKETS.blastDamage / 2,
    );
    expect(state.vitals.health).toBeLessThan(FRESH.health);
  });

  describe('with a fuze that arms 5 m out of the tube', () => {
    /** The test tuning, her launcher's rockets arming as `TEST_ARMED_ROCKETS`'s do. */
    const ARMED: Tuning = {
      ...TUNING,
      launchers: { [TEST_LAUNCHER.id]: launcherSettingsOf(TEST_ARMED_ROCKETS) },
    };

    it('fires a dud at a wall she stands against: it bounces off and never bursts, and she is out of harm', () => {
      // She stands at the spawn, (0, 6), against a wall 0.6 m thick: its face at z 5.6.
      const level: LevelDefinition = {
        ...TEST_LEVEL_DEFINITION,
        id: 'against-a-wall',
        blocks: [
          {
            min: { x: -4, y: 0, z: 5 },
            max: { x: 4, y: 2.6, z: 5.6 },
            kind: 'wall',
            color: '#888888',
          },
        ],
        enemies: [{ patrol: [at(8, -12), at(8, -16)] }],
        enemyTypes: ['enemyType1'],
      };
      const setup = gameSetup({
        content: { ...TEST_CONTENT, levels: [level] },
        level: level.id,
        tuning: ARMED,
        seed: 1,
        mode: 'frozen',
        loadout: ownAlone(TEST_CONTENT),
      });
      const from = { ...createGameState(setup), vitals: { ...FRESH, shield: 0 } };
      const { state, events } = playOut({
        setup,
        from,
        input: (n) =>
          launcherIn({
            ...IDLE,
            trigger: { held: false, pressed: n === 0 },
            aim: aimAt({ x: 0, y: 1.5, z: 5.6 }, { x: 0.6, y: 2.2, z: 9 }),
          }),
        steps: 60 * (ROCKET.dudLife + 1),
      });

      expect(events.filter(({ kind }) => kind === 'playerFired')).toHaveLength(1);
      expect(events.filter(({ kind }) => kind === 'exploded')).toEqual([]);
      // It knocks against the wall, and is gone once its time is up.
      expect(sounds(events)).toContain('grenadeBounce');
      expect(state.rockets.flying).toEqual([]);
      expect(state.vitals.health).toBe(FRESH.health);
    });

    it('strikes a soldier pressed against her with the blow alone: no blast', () => {
      // A soldier standing still 0.75 m in front of her: her launcher's muzzle is through it.
      const setup = openGame({ patrol: [at(0, 5.25), at(0, 1)], mode: 'frozen', tuning: ARMED });
      const from = { ...createGameState(setup), vitals: { ...FRESH, shield: 0 } };
      const [standing] = from.enemies;
      const { state, events } = playOut({
        setup,
        from,
        input: (n) =>
          launcherIn({
            ...IDLE,
            trigger: { held: false, pressed: n === 0 },
            aim: aimAt({ x: 0, y: 1, z: 5.25 }),
          }),
        steps: 30,
      });

      expect(events.filter(({ kind }) => kind === 'exploded')).toEqual([]);
      expect(standing.health - state.enemies[0].health).toBeCloseTo(ROCKET.dudDamage, 9);
      expect(state.vitals.health).toBe(FRESH.health);
    });
  });

  it('hurts and throws a soldier right behind her as her rocket leaves, with its backblast, and never her', () => {
    const content: Content = {
      ...TEST_CONTENT,
      weapons: TEST_CONTENT.weapons.map((weapon) =>
        weapon.id === TEST_LAUNCHER.id ? { ...weapon, launcher: TEST_BACKBLAST_ROCKETS } : weapon,
      ),
    };
    const tuning: Tuning = {
      ...TUNING,
      launchers: { [TEST_LAUNCHER.id]: launcherSettingsOf(TEST_BACKBLAST_ROCKETS) },
    };
    // A soldier standing still 1.5 m behind her; she fires the other way.
    const setup = openGame({ patrol: [at(0, 7.5), at(0, 9)], mode: 'frozen', tuning, content });
    const from = { ...createGameState(setup), vitals: { ...FRESH, shield: 0 } };
    const [standing] = from.enemies;
    const firing = (n: number) =>
      launcherIn({
        ...IDLE,
        trigger: { held: false, pressed: n === 0 },
        aim: aimAt({ x: 0, y: 1, z: -8 }),
      });
    const once = playOut({ setup, from, input: firing, steps: 1 });
    const { state } = playOut({ setup, from, input: firing, steps: 30 });
    const [after] = state.enemies;
    const [puff] = once.state.backblasts.going;

    expect(standing.health - after.health).toBeGreaterThan(0);
    expect(standing.health - after.health).toBeLessThanOrEqual(
      TEST_BACKBLAST_ROCKETS.backblastDamage,
    );
    // Thrown back, away from her.
    expect(after.position.z).toBeGreaterThan(standing.position.z + 0.3);
    expect(state.vitals.health).toBe(FRESH.health);
    // Its puff is drawn behind her tube, going back.
    expect(once.state.backblasts.going).toHaveLength(1);
    expect(puff).toMatchObject({ weapon: TEST_LAUNCHER.id, by: playerId(0), age: 0 });
    expect(puff.way.z).toBeGreaterThan(0.9);
  });

  it('lets the laser cut a rocket in flight: nothing bursts, and its motor half burns on', () => {
    const setup = alone();
    const lasing: GameInput = {
      ...IDLE,
      ...LASING,
      aim: aimAt({ x: 4, y: 1.3, z: 2 }),
    };
    // Where her beam, held still off to her side, is 3 m out.
    const { beam } = stepGame(createGameState(setup), {
      input: lasing,
      dt: STEP,
      setup,
      ports: { laser: port() },
    }).state;
    const along = beam && unit(sub(beam.end, beam.origin));
    const crossing = beam && along && add(beam.origin, along, 3);
    // A rocket coming along +z, across her beam there: from close by, so it has not fallen
    // under it by then.
    const coming = {
      ...createGameState(setup),
      rockets: fireRocket(NO_ROCKETS, {
        shot: {
          origin: { ...crossing!, z: crossing!.z - 1.5 },
          target: { ...crossing!, z: crossing!.z + 6 },
        },
        rocket: projectilesOf(setup).rockets[TEST_LAUNCHER.id],
        by: 0,
      }),
    };
    const rocketBox = {
      min: { x: -0.07, y: -0.07, z: -0.4 },
      max: { x: 0.07, y: 0.07, z: 0.4 },
    };
    const boxes = createBoxLaserPort({ boxes: { rocket: rocketBox } });
    const world = worldOf(setup);
    let state = coming;
    const events: GameEvent[] = [];
    for (let n = 0; n < 60; n++) {
      const stepped = stepGame(state, {
        input: lasing,
        dt: STEP,
        setup,
        ports: { laser: boxes, bodies: world },
      });
      state = stepped.state;
      events.push(...stepped.events);
    }
    const cut = boxes.calls.filter((call) => call.kind === 'slice');

    expect(cut).toEqual([{ kind: 'slice', targets: ['rocket 1'] }]);
    expect(state.rockets.flying).toEqual([]);
    // Its body is out of the world: nothing of it flies on, nor bursts later.
    expect(world.bodyCount()).toBe(0);
    expect(sounds(events)).not.toContain('explosion');
    expect(sounds(events)).toContain('laserCut');
    // Its two halves: the one behind (lower z, the way it flew) has its motor.
    const halves = boxes.added.map(({ at: spec }) => spec);
    expect(halves).toHaveLength(2);
    const [motor] = [...halves].sort((a, b) => a.position.z - b.position.z);
    expect(motor.thrust?.acceleration).toBe(ROCKET.thrust);
    expect(halves.filter((half) => half.thrust)).toHaveLength(1);
  });
});

/** A fresh port of boxes, for one step. */
function port(): BoxLaserPort {
  return createBoxLaserPort();
}

describe('the physics engine’s world', () => {
  it('is stepped once a step, by the step', () => {
    const setup = openGame({ patrol: [at(0, -20), at(5, -20)] });
    let stepped = 0;
    const bodies: BodiesPort = {
      add() {},
      addRod() {},
      remove() {},
      push() {},
      orient() {},
      place() {},
      step() {
        stepped += 1;

        return { bodies: [], touches: [] };
      },
    };
    let state = createGameState(setup);

    for (let n = 0; n < 3; n++) {
      state = stepGame(state, {
        input: IDLE,
        dt: STEP,
        setup,
        ports: { laser: createBoxLaserPort(), bodies },
      }).state;
    }

    expect(stepped).toBe(3);
  });
});

describe('her grenade launcher, and its grenades', () => {
  let rapier: RapierModule;

  beforeAll(async () => {
    rapier = await loadPhysics();
  });

  /** A soldier standing still 6 m in front of her, at (0, 0). */
  const facing = () => openGame({ patrol: [at(0, 0), at(0, -4)], mode: 'frozen' });
  /** One standing far off, out of the way. */
  const alone = (content?: Content) =>
    openGame({ patrol: [at(8, -12), at(8, -16)], mode: 'frozen', content });
  /** Her grenade launcher in her hand. */
  const lobberIn = (input: GameInput): GameInput => ({ ...input, pick: 3 });
  /** Her grenade launcher in her hand, fired once at the floor or whatever is at `point`. */
  const lobAt =
    (point: Vec3) =>
    (n: number): GameInput =>
      lobberIn({ ...IDLE, trigger: { held: false, pressed: n === 0 }, aim: aimAt(point) });

  /** The physics engine's world for `setup`'s level, freed when the test ends. */
  function worldFor(setup: GameSetup): PhysicsWorld {
    const world = createPhysicsWorld(rapier, { level: setup.level });
    onTestFinished(() => world.dispose());

    return world;
  }

  interface StepsParams {
    setup: GameSetup;
    from?: GameState;
    input: (n: number) => GameInput;
    steps: number;
    /** The physics engine's world: none, as before it has loaded, if `null`. */
    bodies?: PhysicsWorld | null;
  }

  /** `steps` steps of `input`: the game after them, everything they caused, and the world. */
  function playOut({ setup, from = createGameState(setup), input, steps, bodies }: StepsParams) {
    const world = bodies === undefined ? worldFor(setup) : bodies;
    let state = from;
    const events: GameEvent[] = [];
    const states: GameState[] = [];

    for (let n = 0; n < steps; n++) {
      const stepped = stepGame(state, {
        input: input(n),
        dt: STEP,
        setup,
        ports: world ? { laser: port(), bodies: world } : { laser: port() },
      });
      state = stepped.state;
      states.push(state);
      events.push(...stepped.events);
    }

    return { state, states, events, world };
  }

  /** The names of the sounds among `events`. */
  const sounds = (events: readonly GameEvent[]) =>
    events.flatMap((event) => (event.kind === 'sound' ? [event.cue.name] : []));

  it('puts it in her hand with 3, and does nothing on 3 without one', () => {
    const armed = playOut({ setup: alone(), input: () => lobberIn(IDLE), steps: 2 });
    const bare = playOut({
      setup: alone(carrying(TEST_CONTENT, [TEST_GUN.id, TEST_LAUNCHER.id])),
      input: () => lobberIn(IDLE),
      steps: 2,
    });

    expect(onKey(alone().carried, 3)?.weapon.id).toBe(TEST_GRENADE_LAUNCHER.id);
    expect(armed.state.armed).toBe(3);
    expect(armed.events.filter(({ kind }) => kind === 'armed')).toEqual([
      { kind: 'armed', key: 3 },
    ]);
    expect(bare.state.armed).toBe(1);
    expect(bare.events.filter(({ kind }) => kind === 'armed')).toEqual([]);
  });

  it('throws nothing before the physics engine is in, and loses no time to its cooldown', () => {
    const held = lobberIn({
      ...IDLE,
      trigger: { held: true, pressed: true },
      aim: aimAt(at(-6, -4)),
    });
    const { state, events } = playOut({
      setup: alone(),
      input: () => held,
      steps: 30,
      bodies: null,
    });

    expect(state.grenades.flying).toEqual([]);
    expect(cooldownIn(state, TEST_GRENADE_LAUNCHER.id)).toBe(0);
    // Nor a round from its magazine: full and untouched, it has none kept.
    expect(magazineIn(state, TEST_GRENADE_LAUNCHER.id)).toBeNull();
    expect(sounds(events)).not.toContain('grenadeLaunch');
    // Nor does her gun fire in its place.
    expect(sounds(events)).not.toContain('playerShot');
    expect(events.filter(({ kind }) => kind === 'playerFired')).toEqual([]);
  });

  it('lobs one onto the crosshair, from her weapon pointed up the arc, and bursts it there once', () => {
    const target = at(-6, -4);
    const { state, states, events, world } = playOut({
      setup: alone(),
      input: lobAt(target),
      steps: 90,
    });
    const blasts = states.flatMap(({ explosions }) =>
      explosions.going.filter(({ age }) => age === 0),
    );
    const [first] = states;

    expect(sounds(events).filter((name) => name === 'grenadeLaunch')).toHaveLength(1);
    expect(sounds(events).filter((name) => name === 'explosion')).toHaveLength(1);
    expect(events.filter(({ kind }) => kind === 'playerFired')).toHaveLength(1);
    // Her weapon is pointed up the arc, not down at the floor it lands on.
    expect(first.aim!.y).toBeGreaterThan(TEST_WIELDERS.player.hold.height);
    expect(first.grenades.flying[0].velocity.y).toBeGreaterThan(0);
    expect(blasts).toHaveLength(1);
    expect(blasts[0].radius).toBe(TEST_GRENADES.blastRadius);
    expect(Math.hypot(blasts[0].at.x - target.x, blasts[0].at.z - target.z)).toBeLessThan(0.5);
    // Gone from the state and from the world.
    expect(state.grenades.flying).toEqual([]);
    expect(world!.bodyCount()).toBe(0);
  });

  it('keeps with each blast everyone it could reach, as the boxes it saw them as', () => {
    const { states } = playOut({ setup: facing(), input: lobAt(at(-6, -4)), steps: 90 });
    const step = states.findIndex(({ explosions }) =>
      explosions.going.some(({ age }) => age === 0),
    );
    const [blast] = states[step].explosions.going;
    const before = states[step - 1];

    // Her and the soldier, up: what its sight lines ran to (the physics debug view draws them).
    expect(blast.among.map(({ id }) => id)).toEqual([
      playerId(0),
      ...before.enemies.map(({ id }) => id),
    ]);
    expect(blast.among[0].min.y).toBeCloseTo(states[step].player.position.y, 6);
  });

  it('draws each grenade from where the step began', () => {
    const { states } = playOut({ setup: alone(), input: lobAt(at(-6, -4)), steps: 10 });

    for (let n = 1; n < states.length; n++) {
      expect(states[n].before.grenades).toEqual(states[n - 1].grenades);
    }
  });

  it('sends one lobbed on the run off with as much of her going over the floor as it carries', () => {
    /** The fixtures with her grenades carrying `inherit` of her going. */
    const carrying = (inherit: number): Content => ({
      ...TEST_CONTENT,
      weapons: TEST_CONTENT.weapons.map((weapon) =>
        weapon.id === TEST_GRENADE_LAUNCHER.id
          ? { ...weapon, grenade: { ...TEST_GRENADES, inherit } }
          : weapon,
      ),
    });
    const lobStep = 20;
    /** Running ahead and to the side (or standing), one lob at `lobStep` at the floor ahead. */
    const lobbing = (running: boolean) => (n: number) =>
      lobberIn({
        ...IDLE,
        intent: { ...IDLE.intent, forward: running ? 1 : 0, strafe: running ? 1 : 0 },
        trigger: { held: false, pressed: n === lobStep },
        aim: aimAt(at(-6, -6)),
      });
    /** The grenade's way at the end of the step it was lobbed in, and her going in that step. */
    function lobbed(inherit: number, running = true) {
      const { states } = playOut({
        setup: alone(carrying(inherit)),
        input: lobbing(running),
        steps: lobStep + 1,
      });
      const [grenade] = states[lobStep].grenades.flying;

      return { velocity: grenade.velocity, going: states[lobStep].player.velocity };
    }
    const none = lobbed(0);

    expect(Math.hypot(none.going.x, none.going.z)).toBeGreaterThan(1);
    for (const inherit of [0.5, 1]) {
      const carried = lobbed(inherit);
      const more = sub(carried.velocity, none.velocity);

      // Her going is the same whatever her grenades carry, and they carry that much more of it.
      expect(carried.going).toEqual(none.going);
      // To the physics engine's 32-bit floats.
      expect(more.x).toBeCloseTo(inherit * none.going.x, 5);
      expect(more.y).toBeCloseTo(0, 5);
      expect(more.z).toBeCloseTo(inherit * none.going.z, 5);
    }
    // Standing still, there is nothing to carry.
    expect(lobbed(1, false).velocity).toEqual(lobbed(0, false).velocity);
  });

  it('fires again only once its cooldown is over, held or not', () => {
    const held = lobberIn({
      ...IDLE,
      trigger: { held: true, pressed: false },
      aim: aimAt(at(-6, -4)),
    });
    const { events } = playOut({ setup: alone(), input: () => held, steps: 60 });

    // At once, and once the cooldown is over.
    expect(sounds(events).filter((name) => name === 'grenadeLaunch')).toHaveLength(
      Math.floor(1 / intervalOf(TEST_GRENADE_FIRE)) + 1,
    );
  });

  it('downs an enemy in its blast', () => {
    const { state, events } = playOut({
      setup: facing(),
      input: lobAt({ x: 0, y: 0, z: 0 }),
      steps: 90,
    });

    expect(sounds(events)).toContain('explosion');
    expect(state.enemies[0].downFor).not.toBeNull();
    expect(events).toContainEqual({ kind: 'enemiesDown', total: 1 });
  });

  it('hurts her and throws her with her own, at her feet; untouchable, neither', () => {
    // Past the shield she comes into a game with.
    const from = { ...createGameState(alone()), vitals: { ...FRESH, shield: 0 } };
    const atHerFeet = lobAt(at(0, 4));
    const blown = playOut({ setup: alone(), from, input: atHerFeet, steps: 60 });
    const spared = playOut({
      setup: { ...alone(), untouchable: true },
      from,
      input: atHerFeet,
      steps: 60,
    });

    expect(sounds(blown.events)).toContain('explosion');
    // A blast of 100 a metre and a half off: most of what she has.
    expect(blown.state.vitals.health).toBeLessThan(50);
    expect(blown.states.some(({ player }) => !player.grounded)).toBe(true);
    expect(spared.state.vitals.health).toBe(100);
    expect(spared.state.player.position).toEqual(from.player.position);
  });

  /** The step each explosion among `states` went off in, by where. */
  const wentOff = (states: readonly GameState[]) =>
    states.flatMap(({ explosions }, step) =>
      explosions.going.filter(({ age }) => age === 0).map(({ at: where }) => ({ step, at: where })),
    );

  /** How far `point` is from `from` over the floor. */
  const across = (point: Vec3, from: Vec3) => Math.hypot(point.x - from.x, point.z - from.z);

  it('pushes a grenade lying in its blast away, in the physics engine’s world, unburst', () => {
    // A grenade set to go off in 10 s, from a weapon nobody carries, lying 2 m from where hers lands.
    const mine: WeaponDefinition = {
      ...TEST_GRENADE_LAUNCHER,
      id: 'test-mine',
      grenade: { ...TEST_GRENADES, detonation: 'timed', fuse: 10 },
    };
    const setup = alone({ ...TEST_CONTENT, weapons: [...TEST_CONTENT.weapons, mine] });
    const from = {
      ...createGameState(setup),
      grenades: launchGrenade(NO_GRENADES, {
        from: { x: -4, y: TEST_GRENADES.radius, z: -4 },
        velocity: ZERO,
        grenade: projectilesOf(setup).grenades[mine.id],
        by: playerId(0),
      }),
    };
    // It settles first; then she lobs one onto the floor.
    const lob = lobAt(at(-6, -4));
    const { states } = playOut({
      setup,
      from,
      input: (n) => (n < 60 ? lobberIn(IDLE) : lob(n - 60)),
      steps: 150,
    });
    const [blast] = wentOff(states);
    const lying = (state: GameState) => state.grenades.flying.find(({ id }) => id === 1)!;
    const before = lying(states[blast.step]);
    const after = lying(states[blast.step + 20]);

    expect(wentOff(states)).toHaveLength(1);
    expect(before.velocity.x).toBeCloseTo(0, 3);
    // Away from the blast: two thirds of the fastest a blast sends anything, 2 m out of 6.
    expect(lying(states[blast.step + 1]).velocity.x).toBeGreaterThan(5);
    expect(across(after.position, blast.at)).toBeGreaterThan(across(before.position, blast.at) + 1);
    expect(after.fuse).toBeGreaterThan(0);
  });

  it('takes both of two blasts in one step off someone in both, one after the other, down once', () => {
    /**
     * Two grenades of `blastDamage`, all of it within 3 m, lying 1.5 m either side of the soldier
     * and going off on the same fuse: the soldier after them, and what the step they went off in
     * caused.
     */
    function between(blastDamage: number) {
      const mine: WeaponDefinition = {
        ...TEST_GRENADE_LAUNCHER,
        id: 'test-mine',
        grenade: {
          ...TEST_GRENADES,
          detonation: 'timed',
          fuse: 0.5,
          blastDamage,
          innerRadius: 3,
          falloff: 'quadratic',
        },
      };
      const setup = openGame({
        patrol: [at(0, 0), at(0, -4)],
        mode: 'frozen',
        content: { ...TEST_CONTENT, weapons: [...TEST_CONTENT.weapons, mine] },
      });
      const grenades = [-1.5, 1.5].reduce(
        (state, x) =>
          launchGrenade(state, {
            from: { x, y: TEST_GRENADES.radius, z: 0 },
            velocity: ZERO,
            grenade: projectilesOf(setup).grenades[mine.id],
            by: playerId(0),
          }),
        NO_GRENADES,
      );
      const world = worldFor(setup);
      let state: GameState = { ...createGameState(setup), grenades };
      let events: GameEvent[] = [];
      while (state.grenades.flying.length > 0) {
        ({ state, events } = playOut({
          setup,
          from: state,
          input: () => IDLE,
          steps: 1,
          bodies: world,
        }));
      }

      return { state, events, soldier: state.enemies[0] };
    }
    const { health } = TEST_ROSTER[0].tuning;
    /** What the blasts caused, in order, by name. */
    const caused = (events: readonly GameEvent[]) =>
      events.flatMap((event) => {
        if (event.kind === 'sound') {
          return [event.cue.name];
        }

        return event.kind === 'exploded' || event.kind === 'enemiesDown' ? [event.kind] : [];
      });

    const wounded = between(health / 3);
    expect(wounded.state.explosions.going.map(({ age }) => age)).toEqual([0, 0]);
    expect(wounded.soldier.downFor).toBeNull();
    expect(wounded.soldier.health).toBeCloseTo(health / 3, 9);
    expect(caused(wounded.events)).toEqual(['explosion', 'exploded', 'explosion', 'exploded']);

    // Neither would fell the soldier alone, and the two do: the second one, once.
    const felled = between(health * 0.6);
    expect(felled.soldier.downFor).not.toBeNull();
    expect(caused(felled.events)).toEqual([
      'explosion',
      'exploded',
      'explosion',
      'exploded',
      'enemyDown',
      'enemiesDown',
    ]);
    expect(felled.events).toContainEqual({ kind: 'enemiesDown', total: 1 });

    // Either would: the first one does, and the second finds nobody up to fell again.
    const twice = between(health * 2);
    expect(caused(twice.events)).toEqual([
      'explosion',
      'exploded',
      'enemyDown',
      'enemiesDown',
      'explosion',
      'exploded',
    ]);
    expect(twice.events).toContainEqual({ kind: 'enemiesDown', total: 1 });
  });

  it('pushes the pieces lying in it, a light one further than a heavy one', () => {
    /** A box `size` across on the floor at (x, z), as the piece of a cut. */
    const pieceAt = (x: number, z: number, size: number): FragmentSpec => {
      const half = size / 2;
      const points = [-1, 1].flatMap((sx) =>
        [-1, 1].flatMap((sy) => [-1, 1].flatMap((sz) => [sx * half, sy * half, sz * half])),
      );

      return {
        position: { x, y: half, z },
        orientation: UNTURNED,
        velocity: ZERO,
        spin: ZERO,
        shape: {
          points,
          min: { x: -half, y: -half, z: -half },
          max: { x: half, y: half, z: half },
          volume: size ** 3,
          cuts: [],
        },
      };
    };
    // 8 L either side of where it lands, and 64 L the other: 8 kg and 64 kg.
    const pieces = addFragments(NO_FRAGMENTS, [pieceAt(-4, -4, 0.2), pieceAt(-8, -4, 0.4)]).state;
    const from = { ...createGameState(alone()), fragments: pieces };
    const { states } = playOut({ setup: alone(), from, input: lobAt(at(-6, -4)), steps: 60 });
    const [blast] = wentOff(states);
    const [light, heavy] = states[blast.step].fragments.bodies;

    expect(light.velocity.x).toBeGreaterThan(0);
    expect(heavy.velocity.x).toBeLessThan(0);
    // The heavy one at the impulse over its mass; the light one would go faster than anything may.
    expect(light.velocity.x).toBeGreaterThan(2 * -heavy.velocity.x);
    expect(Math.hypot(light.velocity.x, light.velocity.y, light.velocity.z)).toBeLessThanOrEqual(
      EXPLOSION.maxThrow,
    );
  });

  it('bounces one set to `bounce` off the floor, heard, and bursts it as its fuse runs out', () => {
    // When it goes off is its file's; how hard it bounces and its fuse, the tuning's.
    const bouncing: Content = {
      ...TEST_CONTENT,
      weapons: TEST_CONTENT.weapons.map((weapon) =>
        weapon.grenade
          ? { ...weapon, grenade: { ...weapon.grenade, detonation: 'bounce' } }
          : weapon,
      ),
    };
    const setup = alone(bouncing);
    const springy: GameSetup = {
      ...setup,
      tuning: {
        ...setup.tuning,
        grenades: {
          [TEST_GRENADE_LAUNCHER.id]: {
            ...grenadeSettingsOf(TEST_GRENADES),
            restitution: 0.5,
            fuse: 1.5,
          },
        },
      },
    };
    const { events } = playOut({ setup: springy, input: lobAt(at(-6, -4)), steps: 120 });
    const heard = sounds(events);

    expect(heard.filter((name) => name === 'grenadeBounce').length).toBeGreaterThanOrEqual(1);
    expect(heard.indexOf('grenadeBounce')).toBeLessThan(heard.indexOf('explosion'));
    expect(heard.filter((name) => name === 'explosion')).toHaveLength(1);
  });

  it('keeps many in the air at once, each its own: in the world as in the state, none bursting twice', () => {
    // Set to burst on their fuse, 2.5 s, and fired every tenth of a second from a magazine of
    // 30: some 25 in the world at once, landing round about one another.
    const timed: Content = {
      ...TEST_CONTENT,
      weapons: TEST_CONTENT.weapons.map((weapon) =>
        weapon.grenade
          ? { ...weapon, grenade: { ...weapon.grenade, detonation: 'timed' } }
          : weapon,
      ),
    };
    const setup = alone(timed);
    const id = TEST_GRENADE_LAUNCHER.id;
    const rapid: GameSetup = {
      ...setup,
      // Her own blasts would put her down, and she would stop firing.
      untouchable: true,
      tuning: {
        ...setup.tuning,
        grenades: { [id]: { ...grenadeSettingsOf(TEST_GRENADES), fuse: 2.5 } },
        fires: { ...setup.tuning.fires, [id]: { rate: 600 } },
        magazines: { [id]: { rounds: 30, reload: 0.2 } },
      },
    };
    const world = worldFor(rapid);
    // What a world on this level holds with her and the soldier in it, and nothing thrown.
    const quiet = worldFor(rapid);
    playOut({ setup: rapid, input: () => IDLE, steps: 1, bodies: quiet });
    const touches: Touch[] = [];
    world.watch(({ touches: told }) => touches.push(...told));
    const firing = Math.round(3 / STEP);
    const held = (n: number): GameInput =>
      lobberIn({
        ...IDLE,
        trigger: { held: n < firing, pressed: n === 0 },
        aim: aimAt(at(-6 + (n % 5), -4 - (n % 3))),
      });

    const { states, events } = playOut({
      setup: rapid,
      input: (n) => held(n),
      steps: firing + Math.round(3 / STEP),
      bodies: world,
    });
    const launched = sounds(events).filter((name) => name === 'grenadeLaunch').length;
    const blasts = states.flatMap(({ explosions }) =>
      explosions.going.filter(({ age }) => age === 0),
    );
    /** The steps each grenade was in the state, by its id. */
    const seen = new Map<number, number[]>();
    states.forEach(({ grenades }, step) => {
      for (const { id: each } of grenades.flying) {
        seen.set(each, [...(seen.get(each) ?? []), step]);
      }
    });

    expect(launched).toBeGreaterThanOrEqual(30);
    expect(
      Math.max(...states.map(({ grenades }) => grenades.flying.length)),
    ).toBeGreaterThanOrEqual(20);
    // Each its own id, and each in the state for one run of steps: never back once gone.
    expect(seen.size).toBe(launched);
    for (const steps of seen.values()) {
      expect(steps.at(-1)! - steps[0]).toBe(steps.length - 1);
    }
    // Each burst once, on its fuse: as many blasts as grenades, none of them set off by another.
    expect(blasts).toHaveLength(launched);
    // They never meet one another, only the level.
    expect(touches.filter(({ touched }) => touched.kind === 'body')).toEqual([]);
    // Nothing left in the state nor in the world: no body, no collider.
    expect(states.at(-1)!.grenades.flying).toEqual([]);
    expect(world.bodyCount()).toBe(0);
    expect(world.debugLines().vertices.length).toBe(quiet.debugLines().vertices.length);
  });

  it('holds in the world exactly the grenades the state holds, step after step', () => {
    const id = TEST_GRENADE_LAUNCHER.id;
    const setup = alone();
    const rapid: GameSetup = {
      ...setup,
      untouchable: true,
      tuning: {
        ...setup.tuning,
        fires: { ...setup.tuning.fires, [id]: { rate: 600 } },
        magazines: { [id]: { rounds: 30, reload: 0.2 } },
      },
    };
    const world = worldFor(rapid);
    let state = createGameState(rapid);
    const held = lobberIn({
      ...IDLE,
      trigger: { held: true, pressed: true },
      aim: aimAt(at(-6, -4)),
    });
    const counts: { state: number[]; world: number }[] = [];

    for (let n = 0; n < Math.round(4 / STEP); n++) {
      state = stepGame(state, {
        input: n < Math.round(3 / STEP) ? held : IDLE,
        dt: STEP,
        setup: rapid,
        ports: { laser: port(), bodies: world },
      }).state;
      counts.push({
        state: state.grenades.flying.map(({ id: each }) => each),
        world: world.bodyCount(),
      });
    }

    expect(counts.some(({ state: ids }) => ids.length >= 3)).toBe(true);
    for (const { state: ids, world: bodies } of counts) {
      expect(bodies).toBe(ids.length);
    }
    expect(counts.at(-1)).toEqual({ state: [], world: 0 });
  });

  describe('its magazine', () => {
    const id = TEST_GRENADE_LAUNCHER.id;
    /** Steps a reload takes. */
    const reloadSteps = Math.ceil(TEST_MAGAZINE.reload / STEP);
    /** Steps between two grenades, held. */
    const cooldownSteps = Math.ceil(intervalOf(TEST_GRENADE_FIRE) / STEP);
    /** Her grenade launcher in her hand, its trigger held on the floor 11 m off. */
    const held = (): GameInput =>
      lobberIn({ ...IDLE, trigger: { held: true, pressed: false }, aim: aimAt(at(-6, -4)) });
    /** The game with her grenade launcher in her hand, its magazine as `rounds` and `loading` say. */
    const holding = (
      setup: GameSetup,
      rounds: number,
      loading: number | null = null,
    ): GameState => ({
      ...createGameState(setup),
      armed: 3,
      weapons: { [id]: { ...READY_WEAPON, magazine: { rounds, loading } } },
    });
    /** The steps among `states` in which a grenade left her weapon. */
    const lobbedAt = (states: readonly GameState[], from: GameState) =>
      states.flatMap((state, step) =>
        state.grenades.nextId > (step === 0 ? from : states[step - 1]).grenades.nextId
          ? [step]
          : [],
      );

    it('spends a round on each grenade, reloads by itself as the last goes, and fires nothing meanwhile', () => {
      const setup = alone();
      const from = createGameState(setup);
      const steps = 2 * cooldownSteps + reloadSteps + 10;
      const { states, events } = playOut({ setup, input: () => held(), steps });
      const lobs = lobbedAt(states, from);
      const emptied = lobs[TEST_MAGAZINE.rounds - 1];

      // A round a grenade, each a cooldown after the last.
      expect(magazineIn(states[0], id)).toEqual({
        rounds: TEST_MAGAZINE.rounds - 1,
        loading: null,
      });
      expect(states[0].grenades.flying).toHaveLength(1);
      expect(lobs.slice(0, TEST_MAGAZINE.rounds)).toEqual(
        Array.from({ length: TEST_MAGAZINE.rounds }, (_, n) => n * cooldownSteps),
      );
      // The last round sets it reloading, heard at once.
      expect(magazineIn(states[emptied], id)).toEqual({ rounds: 0, loading: 0 });
      expect(sounds(events).filter((name) => name === 'reload')).toHaveLength(1);
      // Nothing leaves it while it reloads, the trigger held all the while, and the weapon is
      // aimed at nothing (it is drawn reloading).
      const reloading = states.slice(emptied + 1, emptied + reloadSteps);
      expect(
        reloading.every(({ grenades }) => grenades.nextId === states[emptied].grenades.nextId),
      ).toBe(true);
      expect(reloading.every(({ aim }) => aim === null)).toBe(true);
      // Full again after its reload time, heard, and it fires in that very step.
      expect(lobs[TEST_MAGAZINE.rounds]).toBe(emptied + reloadSteps);
      expect(sounds(events).filter((name) => name === 'reloaded')).toHaveLength(1);
      expect(magazineIn(states[emptied + reloadSteps], id)).toEqual({
        rounds: TEST_MAGAZINE.rounds - 1,
        loading: null,
      });
      // No click: the trigger was only held.
      expect(sounds(events)).not.toContain('dryFire');
    });

    it('clicks on a press with it empty, and reloads it taken up empty', () => {
      const setup = alone();
      const press = lobberIn({
        ...IDLE,
        trigger: { held: false, pressed: true },
        aim: aimAt(at(-6, -4)),
      });
      const { state, events } = playOut({
        setup,
        from: holding(setup, 0),
        input: () => press,
        steps: 3,
      });

      expect(sounds(events).filter((name) => name === 'dryFire')).toHaveLength(3);
      expect(sounds(events).filter((name) => name === 'reload')).toHaveLength(1);
      expect(state.grenades.flying).toEqual([]);
      // Begun in the first step, it has run two since.
      expect(magazineIn(state, id)?.rounds).toBe(0);
      expect(magazineIn(state, id)?.loading).toBeCloseTo(2 * STEP);
      expect(events.filter(({ kind }) => kind === 'playerFired')).toEqual([]);
    });

    it('reloads on R partway through, whole, and not on R when it is full', () => {
      const setup = alone();
      const partway = playOut({
        setup,
        from: holding(setup, 1),
        input: (n) => lobberIn({ ...IDLE, reload: n === 0 }),
        steps: reloadSteps + 1,
      });
      const full = playOut({
        setup,
        from: holding(setup, TEST_MAGAZINE.rounds),
        input: () => lobberIn({ ...IDLE, reload: true }),
        steps: 3,
      });

      expect(magazineIn(partway.states[0], id)).toEqual({ rounds: 1, loading: 0 });
      expect(reloadingInHand(setup, partway.states[reloadSteps / 2])).toBeCloseTo(0.5, 1);
      expect(magazineIn(partway.state, id)).toEqual({
        rounds: TEST_MAGAZINE.rounds,
        loading: null,
      });
      expect(sounds(partway.events).filter((name) => name === 'reload')).toHaveLength(1);
      expect(sounds(partway.events).filter((name) => name === 'reloaded')).toHaveLength(1);
      expect(magazineIn(full.state, id)).toEqual({ rounds: TEST_MAGAZINE.rounds, loading: null });
      expect(sounds(full.events)).not.toContain('reload');
    });

    it('fires nothing while reloading on R, though rounds are left', () => {
      const setup = alone();
      const from = holding(setup, 1);
      const { states } = playOut({
        setup,
        from,
        input: (n) => (n === 0 ? lobberIn({ ...IDLE, reload: true }) : held()),
        steps: reloadSteps + 1,
      });

      // R, then the trigger held from the next step: it waits the reload out.
      expect(lobbedAt(states, from)).toEqual([reloadSteps]);
    });

    it('fires the round of a press that comes with R, then reloads, from full too: nothing more till it is in', () => {
      const setup = alone();
      // R and a press in the first step, then the trigger held on.
      const both = (n: number): GameInput =>
        n === 0 ? { ...held(), trigger: { held: true, pressed: true }, reload: true } : held();

      for (const rounds of [2, TEST_MAGAZINE.rounds]) {
        const from = holding(setup, rounds);
        const { states, events } = playOut({ setup, from, input: both, steps: reloadSteps + 1 });

        // The round goes, then the reload begins in the same step, heard once.
        expect(magazineIn(states[0], id)).toEqual({ rounds: rounds - 1, loading: 0 });
        expect(sounds(events).filter((name) => name === 'reload')).toHaveLength(1);
        // Held all the while, nothing leaves it till the reload is in, and the next goes at once.
        expect(lobbedAt(states, from)).toEqual([0, reloadSteps]);
        expect(magazineIn(states[reloadSteps], id)).toEqual({
          rounds: TEST_MAGAZINE.rounds - 1,
          loading: null,
        });
      }
    });

    it('calls a reload off as she puts it away, rounds kept, and starts it again taken up empty', () => {
      const setup = alone();
      const half = TEST_MAGAZINE.reload / 2;
      const away = (from: GameState) =>
        playOut({ setup, from, input: () => ({ ...IDLE, pick: 1 }), steps: reloadSteps + 1 });
      const empty = away(holding(setup, 0, half));
      const some = away(holding(setup, 1, half));
      const back = playOut({
        setup,
        from: empty.state,
        input: () => lobberIn(IDLE),
        steps: reloadSteps + 1,
      });

      // Put away, it waits as it was, however long: no reload runs in her pocket.
      expect(magazineIn(empty.state, id)).toEqual({ rounds: 0, loading: null });
      expect(magazineIn(some.state, id)).toEqual({ rounds: 1, loading: null });
      expect(sounds(empty.events)).not.toContain('reloaded');
      // Taken up empty, it reloads from the start.
      expect(magazineIn(back.states[0], id)).toEqual({ rounds: 0, loading: 0 });
      expect(magazineIn(back.state, id)).toEqual({ rounds: TEST_MAGAZINE.rounds, loading: null });
    });

    it('calls a reload off as she goes down, and is full as she comes back', () => {
      const setup = alone();
      // Her last round, at her feet, with little health left: it reloads as she goes down.
      const from = { ...holding(setup, 1), vitals: { ...FRESH, health: 10, shield: 0 } };
      const steps = 60 + Math.ceil(VITALS.respawnDelay / STEP);
      const { states, events } = playOut({ setup, from, input: lobAt(at(0, 4)), steps });
      const down = states.findIndex(({ vitals }) => vitals.downFor !== null);
      const back = states.findIndex(({ vitals }, n) => n > down && vitals.downFor === null);

      expect(magazineIn(states[0], id)).toEqual({ rounds: 0, loading: 0 });
      expect(down).toBeGreaterThan(0);
      expect(down).toBeLessThan(reloadSteps);
      expect(magazineIn(states[down], id)).toEqual({ rounds: 0, loading: null });
      // Down, nothing reloads.
      expect(magazineIn(states[back - 1], id)).toEqual({ rounds: 0, loading: null });
      expect(sounds(events)).not.toContain('reloaded');
      expect(back).toBeGreaterThan(down);
      expect(herMagazines(setup, states[back])[3]?.magazine).toEqual({
        rounds: TEST_MAGAZINE.rounds,
        loading: null,
      });
    });

    it('says the recoil of what she fired, and none for a weapon without one', () => {
      const lob = playOut({ setup: alone(), input: lobAt(at(-6, -4)), steps: 1 });

      expect(lob.events).toContainEqual({ kind: 'playerFired', recoil: TEST_RECOIL });
    });

    it('reports her magazines by key: only her weapons with one', () => {
      const setup = alone();

      expect(herMagazines(setup, holding(setup, 2, 0.3))).toEqual({
        3: { magazine: { rounds: 2, loading: 0.3 }, tuning: TEST_MAGAZINE },
      });
      expect(reloadingInHand(setup, holding(setup, 2, 0.3))).toBeCloseTo(
        0.3 / TEST_MAGAZINE.reload,
      );
      expect(reloadingInHand(setup, holding(setup, 2))).toBeNull();
      // Her gun has none.
      expect(reloadingInHand(setup, { ...holding(setup, 2, 0.3), armed: 1 })).toBeNull();
    });

    it('reads its rounds and its reload from the tuning', () => {
      const setup = alone();
      const tuned: GameSetup = {
        ...setup,
        tuning: { ...setup.tuning, magazines: { [id]: { rounds: 1, reload: 0.5 } } },
      };
      const { state } = playOut({ setup: tuned, input: lobAt(at(-6, -4)), steps: 2 });

      expect(magazineIn(state, id)).toEqual({ rounds: 0, loading: STEP });
      expect(reloadingInHand(tuned, state)).toBeCloseTo(STEP / 0.5);
    });
  });

  describe('charged as a salvo', () => {
    const id = TEST_SALVO_LAUNCHER.id;
    /** Steps it takes to charge all the way, between two grenades, and after the last. */
    const chargeSteps = Math.round(TEST_SALVO.chargeDuration / STEP);
    const gapSteps = Math.round(TEST_SALVO.interval / STEP);
    const cooldownSteps = Math.ceil(intervalOf(TEST_GRENADE_FIRE) / STEP);
    /** The content with the launcher that charges a salvo, on a wide open floor. */
    const content: Content = {
      ...TEST_CONTENT,
      weapons: TEST_CONTENT.weapons.map((each) => (each.id === id ? TEST_SALVO_LAUNCHER : each)),
      levels: [
        {
          ...TEST_LEVEL_DEFINITION,
          id: 'wide',
          halfExtent: 40,
          blocks: [],
          enemies: [{ patrol: [at(35, 35), at(35, 30)] }],
          enemyTypes: ['enemyType1'],
        },
      ],
    };

    interface WideParams {
      salvo?: Partial<SalvoTuning>;
      /** Rounds its magazine holds. */
      rounds?: number;
      blocks?: Block[];
    }

    /** A game on it, one soldier far off and still, the salvo and the magazine tuned so. */
    const wide = ({ salvo, rounds = 12, blocks = [] }: WideParams = {}): GameSetup =>
      gameSetup({
        content: { ...content, levels: content.levels.map((level) => ({ ...level, blocks })) },
        level: 'wide',
        tuning: {
          ...TUNING,
          magazines: { [id]: { rounds, reload: TEST_MAGAZINE.reload } },
          salvos: { [id]: { ...TEST_SALVO, ...salvo } },
        },
        seed: 1,
        mode: 'frozen',
        loadout: everyWeaponOf(content),
      });
    /** The trigger pulled at step 0 and let go of at step `until`. */
    const charge =
      (until: number, more: Partial<GameInput> = {}) =>
      (n: number): GameInput =>
        lobberIn({
          ...IDLE,
          trigger: { held: n < until, pressed: n === 0, released: n === until },
          ...more,
        });
    const launches = (events: readonly GameEvent[]) =>
      sounds(events).filter((name) => name === 'grenadeLaunch').length;
    /** The steps in which a grenade was made. */
    const madeAt = (states: readonly GameState[]) =>
      states.flatMap(({ grenades }, n) =>
        grenades.nextId > (n === 0 ? 1 : states[n - 1].grenades.nextId) ? [n] : [],
      );
    /** The impacts of the salvo sent in `states`. */
    const impactsOf = (states: readonly GameState[]): readonly Vec3[] =>
      states.flatMap(({ salvo }) => (salvo.phase === 'firing' ? [salvo.impacts] : []))[0] ?? [];

    it('shows the circle going out and the arc to it while it is held, and fires nothing', () => {
      const setup = wide();
      const { states, events } = playOut({
        setup,
        input: charge(Infinity),
        steps: chargeSteps * 2,
      });
      const ranges = states.map(({ targeting, player }) =>
        Math.hypot(
          targeting!.center.x - player.position.x,
          targeting!.center.z - player.position.z,
        ),
      );

      expect(ranges[0]).toBeCloseTo(TEST_SALVO.minRange, 6);
      expect(ranges.every((range, n) => n === 0 || range >= ranges[n - 1] - 1e-9)).toBe(true);
      expect(ranges[chargeSteps / 2]).toBeCloseTo(13, 1);
      // Held twice as long as it takes, it stays at its furthest.
      expect(Math.max(...ranges)).toBeCloseTo(TEST_SALVO.maxRange, 6);
      expect(ranges.at(-1)).toBeCloseTo(TEST_SALVO.maxRange, 6);
      expect(states.at(-1)!.targeting).toMatchObject({ weapon: id, radius: 2, charge: 1 });
      // Every step shows an arc that ends on the circle's middle, her weapon pointed along it.
      for (const { targeting, aim } of states) {
        const arc = arcAhead({ ...targeting!.lob!, blocks: [] });
        expect(across(arc.at(-1)!, targeting!.center)).toBeLessThan(0.05);
        const { from, velocity } = targeting!.lob!;
        expect(dot(unit(sub(aim!, from))!, unit(velocity)!)).toBeGreaterThan(0.999);
      }
      expect(launches(events)).toBe(0);
      expect(magazineIn(states.at(-1)!, id)?.rounds ?? 12).toBe(12);
      expect(cooldownIn(states.at(-1)!, id)).toBe(0);
    });

    it('sends them one at a time once let go of, each with its own arc, blast and round', () => {
      const setup = wide();
      const { states, events, world } = playOut({ setup, input: charge(30), steps: 200 });
      const impacts = impactsOf(states);
      const blasts = wentOff(states);
      const center = states[30].targeting!.center;

      expect(impacts).toHaveLength(TEST_SALVO.count);
      // The first in the step it is let go of, the rest its gap apart: never two in a step.
      expect(madeAt(states)).toEqual([30, 30 + gapSteps, 30 + 2 * gapSteps]);
      expect(launches(events)).toBe(TEST_SALVO.count);
      expect(events.filter(({ kind }) => kind === 'playerFired')).toHaveLength(TEST_SALVO.count);
      expect(magazineIn(states.at(-1)!, id)?.rounds).toBe(12 - TEST_SALVO.count);
      // Their arcs differ, as where they land does.
      const left = madeAt(states).map((n) => states[n].grenades.flying.at(-1)!.velocity);
      expect(new Set(left.map(({ x, y, z }) => [x, y, z].join())).size).toBe(TEST_SALVO.count);
      // Each bursts on its own, inside the circle.
      expect(blasts).toHaveLength(TEST_SALVO.count);
      expect(new Set(blasts.map(({ step }) => step)).size).toBe(TEST_SALVO.count);
      for (const [n, blast] of blasts.entries()) {
        expect(across(blast.at, impacts[n])).toBeLessThan(0.25);
        expect(across(blast.at, center)).toBeLessThan(TEST_SALVO.radius + 0.25);
      }
      expect(world!.bodyCount()).toBe(0);
    });

    it('keeps a salvo’s grenades on their arcs through one another’s blasts', () => {
      // Nine, quickly, close together: each flies into the blasts of those before it.
      const setup = wide({ salvo: { count: 9, interval: 0.1 } });
      const { states } = playOut({ setup, input: charge(chargeSteps), steps: 260 });
      const impacts = impactsOf(states);
      const blasts = wentOff(states);

      expect(blasts).toHaveLength(9);
      for (const [n, blast] of blasts.entries()) {
        expect(across(blast.at, impacts[n])).toBeLessThan(0.25);
      }
    });

    it('flies the arc it showed', () => {
      // One grenade, to the very middle.
      const setup = wide({ salvo: { count: 1, radius: 0 } });
      const { states } = playOut({ setup, input: charge(30), steps: 120 });
      const shown = states[29].targeting!.lob!;
      const flown = states.flatMap(({ grenades }) =>
        grenades.flying.map(({ position }) => position),
      );
      const shownAt = (t: number): Vec3 =>
        add(add(shown.from, shown.velocity, t), { x: 0, y: -shown.gravity / 2, z: 0 }, t * t);

      expect(flown.length).toBeGreaterThan(20);
      for (const [n, position] of flown.entries()) {
        const expected = shownAt((n + 1) * STEP);
        // The last step of charge moved the circle 16 cm on.
        expect(Math.hypot(...Object.values(sub(position, expected)))).toBeLessThan(0.35);
      }
    });

    it('locks where it falls as it is let go of, whatever she does then, and she faces it', () => {
      const setup = wide();
      const away: AimRay = {
        origin: { x: -3, y: 2, z: 6 },
        direction: { x: 1, y: 0, z: 0 },
        near: 3,
      };
      const still = playOut({ setup, input: charge(30), steps: 200 });
      const turned = playOut({
        setup,
        input: (n) => ({
          ...charge(30)(n),
          ...(n > 30 ? { aim: away, intent: { ...IDLE.intent, strafe: 1 } } : {}),
        }),
        steps: 200,
      });

      expect(impactsOf(turned.states)).toEqual(impactsOf(still.states));
      for (const [n, blast] of wentOff(turned.states).entries()) {
        expect(across(blast.at, impactsOf(still.states)[n])).toBeLessThan(0.25);
      }
      // Facing the circle (−z) till the last has left, then what the crosshair is on (+x).
      const last = madeAt(turned.states).at(-1)!;
      expect(Math.cos(turned.states[last].heading)).toBeLessThan(-0.95);
      expect(Math.sin(turned.states[last + 2].heading)).toBeGreaterThan(0.95);
    });

    it('is called off by a switch of weapon, charging or on its way out', () => {
      const setup = wide();
      const swap =
        (at3: number) =>
        (n: number): GameInput =>
          n < at3 ? charge(30)(n) : { ...charge(30)(n), pick: 1 };
      const charging = playOut({ setup, input: swap(20), steps: 120 });
      const firing = playOut({ setup, input: swap(31), steps: 200 });

      expect(charging.states[19].salvo.phase).toBe('charging');
      expect(charging.states[20]).toMatchObject({ salvo: NO_SALVO, targeting: null });
      expect(launches(charging.events)).toBe(0);
      // The one that had left flies on and bursts; the others stay in the magazine.
      expect(launches(firing.events)).toBe(1);
      expect(wentOff(firing.states)).toHaveLength(1);
      expect(magazineIn(firing.state, id)?.rounds).toBe(11);
      expect(firing.states[31].salvo).toBe(NO_SALVO);
    });

    it('is called off as she goes down, and is not waiting as she comes back', () => {
      const setup = wide();
      const charged = playOut({ setup, input: charge(Infinity), steps: 20 });
      const down = {
        ...charged.state,
        vitals: { ...charged.state.vitals, health: 0, downFor: 0 },
      };
      const { states, events } = playOut({
        setup,
        from: down,
        // She lets go of it while down.
        input: (n) => charge(5)(n + 1),
        steps: Math.ceil(VITALS.respawnDelay / STEP) + 30,
      });

      expect(states[0]).toMatchObject({ salvo: NO_SALVO, targeting: null });
      expect(states.at(-1)!.vitals.downFor).toBeNull();
      expect(launches(events)).toBe(0);
    });

    it('is called off, not fired, when the trigger is taken from her', () => {
      // The game paused, or the mouse let go of: no longer held, and never let go of.
      const taken = (n: number) =>
        n < 30
          ? charge(Infinity)(n)
          : lobberIn({ ...IDLE, trigger: { held: false, pressed: false } });
      const { states, events } = playOut({ setup: wide(), input: taken, steps: 60 });

      expect(states[29].salvo.phase).toBe('charging');
      expect(states[30]).toMatchObject({ salvo: NO_SALVO, targeting: null, aim: null });
      expect(launches(events)).toBe(0);
    });

    it('begins no other before its cooldown is over, however the trigger is worked', () => {
      const setup = wide();
      // Let go of at 30, then clicked every other step, and held from `again` on.
      const again = 30 + 2 * gapSteps + 10;
      const { states, events } = playOut({
        setup,
        input: (n) =>
          n <= 30
            ? charge(30)(n)
            : lobberIn({
                ...IDLE,
                trigger:
                  n < again
                    ? { held: false, pressed: n % 2 === 0, released: n % 2 === 0 }
                    : { held: true, pressed: n === again },
              }),
        steps: 160,
      });
      const last = madeAt(states).at(-1)!;
      const charging = states.findIndex(({ salvo }, n) => n > last && salvo.phase === 'charging');

      expect(launches(events)).toBe(TEST_SALVO.count);
      expect(charging).toBe(last + cooldownSteps);
    });

    it('sends only the rounds left, then reloads; R calls a charge off, and never cuts one short', () => {
      const setup = wide({ rounds: 3 });
      const from: GameState = {
        ...createGameState(setup),
        weapons: { [id]: { ...READY_WEAPON, magazine: { rounds: 2, loading: null } } },
      };
      const short = playOut({ setup, from, input: charge(30), steps: 30 + gapSteps + 1 });
      const reloading = playOut({
        setup,
        from,
        input: (n) => ({ ...charge(30)(n), reload: n === 20 }),
        steps: 60,
      });
      const firing = playOut({
        setup: wide(),
        input: (n) => ({ ...charge(30)(n), reload: n === 31 }),
        steps: 60,
      });

      expect(launches(short.events)).toBe(2);
      expect(magazineIn(short.state, id)).toEqual({ rounds: 0, loading: 0 });
      expect(launches(reloading.events)).toBe(0);
      expect(reloading.states[21].salvo).toBe(NO_SALVO);
      expect(magazineIn(reloading.state, id)?.loading).toEqual(expect.any(Number));
      expect(launches(firing.events)).toBe(TEST_SALVO.count);
      expect(magazineIn(firing.state, id)?.loading).toBeNull();
    });

    it('charges nothing before the physics engine is in', () => {
      const { state } = playOut({
        setup: wide(),
        input: charge(Infinity),
        steps: 30,
        bodies: null,
      });

      expect(state).toMatchObject({ salvo: NO_SALVO, targeting: null, aim: null });
    });

    it('puts the circle on top of what stands there, and lands on it', () => {
      const block: Block = {
        kind: 'block',
        min: { x: -8, y: 0, z: -12 },
        max: { x: 8, y: 1, z: -2 },
        color: '#888888',
      };
      // Half charged: 13 m off, the middle of it.
      const { states } = playOut({
        setup: wide({ blocks: [block] }),
        input: charge(chargeSteps / 2),
        steps: 160,
      });

      expect(states[chargeSteps / 2].targeting!.center.y).toBe(1);
      for (const blast of wentOff(states)) {
        expect(blast.at.y).toBeCloseTo(1 + TEST_GRENADES.radius, 1);
      }
    });

    it('is worked out from what she did alone: the same input, the same salvo', () => {
      const run = () => playOut({ setup: wide(), input: charge(45), steps: 200 });
      const [first, second] = [run(), run()];

      expect(second.states).toEqual(first.states);
    });
  });
});

describe('her weapons, each its own record (phase 2 of the weapon spec)', () => {
  let rapier: RapierModule;

  beforeAll(async () => {
    rapier = await loadPhysics();
  });

  /** One soldier far off, out of the way. */
  const alone = (content?: Content) =>
    openGame({ patrol: [at(8, -12), at(8, -16)], mode: 'frozen', content });

  interface PlayParams {
    setup: GameSetup;
    input: (n: number) => GameInput;
    steps: number;
  }

  /** `steps` steps of `input` on a real physics world: each step, as it left the game. */
  function playAll({ setup, input, steps }: PlayParams): GameStep[] {
    const world = createPhysicsWorld(rapier, { level: setup.level });
    onTestFinished(() => world.dispose());
    const stepped: GameStep[] = [];
    let state = createGameState(setup);

    for (let n = 0; n < steps; n++) {
      const step = stepGame(state, {
        input: input(n),
        dt: STEP,
        setup,
        ports: { laser: port(), bodies: world },
      });
      state = step.state;
      stepped.push(step);
    }

    return stepped;
  }

  /** Her gun at once, her launcher two steps on, her grenade launcher two more on. */
  const eachOnce = (n: number): GameInput => ({
    ...IDLE,
    pick: ([null, 2, null, 3] as const)[n] ?? null,
    trigger: { held: false, pressed: n === 0 || n === 2 || n === 4 },
    aim: aimAt(at(-6, -4)),
  });

  it('changes only the record of the weapon that fired, and counts every cooldown down in her hand or not', () => {
    const states = playAll({ setup: alone(), input: eachOnce, steps: 12 }).map(
      ({ state }) => state,
    );
    const gun = TEST_GUN.id;
    const launcher = TEST_LAUNCHER.id;
    const lobber = TEST_GRENADE_LAUNCHER.id;

    // Her gun fired: its record alone.
    expect(Object.keys(states[0].weapons)).toEqual([gun]);
    expect(cooldownIn(states[0], gun)).toBeCloseTo(intervalOf(TEST_GUN_FIRE));
    // The rocket: the launcher's record, the gun's untouched but for its cooldown running.
    expect(cooldownIn(states[2], launcher)).toBeCloseTo(intervalOf(TEST_ROCKET_FIRE));
    expect(cooldownIn(states[2], gun)).toBeCloseTo(intervalOf(TEST_GUN_FIRE) - 2 * STEP);
    expect(magazineIn(states[2], gun)).toBeNull();
    // The grenade: a round from its own magazine, its own wait; the others run on.
    expect(cooldownIn(states[4], lobber)).toBeCloseTo(intervalOf(TEST_GRENADE_FIRE));
    expect(magazineIn(states[4], lobber)).toEqual({
      rounds: TEST_MAGAZINE.rounds - 1,
      loading: null,
    });
    expect(cooldownIn(states[4], launcher)).toBeCloseTo(intervalOf(TEST_ROCKET_FIRE) - 2 * STEP);
    expect(magazineIn(states[4], launcher)).toBeNull();
    // Put away since the second step, her gun is ready again all the same.
    expect(cooldownIn(states[11], gun)).toBe(0);
    expect(states[11].armed).toBe(3);
  });

  it('fires her gun at a rate a whole number of steps apart exactly that far apart, as her launchers', () => {
    const held: GameInput = {
      ...IDLE,
      trigger: { held: true, pressed: false },
      aim: aimAt(at(-8, -9)),
    };

    for (const [rate, apart] of [
      [600, 6],
      [1200, 3],
    ]) {
      const setup = alone();
      const tuned: GameSetup = {
        ...setup,
        tuning: { ...setup.tuning, fires: { ...setup.tuning.fires, [TEST_GUN.id]: { rate } } },
      };
      const steps = playAll({ setup: tuned, input: () => held, steps: Math.round(1 / STEP) });
      const fired = steps.flatMap(({ events }, n) =>
        events.some(({ kind }) => kind === 'playerFired') ? [n] : [],
      );

      // A second held: `rate / 60` shots, `apart` steps apart. Counted down with Math.max(0, …),
      // 600 a minute fired every seventh step.
      expect(fired).toEqual(Array.from({ length: rate / 60 }, (_, n) => n * apart));
    }
  });

  /** Frozen all the way down (but typed arrays, which cannot be): a write into it throws. */
  function deepFrozen<T>(value: T): T {
    if (value && typeof value === 'object' && !ArrayBuffer.isView(value)) {
      for (const inner of Object.values(value)) {
        deepFrozen(inner);
      }
      Object.freeze(value);
    }

    return value;
  }

  it('never changes what it is played with: the content, the tuning, the setup', () => {
    const content = deepFrozen(structuredClone(TEST_CONTENT));
    const was = structuredClone(TEST_CONTENT);
    // A soldier in front of her who fights back, and every weapon of hers fired, emptied and
    // reloaded: her gun held, rockets, grenades until the magazine is out and in again.
    const setup = deepFrozen(
      openGame({
        patrol: [at(0, 0), at(0, -4)],
        content,
        tuning: deepFrozen(structuredClone(TUNING)),
      }),
    );
    const fight = (n: number): GameInput => ({
      ...IDLE,
      pick: n === 60 ? 2 : n === 300 ? 3 : null,
      trigger: { held: n < 60 || n >= 300, pressed: n === 60 || n === 240 },
      reload: n === 320,
      aim: aimAt(at(0, 0)),
    });
    const states = playAll({ setup, input: fight, steps: 600 }).map(({ state }) => state);

    expect(states.at(-1)!.armed).toBe(3);
    expect(Object.keys(states.at(-1)!.weapons).sort()).toEqual(
      [TEST_GRENADE_LAUNCHER.id, TEST_GUN.id, TEST_LAUNCHER.id].sort(),
    );
    expect(content).toEqual(was);
    // Another game of the same setup starts with its own weapons, ready and full.
    expect(createGameState(setup).weapons).toEqual({});
  });
});

describe('her weapons\u2019 lifecycle (phase 3 of the weapon spec)', () => {
  let rapier: RapierModule;

  beforeAll(async () => {
    rapier = await loadPhysics();
  });

  const gun = TEST_GUN.id;
  const lobber = TEST_GRENADE_LAUNCHER.id;
  /** One soldier far off and still, out of the way. */
  const alone = (content?: Content) =>
    openGame({ patrol: [at(8, -12), at(8, -16)], mode: 'frozen', content });

  it('never fires a click kept for her gun once she is down, nor as she comes back', () => {
    // Her gun with a magazine, reloading a long while: a click on it is kept for when it can fire.
    const content: Content = {
      ...TEST_CONTENT,
      weapons: TEST_CONTENT.weapons.map((each) =>
        each.id === gun ? { ...each, magazine: { rounds: 3, reload: 5 } } : each,
      ),
    };
    const setup = alone(content);
    const world = createPhysicsWorld(rapier, { level: setup.level });
    onTestFinished(() => world.dispose());
    // Her grenade launcher in her hand with a round, and little health left.
    let state: GameState = {
      ...createGameState(setup),
      armed: 3,
      vitals: { ...FRESH, health: 10, shield: 0 },
      weapons: {
        [lobber]: { ...READY_WEAPON, magazine: { rounds: 1, loading: null } },
        [gun]: { ...READY_WEAPON, magazine: { rounds: 0, loading: 0 } },
      },
    };
    // A grenade at her feet, then her gun taken up and clicked as it reloads; then nothing.
    const input = (n: number): GameInput => ({
      ...IDLE,
      pick: n === 1 ? 1 : null,
      trigger: { held: false, pressed: n <= 1 },
      aim: aimAt(n === 0 ? at(0, 4) : at(0, -10)),
    });
    const steps: GameStep[] = [];
    for (let n = 0; n < 60 + Math.ceil(VITALS.respawnDelay / STEP) + 30; n++) {
      const step = stepGame(state, {
        input: input(n),
        dt: STEP,
        setup,
        ports: { laser: port(), bodies: world },
      });
      state = step.state;
      steps.push(step);
    }
    const states = steps.map((step) => step.state);
    const down = states.findIndex(({ vitals }) => vitals.downFor !== null);
    const back = states.findIndex(({ vitals }, n) => n > down && vitals.downFor === null);

    // The click came while it reloaded: it clicked, and was kept.
    expect(steps[1].events).toContainEqual(
      expect.objectContaining({ kind: 'sound', cue: expect.objectContaining({ name: 'dryFire' }) }),
    );
    expect(weaponStateOf(states[1].weapons, gun).pending).toBe(1);
    expect(down).toBeGreaterThan(1);
    expect(back).toBeGreaterThan(down);
    // Going down let go of it: its reload called off, the click dropped.
    expect(weaponStateOf(states[down].weapons, gun)).toEqual({
      ...READY_WEAPON,
      magazine: { rounds: 0, loading: null },
    });
    // Nothing but the grenade ever left her: not while down, not once back.
    expect(
      steps.flatMap(({ events }, n) =>
        events.some(({ kind }) => kind === 'playerFired') ? [n] : [],
      ),
    ).toEqual([0]);
    expect(states.slice(down).every((state) => allShots(state).projectiles.length === 0)).toBe(
      true,
    );
  });

  describe('a pick', () => {
    /** Her grenade launcher in her hand, cooling down, reloading, a press kept, a salvo charging. */
    const busy = (setup: GameSetup): GameState => ({
      ...createGameState(setup),
      armed: 3,
      weapons: {
        [lobber]: {
          cooldown: 0.3,
          pending: 1,
          magazine: { rounds: 1, loading: 0.2 },
          charge: null,
          heat: null,
          handling: null,
        },
      },
      salvo: { phase: 'charging', elapsed: 0.2, center: at(0, 0) },
    });
    const pickOnce = (setup: GameSetup, state: GameState, key: GameInput['pick']) =>
      stepGame(state, { input: { ...IDLE, pick: key }, dt: STEP, setup, ports: { laser: port() } });

    it('picks the weapon on the key, and puts the one in her hand away at once: let go of, its salvo dropped', () => {
      const setup = alone();
      const { state, events } = pickOnce(setup, busy(setup), 1);

      expect(state.armed).toBe(1);
      // The fixtures switch at once: it is up in the step it was picked.
      expect(state.switching).toBeNull();
      expect(state.weapons[lobber]).toEqual({
        cooldown: expect.closeTo(0.3 - STEP, 9),
        pending: 0,
        magazine: { rounds: 1, loading: null },
        heat: null,
        handling: null,
        charge: null,
      });
      expect(state.salvo).toEqual(NO_SALVO);
      expect(events).toContainEqual({ kind: 'armed', key: 1 });
    });

    it('is refused while she is down, for the key in her hand, and for a key with nothing on it', () => {
      // Her gun, launcher and grenade launcher: nothing on 4.
      const unarmed = alone(
        carrying(TEST_CONTENT, [TEST_GUN.id, TEST_LAUNCHER.id, TEST_GRENADE_LAUNCHER.id]),
      );
      const down = (setup: GameSetup): GameState => ({
        ...busy(setup),
        vitals: { ...FRESH, health: 0, downFor: 0.5 },
      });
      const refused = [
        pickOnce(alone(), down(alone()), 1),
        pickOnce(alone(), busy(alone()), 3),
        pickOnce(unarmed, busy(unarmed), 4),
      ];

      for (const { state, events } of refused) {
        expect(state.armed).toBe(3);
        expect(state.switching).toBeNull();
        expect(events.filter(({ kind }) => kind === 'armed')).toEqual([]);
      }
      // Up, its kept press is kept: only a pick lets go of it.
      expect(refused[1].state.weapons[lobber].pending).toBe(1);
      expect(refused[2].state.weapons[lobber].pending).toBe(1);
    });
  });
});

describe('her laser on 4, and the firing modes (phase 4 of the weapon spec)', () => {
  let rapier: RapierModule;

  beforeAll(async () => {
    rapier = await loadPhysics();
  });

  const laser = TEST_LASER.id;
  const lobber = TEST_GRENADE_LAUNCHER.id;
  /** One soldier far off and still, out of the way. */
  const alone = (content?: Content) =>
    openGame({ patrol: [at(8, -12), at(8, -16)], mode: 'frozen', content });
  /** The fixtures with the burst rifle as her gun, on 1. */
  const bursting: Content = {
    ...TEST_CONTENT,
    characters: [armedWith(TEST_CONTENT.characters[0], TEST_BURST_RIFLE.id)],
    weapons: [...TEST_CONTENT.weapons, TEST_BURST_RIFLE],
  };

  interface PlayFromParams {
    setup: GameSetup;
    input: (n: number) => GameInput;
    steps: number;
    /** Where it starts: a new game of `setup` unless given. */
    from?: GameState;
  }

  /** `steps` steps of `input` on a real physics world: each step, as it left the game. */
  function playFrom({ setup, input, steps, from }: PlayFromParams): GameStep[] {
    const world = createPhysicsWorld(rapier, { level: setup.level });
    onTestFinished(() => world.dispose());
    const stepped: GameStep[] = [];
    let state = from ?? createGameState(setup);

    for (let n = 0; n < steps; n++) {
      const step = stepGame(state, {
        input: input(n),
        dt: STEP,
        setup,
        ports: { laser: port(), bodies: world },
      });
      state = step.state;
      stepped.push(step);
    }

    return stepped;
  }

  /** The steps that fired a shot, a rocket or a grenade, by their number. */
  const firedAt = (steps: readonly GameStep[]) =>
    steps.flatMap(({ events }, n) =>
      events.some(({ kind }) => kind === 'playerFired') ? [n] : [],
    );

  it('keeps the beam on for as long as the trigger is held with her laser in hand, and only then', () => {
    // Her laser up and held, let go, held again; then her gun taken up, its trigger held.
    const input = (n: number): GameInput =>
      n < 10 || (n >= 20 && n < 30)
        ? { ...IDLE, ...LASING }
        : n >= 30
          ? { ...IDLE, pick: 1, trigger: { held: true, pressed: n === 30 } }
          : IDLE;
    const steps = playFrom({ setup: alone(), input, steps: 40 });
    const on = steps.map(({ state }) => state.laser.beam !== null);

    expect(steps[0].events).toContainEqual({ kind: 'armed', key: 4 });
    expect(on.slice(0, 10).every(Boolean)).toBe(true);
    expect(on.slice(10, 20).some(Boolean)).toBe(false);
    expect(on.slice(20, 30).every(Boolean)).toBe(true);
    // The gun in her hand: the trigger fires it, and the beam is off.
    expect(on.slice(30).some(Boolean)).toBe(false);
    expect(steps[30].state.armed).toBe(1);
    expect(firedAt(steps)[0]).toBe(30);
    // The beam fires no shots: nothing left her before the gun.
    expect(steps.slice(0, 30).every(({ state }) => allShots(state).projectiles.length === 0)).toBe(
      true,
    );
  });

  it('spends a cooldown as its beam comes on: let go and held again, it comes back once that is out', () => {
    const setup = alone();
    const interval = intervalOf(TEST_LASER_FIRE);
    // Held one step, let go one, then held on.
    const input = (n: number): GameInput =>
      n === 1 ? { ...IDLE, pick: 4 } : { ...IDLE, ...LASING };
    const steps = playFrom({ setup, input, steps: 12 });
    const on = steps.map(({ state }) => state.laser.beam !== null);
    const back = on.indexOf(true, 1);

    expect(weaponStateOf(steps[0].state.weapons, laser).cooldown).toBe(interval);
    expect(on.slice(0, 2)).toEqual([true, false]);
    // Not before the cooldown is out, and at once when it is.
    expect(back * STEP).toBeGreaterThanOrEqual(interval - 1e-9);
    expect((back - 1) * STEP).toBeLessThan(interval);
    // Held on, the beam stays on and spends no more: its cooldown runs out under it.
    expect(on.slice(back).every(Boolean)).toBe(true);
    expect(weaponStateOf(steps.at(-1)!.state.weapons, laser).cooldown).toBe(0);
  });

  it('turns the beam off as she goes down, and does not take her laser up while she is down', () => {
    const setup = alone();
    const [lasing] = playFrom({ setup, input: () => ({ ...IDLE, ...LASING }), steps: 1 });
    const down: GameState = {
      ...lasing.state,
      vitals: { ...lasing.state.vitals, health: 0, downFor: 0 },
    };
    const [after] = playFrom({
      setup,
      input: () => ({ ...IDLE, ...LASING }),
      steps: 1,
      from: down,
    });
    const gunDown: GameState = { ...createGameState(setup), vitals: down.vitals };
    const [picked] = playFrom({
      setup,
      input: () => ({ ...IDLE, ...LASING }),
      steps: 1,
      from: gunDown,
    });

    expect(lasing.state.laser.beam).not.toBeNull();
    expect(after.state.laser.beam).toBeNull();
    expect(picked.state.armed).toBe(1);
    expect(picked.state.laser.beam).toBeNull();
  });

  it('fires a burst of as many shots as it says from one press, however long the trigger is held', () => {
    const setup = alone(bursting);
    const interval = intervalOf(TEST_BURST_FIRE);
    const burst = TEST_BURST_FIRE.burst!;
    // Pressed and held a second; then pressed once and let go at once.
    const held = (n: number): GameInput => ({
      ...IDLE,
      trigger: { held: n < 60 || n === 90, pressed: n === 0 || n === 90 },
    });
    const fired = firedAt(playFrom({ setup, input: held, steps: 150 }));
    const first = fired.filter((n) => n < 90);
    const second = fired.filter((n) => n >= 90);

    expect(first).toHaveLength(burst);
    expect(first[0]).toBe(0);
    // A shot each interval, the trigger held or not.
    for (const shots of [first, second]) {
      expect(shots).toHaveLength(burst);
      for (let at = 1; at < shots.length; at++) {
        expect((shots[at] - shots[at - 1]) * STEP).toBeGreaterThanOrEqual(interval - 1e-9);
        expect((shots[at] - shots[at - 1] - 1) * STEP).toBeLessThan(interval);
      }
    }
  });

  it('asks nothing more of a burst pressed again on its way, and drops its rest as it is put away', () => {
    const setup = alone(bursting);
    const burst = TEST_BURST_FIRE.burst!;
    // Pressed, and pressed again two steps on: one burst.
    const twice = (n: number): GameInput => ({
      ...IDLE,
      trigger: { held: false, pressed: n === 0 || n === 2 },
    });
    // Pressed, then her launcher taken up, then her gun again.
    const away = (n: number): GameInput => ({
      ...IDLE,
      pick: n === 2 ? 2 : n === 4 ? 1 : null,
      trigger: { held: false, pressed: n === 0 },
    });
    const awaySteps = playFrom({ setup, input: away, steps: 60 });

    expect(firedAt(playFrom({ setup, input: twice, steps: 60 }))).toHaveLength(burst);
    expect(weaponStateOf(awaySteps[0].state.weapons, TEST_BURST_RIFLE.id).pending).toBe(burst - 1);
    expect(firedAt(awaySteps)).toEqual([0]);
    expect(weaponStateOf(awaySteps[2].state.weapons, TEST_BURST_RIFLE.id).pending).toBe(0);
  });

  it('keeps a click on her automatic grenade launcher, cooling down, for when it can fire', () => {
    const setup = alone();
    const cooldown = 0.3;
    const from: GameState = {
      ...createGameState(setup),
      armed: 3,
      weapons: {
        [lobber]: { ...READY_WEAPON, cooldown, magazine: { rounds: 2, loading: null } },
      },
    };
    const input = (n: number): GameInput => ({
      ...IDLE,
      trigger: { held: false, pressed: n === 0 },
      aim: aimAt(at(0, -4)),
    });
    const steps = playFrom({ setup, input, steps: 40, from });
    const [fired] = firedAt(steps);

    expect(TEST_GRENADE_FIRE.mode).toBe('automatic');
    expect(weaponStateOf(steps[0].state.weapons, lobber).pending).toBe(1);
    expect(fired * STEP).toBeGreaterThanOrEqual(cooldown - STEP - 1e-9);
    expect(fired * STEP).toBeLessThan(cooldown + STEP);
    expect(firedAt(steps)).toEqual([fired]);
    expect(weaponStateOf(steps[fired].state.weapons, lobber).pending).toBe(0);
  });
});

describe('her weapons\u2019 resources (phase 5 of the weapon spec)', () => {
  const laser = TEST_LASER.id;
  const gun = TEST_GUN.id;
  /** One soldier far off and still, out of the way, on `content` (the fixtures unless given). */
  const alone = (content?: Content) =>
    openGame({ patrol: [at(8, -12), at(8, -16)], mode: 'frozen', content });
  /** The fixtures with her laser hot after a second of beam (`TEST_HOT_LASER`), on 4. */
  const hot: Content = {
    ...TEST_CONTENT,
    weapons: TEST_CONTENT.weapons.map((weapon) => (weapon.id === laser ? TEST_HOT_LASER : weapon)),
  };
  /** The fixtures with her gun given a magazine with spare rounds (`TEST_RESERVE`). */
  const spare: Content = {
    ...TEST_CONTENT,
    weapons: TEST_CONTENT.weapons.map((weapon) =>
      weapon.id === gun ? { ...weapon, magazine: TEST_RESERVE } : weapon,
    ),
  };
  const beamSteps = TEST_HEAT.beam / STEP;
  const coolSteps = TEST_HEAT.cool / STEP;

  interface PlayFromParams {
    setup: GameSetup;
    input: (n: number) => GameInput;
    steps: number;
    /** Where it starts: a new game of `setup` unless given. */
    from?: GameState;
  }

  /** `steps` steps of `input`, with no physics engine: each step, as it left the game. */
  function playFrom({ setup, input, steps, from }: PlayFromParams): GameStep[] {
    const stepped: GameStep[] = [];
    let state = from ?? createGameState(setup);

    for (let n = 0; n < steps; n++) {
      const step = stepGame(state, { input: input(n), dt: STEP, setup, ports: { laser: port() } });
      state = step.state;
      stepped.push(step);
    }

    return stepped;
  }

  /** The steps a sound named `name` was heard in, by their number. */
  const heardAt = (steps: readonly GameStep[], name: string) =>
    steps.flatMap(({ events }, n) =>
      events.some((event) => event.kind === 'sound' && event.cue.name === name) ? [n] : [],
    );

  it('keeps her laser held on for its beam time, off and silent while it cools, then on again while held', () => {
    const steps = playFrom({
      setup: alone(hot),
      input: () => ({ ...IDLE, ...LASING }),
      steps: 2 * (beamSteps + coolSteps),
    });
    const on = steps.map(({ state }) => state.laser.beam !== null);

    expect(on.slice(0, beamSteps).every(Boolean)).toBe(true);
    expect(on.slice(beamSteps, beamSteps + coolSteps).some(Boolean)).toBe(false);
    expect(on.slice(beamSteps + coolSteps, 2 * beamSteps + coolSteps).every(Boolean)).toBe(true);
    // It overheats, and goes off, in the step after its last of beam, and is heard to.
    expect(heardAt(steps, 'laserOverheat')).toEqual([beamSteps, 2 * beamSteps + coolSteps]);
    expect(heardAt(steps, 'laserOff')).toEqual(heardAt(steps, 'laserOverheat'));
    expect(heardAt(steps, 'laserOn')).toEqual([0, beamSteps + coolSteps]);
    // Overheated, its phase says so, and the HUD's report.
    const cooling = steps[beamSteps + 1].state;
    expect(weaponStateOf(cooling.weapons, laser).heat?.overheated).toBe(true);
    expect(herHeats(alone(hot), cooling)[4]).toEqual(weaponStateOf(cooling.weapons, laser).heat);
    // A step of cooling still to go in its last step off; cold in the step it comes back on.
    expect(
      weaponStateOf(steps[beamSteps + coolSteps - 1].state.weapons, laser).heat?.level,
    ).toBeCloseTo(STEP / TEST_HEAT.cool);
    expect(weaponStateOf(steps[beamSteps + coolSteps].state.weapons, laser).heat).toBeNull();
  });

  it('does nothing for a press while it is overheated: no beam, no click', () => {
    const setup = alone(hot);
    const pressAt = beamSteps + 5;
    // Held until it overheats, let go, pressed again while it cools.
    const input = (n: number): GameInput =>
      n <= beamSteps
        ? { ...IDLE, ...LASING }
        : n === pressAt
          ? { ...IDLE, trigger: { held: true, pressed: true } }
          : IDLE;
    const steps = playFrom({ setup, input, steps: beamSteps + 10 });

    expect(steps[pressAt].state.laser.beam).toBeNull();
    expect(steps[pressAt].events.filter(({ kind }) => kind === 'sound')).toEqual([]);
  });

  it('cools put away, and comes back cold from going down', () => {
    const setup = alone(hot);
    const held = playFrom({ setup, input: () => ({ ...IDLE, ...LASING }), steps: beamSteps + 1 });
    const overheated = held.at(-1)!.state;
    const away = playFrom({
      setup,
      input: (n) => (n === 0 ? { ...IDLE, pick: 1 } : IDLE),
      steps: coolSteps,
      from: overheated,
    });
    const down: GameState = {
      ...overheated,
      vitals: { ...overheated.vitals, health: 0, downFor: VITALS.respawnDelay - STEP / 2 },
    };
    const [back] = playFrom({ setup, input: () => IDLE, steps: 1, from: down });

    expect(weaponStateOf(overheated.weapons, laser).heat?.overheated).toBe(true);
    expect(away.at(-1)!.state.armed).toBe(1);
    expect(weaponStateOf(away.at(-1)!.state.weapons, laser).heat).toBeNull();
    expect(back.events).toContainEqual({ kind: 'respawned' });
    expect(weaponStateOf(back.state.weapons, laser).heat).toBeNull();
  });

  it('never heats a laser without one: held on, its beam stays on', () => {
    const steps = playFrom({ setup: alone(), input: () => ({ ...IDLE, ...LASING }), steps: 300 });

    expect(steps.every(({ state }) => state.laser.beam !== null)).toBe(true);
    expect(heardAt(steps, 'laserOverheat')).toEqual([]);
    expect(weaponStateOf(steps.at(-1)!.state.weapons, laser).heat).toBeNull();
  });

  it('fires her magazine and its spare rounds, reloading as it empties, then clicks: R reloads no more', () => {
    const setup = alone(spare);
    const held = playFrom({
      setup,
      input: (n) => ({ ...IDLE, trigger: { held: true, pressed: n === 0 } }),
      steps: 400,
    });
    const dry = held.at(-1)!.state;
    const [reloadKey] = playFrom({
      setup,
      input: () => ({ ...IDLE, reload: true }),
      steps: 1,
      from: dry,
    });
    const [press] = playFrom({
      setup,
      input: () => ({ ...IDLE, trigger: { held: true, pressed: true } }),
      steps: 1,
      from: reloadKey.state,
    });

    expect(
      held.filter(({ events }) => events.some(({ kind }) => kind === 'playerFired')),
    ).toHaveLength(TEST_RESERVE.rounds + (TEST_RESERVE.reserve ?? 0));
    // Two reloads: three spare rounds, then the last one.
    expect(heardAt(held, 'reload')).toHaveLength(2);
    expect(heardAt(held, 'reloaded')).toHaveLength(2);
    expect(magazineIn(dry, gun)).toEqual({ rounds: 0, loading: null, spare: 0 });
    expect(heardAt([reloadKey], 'reload')).toEqual([]);
    expect(magazineIn(reloadKey.state, gun)).toEqual(magazineIn(dry, gun));
    expect(heardAt([press], 'dryFire')).toEqual([0]);
    expect(herMagazines(setup, press.state)[1]?.magazine).toEqual({
      rounds: 0,
      loading: null,
      spare: 0,
    });
  });

  it('comes back from going down with its spare rounds whole', () => {
    const setup = alone(spare);
    const dry: GameState = {
      ...createGameState(setup),
      weapons: { [gun]: { ...READY_WEAPON, magazine: { rounds: 0, loading: null, spare: 0 } } },
      vitals: { ...FRESH, health: 0, downFor: VITALS.respawnDelay - STEP / 2 },
    };
    const [back] = playFrom({ setup, input: () => IDLE, steps: 1, from: dry });

    expect(back.events).toContainEqual({ kind: 'respawned' });
    expect(herMagazines(setup, back.state)[1]?.magazine).toEqual({
      rounds: TEST_RESERVE.rounds,
      loading: null,
      spare: TEST_RESERVE.reserve,
    });
  });
});

describe('her hitscan gun (phase 7 of the weapon spec)', () => {
  /** The fixtures with her gun hitting at once, on 1. */
  const hitscanning: Content = {
    ...TEST_CONTENT,
    characters: [armedWith(TEST_CONTENT.characters[0], TEST_HITSCAN_GUN.id)],
    weapons: [...TEST_CONTENT.weapons, TEST_HITSCAN_GUN],
  };
  /** A soldier standing still 6 m in front of her, at (0, 0), and her gun as `content` has it. */
  const facing = (content: Content) =>
    openGame({ patrol: [at(0, 0), at(0, -4)], mode: 'frozen', content });
  /** One press on the soldier's chest, at the first step. */
  const pressOnce = (n: number): GameInput => ({
    ...IDLE,
    trigger: { held: false, pressed: n === 0 },
    aim: aimAt({ x: 0, y: 1, z: 0 }),
  });

  /** `steps` steps of `input` on `setup`: each step, as it left the game. */
  function playSteps(setup: GameSetup, input: (n: number) => GameInput, steps: number) {
    const stepped: GameStep[] = [];
    let state = createGameState(setup);

    for (let n = 0; n < steps; n++) {
      const step = stepGame(state, { input: input(n), dt: STEP, setup, ports: { laser: port() } });
      state = step.state;
      stepped.push(step);
    }

    return stepped;
  }

  it('hits the enemy in the step she fires, its damage taken off, where her flying shot lands steps later', () => {
    const setup = facing(hitscanning);
    const [first] = playSteps(setup, pressOnce, 1);
    const [before] = createGameState(setup).enemies;
    const [hit] = first.state.enemies;
    const [tracer] = allShots(first.state).tracers;

    expect(hit.health).toBe(before.health - TEST_GUN.tuning.damage);
    expect(allShots(first.state).projectiles).toEqual([]);
    // Its tracer from her muzzle to the soldier's front, where its flash is.
    expect(tracer.to.z).toBeCloseTo(enemyBox(hit.position).max.z);
    expect(allShots(first.state).impacts.map(({ position }) => position)).toEqual([tracer.to]);
    expect(first.events).toContainEqual({ kind: 'playerFired', recoil: null });
    expect(
      first.events.some((event) => event.kind === 'sound' && event.cue.name === 'playerShot'),
    ).toBe(true);

    const flying = playSteps(facing(TEST_CONTENT), pressOnce, 60);
    const landed = flying.findIndex(({ state }) => state.enemies[0].health < before.health);
    expect(landed).toBeGreaterThan(0);
    expect(flying[landed].state.enemies[0].health).toBe(before.health - TEST_GUN.tuning.damage);
  });

  it('reads nothing of a tracer: a game whose tracers are taken away plays the same', () => {
    const setup = facing(hitscanning);
    const held = (n: number): GameInput => ({
      ...IDLE,
      trigger: { held: n < 90, pressed: n === 0 },
      aim: aimAt({ x: 0, y: 1 + 0.3 * Math.sin(n / 5), z: 0 }),
    });
    let kept = createGameState(setup);
    let bare = kept;
    let drawn = 0;

    for (let n = 0; n < 120; n++) {
      kept = stepGame(kept, { input: held(n), dt: STEP, setup, ports: { laser: port() } }).state;
      drawn += allShots(kept).tracers.length;
      bare = stepGame(bare, { input: held(n), dt: STEP, setup, ports: { laser: port() } }).state;
      bare = withoutTracers(bare);
    }

    expect(drawn).toBeGreaterThan(0);
    expect(withoutTracers(bare)).toEqual(withoutTracers(kept));
  });

  it('fires from her muzzle where the step moved her as she runs, and moves her the same firing or not', () => {
    const setup = openGame({
      patrol: [at(8, -12), at(8, -16)],
      mode: 'frozen',
      content: hitscanning,
    });
    const floor = at(-4, -10);
    /** Running ahead and to the side, the trigger held on the floor ahead or not. */
    const running = (firing: boolean) => (n: number) => ({
      ...IDLE,
      intent: { ...IDLE.intent, forward: 1, strafe: 1 },
      trigger: { held: firing, pressed: firing && n === 0 },
      aim: aimAt(floor),
    });
    const fired = playSteps(setup, running(true), 40);
    const still = playSteps(setup, running(false), 40);
    const aim = aimAt(floor);
    const target = aimPoint({
      origin: aim.origin,
      direction: aim.direction,
      level: setup.level,
      minDistance: aim.near,
    });
    const shots = fired.flatMap(({ state }, n) =>
      allShots(state)
        .tracers.filter(({ age }) => age === 0)
        .map((tracer) => ({ n, tracer })),
    );

    expect(shots.length).toBeGreaterThan(3);
    for (const { n, tracer } of shots) {
      const feet = fired[n].state.player.position;
      const startedAt =
        n === 0 ? createGameState(setup).player.position : fired[n - 1].state.player.position;

      // From the muzzle where she is at the end of her move, not where the step found her.
      expect(tracer.from).toEqual(muzzleFor(feet, target, setup.carried[0].hold));
      expect(Math.hypot(feet.x - startedAt.x, feet.z - startedAt.z)).toBeGreaterThan(0.01);
    }
    // Firing moves her not at all: she runs exactly as she does with the trigger let go.
    expect(fired.map(({ state }) => state.player)).toEqual(still.map(({ state }) => state.player));
  });
});

describe('her weapon fired on a charge (the PTR41)', () => {
  const { id } = TEST_CHARGED_RIFLE;
  /** The fixtures with her charged rifle on 1 and her gun on 2. */
  const charging: Content = carrying(
    { ...TEST_CONTENT, weapons: [...TEST_CONTENT.weapons, TEST_CHARGED_RIFLE] },
    [id, TEST_GUN.id],
  );
  /** Steps a charge takes to fill: 30, for its half a second. */
  const FULL = Math.round(TEST_CHARGE.duration / STEP);
  /** Where the soldier's chest is: it stands still 6 m in front of her. */
  const CHEST: Vec3 = { x: 0, y: 1, z: 0 };
  /** A soldier standing still 6 m in front of her, at (0, 0), on `tuning`. */
  const facing = (tuning: Tuning = TUNING) =>
    openGame({ patrol: [at(0, 0), at(0, -4)], mode: 'frozen', content: charging, tuning });

  interface PullingParams {
    /** The steps it is pressed in: the first unless given. */
    presses?: number[];
    /** Steps it is held from each press, the press counted. */
    held: number;
  }

  /** The trigger pressed at the steps of `presses` and held for `held` steps from each. */
  const pulling =
    ({ presses = [0], held }: PullingParams) =>
    (n: number): Trigger => {
      // Steps since the last press (none yet: never).
      const since = Math.min(...presses.filter((press) => press <= n).map((press) => n - press));

      return { held: since < held, pressed: presses.includes(n), released: since === held };
    };

  interface PlayStepsParams {
    trigger: (n: number) => Trigger;
    /** Where she aims each step: the soldier's chest unless given. */
    aim?: (n: number) => AimRay;
    steps: number;
    /** Where it starts: a new game of `setup` unless given. */
    from?: GameState;
  }

  /** `steps` steps on `setup`, her charged rifle in her hand: each step, as it left the game. */
  function playSteps(setup: GameSetup, { trigger, aim, steps, from }: PlayStepsParams): GameStep[] {
    const stepped: GameStep[] = [];
    let state = from ?? createGameState(setup);

    for (let n = 0; n < steps; n++) {
      const step = stepGame(state, {
        input: { ...IDLE, trigger: trigger(n), aim: aim?.(n) ?? aimAt(CHEST), pick: 1 },
        dt: STEP,
        setup,
        ports: { laser: port() },
      });
      state = step.state;
      stepped.push(step);
    }

    return stepped;
  }

  /** The steps it fired in. */
  const firedIn = (stepped: readonly GameStep[]) =>
    stepped.flatMap(({ events }, n) =>
      events.some(({ kind }) => kind === 'playerFired') ? [n] : [],
    );

  it('charges while it is held, and fires by itself, once, in the step it is full', () => {
    const setup = facing();
    const stepped = playSteps(setup, { trigger: pulling({ held: FULL * 4 }), steps: FULL * 4 });
    const [before] = createGameState(setup).enemies;

    expect(firedIn(stepped)).toEqual([FULL - 1]);
    // Filling a step at a time, its laser on, until the step it fires.
    for (let n = 0; n < FULL - 1; n++) {
      expect(stepped[n].state.charging).toEqual({
        weapon: id,
        share: expect.closeTo((n + 1) / FULL, 9),
        laser: expect.objectContaining({ striking: true }),
        locked: null,
      });
      expect(chargeOf(stepped[n].state)).toBeCloseTo((n + 1) / FULL, 9);
    }
    // Whole in that step, its laser off; and nothing after.
    expect(stepped[FULL - 1].state.charging).toEqual({
      weapon: id,
      share: 1,
      laser: null,
      locked: null,
    });
    expect(stepped.slice(FULL).every(({ state }) => state.charging === null)).toBe(true);
    expect(chargeOf(stepped[FULL].state)).toBe(0);
    // A hitscan shot: the soldier hit in that step, and down, its 100 more than the soldier has.
    expect(TEST_CHARGED_RIFLE.tuning.damage).toBeGreaterThan(before.health);
    expect(stepped[FULL - 2].state.enemies[0].health).toBe(before.health);
    expect(stepped[FULL - 1].state.enemies[0].health).toBe(0);
    expect(stepped[FULL - 1].events).toContainEqual(
      expect.objectContaining({
        kind: 'sound',
        cue: expect.objectContaining({ name: 'chargedShot' }),
      }),
    );
  });

  it('spends its round as it fires, and recovers in its reload: held on, it fires no more', () => {
    const setup = facing();
    const stepped = playSteps(setup, { trigger: pulling({ held: 300 }), steps: 300 });
    const reloadSteps = Math.round(TEST_ONE_ROUND.reload / STEP);

    expect(firedIn(stepped)).toEqual([FULL - 1]);
    expect(stepped[FULL - 1].state.weapons[id].magazine?.rounds).toBe(0);
    expect(reloadingInHand(setup, stepped[FULL].state)).not.toBeNull();
    // Ready again, the trigger still held: nothing charges until it is pressed again.
    expect(reloadingInHand(setup, stepped[FULL + reloadSteps + 5].state)).toBeNull();
    expect(stepped.slice(FULL).every(({ state }) => state.charging === null)).toBe(true);
  });

  it('charges again on a new press once it has recovered, and not on one while it reloads', () => {
    const setup = facing();
    const again = FULL + Math.round(TEST_ONE_ROUND.reload / STEP) + 10;
    const stepped = playSteps(setup, {
      trigger: pulling({ presses: [0, FULL + 10, again], held: FULL }),
      steps: again + FULL + 5,
    });

    // The press while it reloads is lost; the one after fires a full charge later.
    expect(firedIn(stepped)).toEqual([FULL - 1, again + FULL - 1]);
  });

  it('fires nothing let go of before it is full: no round spent, its charge gone, its laser off', () => {
    const setup = facing();
    const stepped = playSteps(setup, { trigger: pulling({ held: FULL - 5 }), steps: FULL * 3 });
    const [before] = createGameState(setup).enemies;
    const last = stepped.at(-1)!.state;

    expect(firedIn(stepped)).toEqual([]);
    expect(stepped[FULL - 6].state.charging).not.toBeNull();
    expect(stepped[FULL - 5].state.charging).toBeNull();
    expect(chargeOf(stepped[FULL - 5].state)).toBe(0);
    expect(weaponStateOf(last.weapons, id)).toEqual(READY_WEAPON);
    expect(last.enemies[0].health).toBe(before.health);
    expect(allShots(last).tracers).toEqual([]);
  });

  it('fires when it is let go of in the very step it is full: the full charge wins', () => {
    const stepped = playSteps(facing(), { trigger: pulling({ held: FULL - 1 }), steps: FULL * 2 });

    expect(stepped[FULL - 1].state.charging?.share).toBe(1);
    expect(firedIn(stepped)).toEqual([FULL - 1]);
  });

  it('shows its laser from her muzzle along her aim as it moves, and fires where it points then', () => {
    // Swinging her aim across the soldier and off it as she charges.
    const swing = (n: number) => aimAt({ x: 1.2 * Math.sin(n / 4), y: 1, z: 0 });
    const stepped = playSteps(facing(), {
      trigger: pulling({ held: FULL }),
      aim: swing,
      steps: FULL,
    });
    // The same game with a charge twice as long: in the step the first fires, the second still
    // shows its laser, for the same aim from the same place.
    const longer = playSteps(
      facing({
        ...TUNING,
        charges: { [id]: { duration: TEST_CHARGE.duration * 2, aimArea: TEST_CHARGE.aimArea } },
      }),
      { trigger: pulling({ held: FULL }), aim: swing, steps: FULL },
    );
    const ends = stepped.slice(0, FULL - 1).map(({ state }) => state.charging!.laser!.end);
    const [tracer] = allShots(stepped[FULL - 1].state).tracers;
    const shown = longer[FULL - 1].state.charging!.laser!;

    // It follows her aim: no two steps' ends alike, some on the soldier and some on the floor
    // past it.
    expect(new Set(ends.map(({ x, z }) => `${x.toFixed(4)} ${z.toFixed(4)}`)).size).toBe(
      ends.length,
    );
    expect(ends.some(({ z }) => z > -1)).toBe(true);
    expect(ends.some(({ z }) => z < -1)).toBe(true);
    // The shot leaves from where the laser does, to where it pointed in that step.
    expect(tracer.from).toEqual(shown.origin);
    expect(tracer.to.x).toBeCloseTo(shown.end.x, 9);
    expect(tracer.to.y).toBeCloseTo(shown.end.y, 9);
    expect(tracer.to.z).toBeCloseTo(shown.end.z, 9);
  });

  it('locks its laser and its shot onto a soldier within its aim area, where without one they miss', () => {
    /** Her charged rifle with an aim area of 8°. */
    const locking: WeaponDefinition = {
      ...TEST_CHARGED_RIFLE,
      charge: { ...TEST_CHARGE, aimArea: 8 },
    };
    const lockingContent = carrying(
      { ...TEST_CONTENT, weapons: [...TEST_CONTENT.weapons, locking] },
      [id, TEST_GUN.id],
    );
    // Aimed 1.1 m to the side of the soldier's chest: about 7° off its middle, clear of its body.
    const aside = () => aimAt({ x: 1.1, y: 1, z: 0 });
    const play = (content: Content) =>
      playSteps(
        openGame({ patrol: [at(0, 0), at(0, -4)], mode: 'frozen', content, tuning: TUNING }),
        { trigger: pulling({ held: FULL }), aim: aside, steps: FULL },
      );
    const locked = play(lockingContent);
    const free = play(charging);
    const [soldier] = locked[0].state.enemies;
    const body = enemyBox(soldier.position);
    const ends = locked.slice(0, FULL - 1).map(({ state }) => state.charging!);

    // Locked onto it all the way, its laser ending on its body, and its shot hitting it.
    expect(ends.every(({ locked: on }) => on === soldier.id)).toBe(true);
    for (const { laser } of ends) {
      expect(laser!.end.x).toBeGreaterThanOrEqual(body.min.x - 1e-9);
      expect(laser!.end.x).toBeLessThanOrEqual(body.max.x + 1e-9);
    }
    expect(locked[FULL - 1].state.enemies[0].health).toBe(0);
    // Without an aim area the same aim goes past it, to the floor beyond.
    expect(free.slice(0, FULL - 1).every(({ state }) => state.charging!.locked === null)).toBe(
      true,
    );
    expect(free[FULL - 2].state.charging!.laser!.end.z).toBeLessThan(body.min.z);
    expect(free[FULL - 1].state.enemies[0].health).toBe(soldier.health);
    // Her aim is hers: locked or not, she turns and moves the same.
    expect(locked.map(({ state }) => state.player)).toEqual(free.map(({ state }) => state.player));
  });

  it('gives the HUD its aim area, as tuned, while it is in her hand, and none for her gun', () => {
    const setup = facing({
      ...TUNING,
      charges: { [id]: { duration: TEST_CHARGE.duration, aimArea: 4.5 } },
    });
    const state = createGameState(setup);

    expect(aimAreaOf(setup, state)).toBe(4.5);
    expect(aimAreaOf(setup, { armed: 2 })).toBe(0);
    // As it comes in its file without a tuning of its own: TEST_CHARGE has none.
    expect(aimAreaOf(facing(), state)).toBe(TEST_CHARGE.aimArea);
  });

  it('drops its charge unfired as she switches away or goes down', () => {
    const setup = facing();
    const [, , mid] = playSteps(setup, { trigger: pulling({ held: FULL }), steps: 3 });
    const switched = stepGame(mid.state, {
      input: { ...IDLE, trigger: { held: true, pressed: false }, aim: aimAt(CHEST), pick: 2 },
      dt: STEP,
      setup,
      ports: { laser: port() },
    });
    const down: GameState = {
      ...mid.state,
      vitals: { ...mid.state.vitals, health: 0, downFor: 0 },
    };
    const downed = playSteps(setup, {
      trigger: () => ({ held: true, pressed: false }),
      steps: FULL * 2,
      from: down,
    });

    expect(mid.state.charging).not.toBeNull();
    expect(switched.state.charging).toBeNull();
    expect(weaponStateOf(switched.state.weapons, id).charge).toBeNull();
    expect(downed[0].state.charging).toBeNull();
    expect(firedIn(downed)).toEqual([]);
  });

  it('charges in silence: its shot is the one sound it makes', () => {
    /** What each step played: its sounds by name, and the loops it kept sounding. */
    const heard = (stepped: readonly GameStep[]) =>
      stepped.map(({ events }) => [
        ...events.flatMap((event) => (event.kind === 'sound' ? [event.cue.name] : [])),
        ...events.flatMap((event) =>
          event.kind === 'loop' && event.tone !== null ? [event.name] : [],
        ),
      ]);
    const fired = heard(playSteps(facing(), { trigger: pulling({ held: FULL }), steps: FULL }));
    const letGo = heard(playSteps(facing(), { trigger: pulling({ held: 10 }), steps: 13 }));

    expect(fired.slice(0, FULL - 1).every((sounds) => sounds.length === 0)).toBe(true);
    expect(fired[FULL - 1]).toContain('chargedShot');
    expect(letGo.every((sounds) => sounds.length === 0)).toBe(true);
  });

  it('warns the enemies: a soldier fighting gets out of its laser’s line', () => {
    // A soldier fighting 8 m in front of her, and a charge that lasts, so its laser stays on it.
    const setup = openGame({
      patrol: [at(0, -2), at(1, -2)],
      mode: 'fighting',
      content: charging,
      tuning: { ...TUNING, charges: { [id]: { duration: 5, aimArea: TEST_CHARGE.aimArea } } },
    });
    const chest = () => aimAt({ x: 0, y: 1, z: -2 });
    const warned = playSteps(setup, { trigger: pulling({ held: 180 }), aim: chest, steps: 120 });
    const calm = playSteps(setup, {
      trigger: () => ({ held: false, pressed: false }),
      aim: chest,
      steps: 120,
    });
    // Its line as it is at the end, and where the soldier is then, with it on or never.
    const { origin, end } = warned.at(-1)!.state.charging!.laser!;
    const fromLaser = (stepped: readonly GameStep[]) =>
      distanceToLine(stepped.at(-1)!.state.enemies[0].position, origin, end);

    expect(fromLaser(warned)).toBeGreaterThanOrEqual(ENEMY.beamRoom - 0.1);
    expect(fromLaser(calm)).toBeLessThan(ENEMY.beamRoom);
  });
});

describe('her gun as it handles (phase 9 of the weapon spec)', () => {
  /** Her gun hitting at once (out to 30 m), and handling as the fixtures' `TEST_HANDLING`. */
  const HANDLED: WeaponDefinition = { ...TEST_HANDLING_GUN, hitscan: TEST_HITSCAN };
  /** Her gun as `changes` make its handling. */
  const handling = (changes: Partial<HandlingTuning>): WeaponDefinition => ({
    ...HANDLED,
    handling: { ...TEST_HANDLING, ...changes },
  });
  /** Kicking straight up, a degree a shot, and never spreading: where each shot goes is exact. */
  const CLIMBING = handling({ spread: 0, bloom: 0, moving: 0, jumping: 0, horizontal: 0 });
  /** The crosshair's point: the floor 16 m ahead of her. */
  const FLOOR = at(0, -10);

  interface HandledGameParams {
    weapon?: WeaponDefinition;
    seed?: number;
    tuning?: Tuning;
  }

  /** An open floor, a soldier standing far off to the side, and `weapon` in her hand on 1. */
  function handledGame({ weapon = HANDLED, seed, tuning }: HandledGameParams = {}): GameSetup {
    return openGame({
      patrol: [at(25, -25), at(25, -30)],
      mode: 'frozen',
      seed,
      tuning,
      content: {
        ...TEST_CONTENT,
        characters: [armedWith(TEST_CONTENT.characters[0], weapon.id)],
        weapons: [...TEST_CONTENT.weapons, weapon],
      },
    });
  }

  /** The trigger held at the crosshair's point from the first step, for `steps` steps. */
  const holding =
    (steps: number) =>
    (n: number): GameInput => ({
      ...IDLE,
      trigger: { held: n < steps, pressed: n === 0 },
      aim: aimAt(FLOOR),
    });

  /** `steps` steps of `input` on `setup`: each step, as it left the game. */
  function playSteps(setup: GameSetup, input: (n: number) => GameInput, steps: number) {
    const stepped: GameStep[] = [];
    let state = createGameState(setup);

    for (let n = 0; n < steps; n++) {
      const step = stepGame(state, { input: input(n), dt: STEP, setup, ports: { laser: port() } });
      state = step.state;
      stepped.push(step);
    }

    return stepped;
  }

  /** Every shot fired, in order: the tracers each step began. */
  const shotsIn = (steps: readonly GameStep[]): Tracer[] =>
    steps.flatMap(({ state }) => allShots(state).tracers.filter(({ age }) => age === 0));

  /** Degrees between two directions. */
  const degreesBetween = (a: Vec3, b: Vec3) =>
    (Math.acos(Math.min(1, dot(unit(a) ?? a, unit(b) ?? b))) * 180) / Math.PI;

  /** Her handling now, as her gun's record has it. */
  const thrownOff = (state: GameState) => weaponStateOf(state.weapons, HANDLED.id).handling;

  it('sends her first shot within its spread at rest round the crosshair’s point, and kicks her aim', () => {
    const [first] = playSteps(handledGame(), holding(1), 1);
    const [tracer] = allShots(first.state).tracers;

    expect(degreesBetween(sub(tracer.to, tracer.from), sub(FLOOR, tracer.from))).toBeLessThan(
      TEST_HANDLING.spread + 1e-9,
    );
    expect(thrownOff(first.state)?.up).toBe(TEST_HANDLING.vertical);
    expect(thrownOff(first.state)?.bloom).toBe(TEST_HANDLING.bloom);

    // With no spread, right on it, as a gun that does not handle.
    const [exact] = playSteps(handledGame({ weapon: CLIMBING }), holding(1), 1);
    expect(allShots(exact.state).tracers[0].to.x).toBeCloseTo(FLOOR.x, 9);
    expect(allShots(exact.state).tracers[0].to.z).toBeCloseTo(FLOOR.z, 9);
  });

  it('climbs as a burst is held: each shot up the aim turned by the kicks before it', () => {
    const setup = handledGame({ weapon: CLIMBING });
    const sent = shotsIn(playSteps(setup, holding(60), 60));
    const ray = aimAt(FLOOR);

    // 500 a minute: a shot every 8 steps.
    expect(sent).toHaveLength(8);
    sent.forEach(({ from, to }, shot) => {
      const aimedAt = aimPoint({
        origin: ray.origin,
        direction: turnAim(ray.direction, { up: shot * CLIMBING.handling!.vertical, right: 0 }),
        level: setup.level,
        minDistance: ray.near,
      });

      // To a ten-thousandth of a degree: what the arc cosine of two near directions keeps.
      expect(degreesBetween(sub(to, from), sub(aimedAt, from))).toBeLessThan(1e-4);
    });
    // Up and up: past the horizon by the end, where the floor no longer stops it.
    expect(sent.at(-1)!.to.y).toBeGreaterThan(sent[0].to.y);
  });

  it('keeps her shots on the crosshair’s point as she pulls the mouse down against the climb', () => {
    const setup = handledGame({ weapon: CLIMBING });
    let state = createGameState(setup);
    const sent: Tracer[] = [];

    for (let n = 0; n < 60; n++) {
      const ray = aimAt(FLOOR);
      // She pulls down as far as it has kicked her up.
      const down = -(thrownOff(state)?.up ?? 0);
      const input: GameInput = {
        ...IDLE,
        trigger: { held: true, pressed: n === 0 },
        aim: { ...ray, direction: turnAim(ray.direction, { up: down, right: 0 }) },
      };
      state = stepGame(state, { input, dt: STEP, setup, ports: { laser: port() } }).state;
      sent.push(...allShots(state).tracers.filter(({ age }) => age === 0));
    }

    expect(sent).toHaveLength(8);
    for (const { to } of sent) {
      expect(to.x).toBeCloseTo(FLOOR.x, 6);
      expect(to.z).toBeCloseTo(FLOOR.z, 6);
    }
  });

  it('comes back once she lets go, never while she holds on', () => {
    const steps = playSteps(handledGame({ weapon: CLIMBING }), holding(40), 120);
    const ups = steps.map(({ state }) => thrownOff(state)?.up ?? 0);

    // Held: shots at steps 0, 8, … 32, each a degree up, and nothing comes back between them.
    for (let n = 1; n < 40; n++) {
      expect(ups[n]).toBeGreaterThanOrEqual(ups[n - 1]);
    }
    expect(ups[39]).toBe(5);
    // Let go at 40, as its last cooldown runs out: from 41 on, 5° back at 10° a second, 30 steps.
    expect(ups[40]).toBe(5);
    expect(ups[41]).toBeLessThan(5);
    expect(ups.findIndex((up, n) => n > 40 && up === 0)).toBe(70);
    expect(thrownOff(steps[70].state)).toBeNull();
    // And the view, turned by it, is level again.
    expect(aimTurnOf(handledGame({ weapon: CLIMBING }), steps[39].state)).toEqual({
      up: 5,
      right: 0,
    });
    expect(aimTurnOf(handledGame({ weapon: CLIMBING }), steps[70].state)).toBeNull();
  });

  it('opens wider as she walks, and wider still in the air: what the crosshair shows', () => {
    const setup = handledGame();
    const [standing] = playSteps(setup, () => IDLE, 1);
    const walking = playSteps(
      setup,
      () => ({ ...IDLE, intent: { ...IDLE.intent, forward: 1 } }),
      30,
    ).at(-1)!;
    // Shift held: she runs, at her full speed.
    const running = playSteps(
      setup,
      () => ({ ...IDLE, intent: { ...IDLE.intent, forward: 1 }, run: true }),
      30,
    ).at(-1)!;
    const jumping = playSteps(
      setup,
      (n) => ({ ...IDLE, intent: { ...IDLE.intent, jump: n === 0 } }),
      10,
    ).at(-1)!;

    expect(spreadOf(setup, standing.state)).toBe(TEST_HANDLING.spread);
    // As a share of her full speed: walking, half of it.
    const { speed, walkSpeed } = TEST_TUNING.characters['test-player'];
    expect(spreadOf(setup, walking.state)).toBeCloseTo(
      TEST_HANDLING.spread + (TEST_HANDLING.moving * walkSpeed) / speed,
    );
    expect(spreadOf(setup, running.state)).toBeCloseTo(TEST_HANDLING.spread + TEST_HANDLING.moving);
    expect(jumping.state.player.grounded).toBe(false);
    expect(spreadOf(setup, jumping.state)).toBe(TEST_HANDLING.spread + TEST_HANDLING.jumping);
    // Her launcher in her hand: no spread, and nothing to turn the view by.
    expect(spreadOf(setup, { ...standing.state, armed: 2 })).toBe(0);
    expect(aimTurnOf(setup, { ...standing.state, armed: 2 })).toBeNull();
  });

  it('sends a shot in the air within its wider cone, and none of a held burst wider than its most', () => {
    const setup = handledGame({ weapon: handling({ vertical: 0, horizontal: 0 }) });
    const most = TEST_HANDLING.spread + TEST_HANDLING.maxBloom + TEST_HANDLING.jumping;
    const leaping = (n: number): GameInput => ({
      ...holding(90)(n),
      intent: { ...IDLE.intent, jump: n === 0 },
    });
    const sent = shotsIn(playSteps(setup, leaping, 90));

    expect(sent.length).toBeGreaterThan(8);
    for (const { from, to } of sent) {
      expect(degreesBetween(sub(to, from), sub(FLOOR, from))).toBeLessThan(most + 1e-6);
    }
    // Some leave wider than it would standing still and settled.
    expect(
      sent.some(
        ({ from, to }) => degreesBetween(sub(to, from), sub(FLOOR, from)) > TEST_HANDLING.spread,
      ),
    ).toBe(true);
  });

  it('replays the same, and another seed sends her shots elsewhere', () => {
    const sentOn = (setup: GameSetup) =>
      shotsIn(playSteps(setup, holding(60), 60)).map(({ to }) => to);

    expect(sentOn(handledGame())).toEqual(sentOn(handledGame()));
    expect(sentOn(handledGame({ seed: 2 }))).not.toEqual(sentOn(handledGame()));
  });

  /** She walks, jumps and fires in bursts at the crosshair's point. */
  const busy = (n: number): GameInput => ({
    ...IDLE,
    intent: { forward: n % 60 < 30 ? 1 : 0, strafe: 0, turn: 0, jump: n % 90 === 10 },
    trigger: { held: n % 50 < 35, pressed: n % 50 === 0 },
    aim: aimAt(FLOOR),
  });

  it('plays the same whatever is drawn of its recoil: its kick and the view’s none, or the most', () => {
    const drawn: WeaponDefinition = { ...HANDLED, recoil: TEST_RECOIL };
    const kicking = (recoil: RecoilTuning) =>
      handledGame({
        weapon: drawn,
        tuning: { ...TUNING, recoils: { ...TUNING.recoils, [drawn.id]: recoil } },
      });
    const none = playSteps(kicking({ kick: 0, climb: 0, view: 0, settle: 0.05 }), busy, 300);
    const most = playSteps(kicking({ kick: 0.3, climb: 30, view: 5, settle: 1 }), busy, 300);
    /** A step, but for the recoil its shots carry out to be drawn. */
    const played = ({ state, events, cameraYaw }: GameStep) => ({
      state,
      cameraYaw,
      events: events.map((event) =>
        event.kind === 'playerFired' ? { ...event, recoil: null } : event,
      ),
    });

    expect(most.map(played)).toEqual(none.map(played));
    expect(
      none.flatMap(({ events }) => events).filter(({ kind }) => kind === 'playerFired').length,
    ).toBeGreaterThan(10);
  });

  it('plays the same at 30 and at 144 frames a second: only its steps count', () => {
    const setup = handledGame();
    /** The game's first 120 steps, run as the frames at `fps` ask for them. */
    function framedAt(fps: number): GameState[] {
      let clock = START_CLOCK;
      let state = createGameState(setup);
      const states: GameState[] = [];

      while (states.length < 120) {
        const ticked = tick(clock, { frameTime: 1 / fps, scale: 1, paused: false });
        clock = ticked.clock;
        for (let s = 0; s < ticked.steps && states.length < 120; s++) {
          const input = busy(states.length);
          state = stepGame(state, { input, dt: STEP, setup, ports: { laser: port() } }).state;
          states.push(state);
        }
      }

      return states;
    }

    expect(framedAt(144)).toEqual(framedAt(30));
  });

  it('aims the mouse at the speed of the weapon in her hand: its aim, or the camera’s own', () => {
    const setup = handledGame({ weapon: { ...HANDLED, aim: { speed: 0.6 } } });

    expect(aimSpeedOf(setup, 1)).toBe(0.6);
    expect(aimSpeedOf(setup, 2)).toBe(1);
  });
});

describe('scopeOf: the scope she can look through (seen only)', () => {
  /** Her gun swapped for the scoped one on key 1, her launcher still on 2. */
  const scoped = (tuning: Tuning = TUNING) =>
    openGame({
      patrol: [at(25, -25), at(25, -30)],
      mode: 'frozen',
      tuning,
      content: {
        ...TEST_CONTENT,
        characters: [armedWith(TEST_CONTENT.characters[0], TEST_SCOPED_GUN.id)],
        weapons: [...TEST_CONTENT.weapons, TEST_SCOPED_GUN],
      },
    });

  it('is the scope of the weapon in her hand, as its file has it', () => {
    const setup = scoped();

    expect(scopeOf(setup, createGameState(setup))).toEqual(TEST_SCOPE);
  });

  it('is the tuning’s, once the editor changes it', () => {
    const zoomed = { zoom: 6, time: 0.3 };
    const setup = scoped({ ...TUNING, scopes: { [TEST_SCOPED_GUN.id]: zoomed } });

    expect(scopeOf(setup, createGameState(setup))).toEqual(zoomed);
  });

  it('is none for a weapon without one', () => {
    const setup = scoped();

    expect(scopeOf(setup, { ...createGameState(setup), armed: 2 })).toBeNull();
  });

  it('is none in a switch: the weapon is at her side, going away or coming up', () => {
    const setup = scoped();
    const state = createGameState(setup);

    expect(scopeOf(setup, { ...state, switching: { drawn: 1, up: 0.5 } })).toBeNull();
    expect(scopeOf(setup, { ...state, switching: { drawn: 2, up: 0.5 }, armed: 1 })).toBeNull();
  });

  it('is none while she is down', () => {
    const setup = scoped();
    const state = createGameState(setup);

    expect(scopeOf(setup, { ...state, vitals: { ...state.vitals, downFor: 0 } })).toBeNull();
  });

  it('finds what the crosshair is on, to keep it there: the floor, or an enemy in front of it', () => {
    const setup = scoped();
    const state = createGameState(setup);
    const down: AimRay = {
      origin: { x: 0, y: 2, z: 0 },
      direction: { x: 0, y: -Math.SQRT1_2, z: -Math.SQRT1_2 },
      near: 0,
    };

    const floor = crosshairPoint(setup, state, down);
    expect(floor.y).toBeCloseTo(0);
    expect(floor.z).toBeCloseTo(-2);

    // An enemy in the way, standing where the ray meets her chest height.
    const [enemy] = state.enemies;
    const inTheWay = { ...enemy, position: { x: 0, y: 0, z: -1.2 } };
    expect(crosshairPoint(setup, { enemies: [inTheWay] }, down).z).toBeGreaterThan(-2);
  });
});

describe('switching her weapons (phase 10 of the weapon spec)', () => {
  let rapier: RapierModule;

  beforeAll(async () => {
    rapier = await loadPhysics();
  });

  const gun = TEST_GUN.id;
  const lobber = TEST_GRENADE_LAUNCHER.id;
  /**
   * One soldier far off and still, and her weapons switching in time (`TEST_SWITCHING_CONTENT`):
   * her gun, grenade launcher and laser up in 15 steps and away in 10, her launcher up in 30.
   */
  const switching = () =>
    openGame({ patrol: [at(8, -12), at(8, -16)], mode: 'frozen', content: TEST_SWITCHING_CONTENT });

  interface PlayFromParams {
    setup: GameSetup;
    input: (n: number) => GameInput;
    steps: number;
    /** The game it starts from: a new one unless given. */
    from?: GameState;
  }

  /** `steps` steps of `input` on a real physics world: each step, as it left the game. */
  function playFrom({ setup, input, steps, from = createGameState(setup) }: PlayFromParams) {
    const world = createPhysicsWorld(rapier, { level: setup.level });
    onTestFinished(() => world.dispose());
    const stepped: GameStep[] = [];
    let state = from;

    for (let n = 0; n < steps; n++) {
      const step = stepGame(state, {
        input: input(n),
        dt: STEP,
        setup,
        ports: { laser: port(), bodies: world },
      });
      state = step.state;
      stepped.push(step);
    }

    return stepped;
  }

  /** The steps a kind of event came in. */
  const stepsWith = (steps: readonly GameStep[], kind: GameEvent['kind']) =>
    steps.flatMap(({ events }, n) => (events.some((event) => event.kind === kind) ? [n] : []));
  /** The steps a sound was heard in. */
  const heard = (steps: readonly GameStep[], name: string) =>
    steps.flatMap(({ events }, n) =>
      events.some((event) => event.kind === 'sound' && event.cue.name === name) ? [n] : [],
    );

  it('makes the pick hers at once, and fires it only once it is up: her laser’s beam, held from the press', () => {
    const steps = playFrom({
      setup: switching(),
      input: (n) => ({
        ...IDLE,
        pick: n === 0 ? 4 : null,
        trigger: { held: true, pressed: n === 0 },
      }),
      steps: 40,
    });
    const states = steps.map(({ state }) => state);
    const beamFrom = states.findIndex(({ beam }) => beam !== null);

    expect(stepsWith(steps, 'armed')).toEqual([0]);
    expect(states.every(({ armed }) => armed === 4)).toBe(true);
    // Her gun goes away in 10 steps, then her laser comes up in 15: 25 steps, 0 to 24.
    expect(states.slice(0, 9).map(({ switching: drawn }) => drawn?.drawn)).toEqual(
      Array(9).fill(1),
    );
    expect(states[9].switching?.drawn).toBe(4);
    expect(states.findIndex(({ switching: drawn }) => drawn === null)).toBe(24);
    expect(beamFrom).toBe(24);
    // Each is in its part of the switch, read off it.
    expect(switchPhaseOf(states[3], 1)).toBe('unequipping');
    expect(switchPhaseOf(states[3], 4)).toBe('equipping');
    expect(switchPhaseOf(states[20], 4)).toBe('equipping');
    expect(switchPhaseOf(states[24], 4)).toBeNull();
  });

  it('fires a weapon whose trigger is held as it comes up as its mode reads it: her gun at once', () => {
    const setup = switching();
    const steps = playFrom({
      setup,
      from: { ...createGameState(setup), armed: 4 },
      input: (n) => ({
        ...IDLE,
        pick: n === 0 ? 1 : null,
        trigger: { held: true, pressed: n === 0 },
      }),
      steps: 40,
    });

    // Her laser away in 10, her gun up in 15: its first shot in the step it is up.
    expect(stepsWith(steps, 'playerFired')[0]).toBe(24);
  });

  it('loses a press in a switch: her launcher fires only on a press once it is up', () => {
    const steps = playFrom({
      setup: switching(),
      input: (n) => ({
        ...IDLE,
        pick: n === 0 ? 2 : null,
        trigger: { held: n >= 5, pressed: n === 5 || n === 20 || n === 45 },
      }),
      steps: 60,
    });

    // Her gun away in 10, her launcher up in 30: up from step 39; held on, it waits for a press.
    expect(steps[38].state.switching).not.toBeNull();
    expect(steps[39].state.switching).toBeNull();
    expect(heard(steps, 'rocketLaunch')).toEqual([45]);
    expect(heard(steps, 'dryFire')).toEqual([]);
  });

  it('does nothing on R in a switch, and a weapon picked empty reloads by itself once it is up', () => {
    const setup = switching();
    const steps = playFrom({
      setup,
      from: {
        ...createGameState(setup),
        weapons: { [lobber]: { ...READY_WEAPON, magazine: { rounds: 0, loading: null } } },
      },
      input: (n) => ({
        ...IDLE,
        pick: n === 0 ? 3 : null,
        reload: n === 5,
        trigger: { held: false, pressed: n === 6 },
      }),
      steps: 40,
    });

    // Her gun away in 10, her grenade launcher up in 15: up from step 24, empty, so it reloads.
    expect(
      steps.slice(0, 24).every(({ state }) => magazineIn(state, lobber)?.loading === null),
    ).toBe(true);
    expect(magazineIn(steps[24].state, lobber)).toEqual({ rounds: 0, loading: 0 });
    expect(heard(steps, 'reload')).toEqual([24]);
    // A press on it while it came up did not click.
    expect(heard(steps, 'dryFire')).toEqual([]);
  });

  it('keeps what is put away as it was, its cooldown running on, and gives it back so', () => {
    const setup = switching();
    const steps = playFrom({
      setup,
      from: {
        ...createGameState(setup),
        armed: 3,
        weapons: {
          [lobber]: { ...READY_WEAPON, cooldown: 0.4, magazine: { rounds: 1, loading: 0.3 } },
        },
      },
      input: (n) => ({ ...IDLE, pick: n === 0 ? 1 : n === 40 ? 3 : null }),
      steps: 70,
    });

    // Its reload called off as it went, its round kept, its cooldown counted down meanwhile.
    expect(magazineIn(steps[39].state, lobber)).toEqual({ rounds: 1, loading: null });
    expect(cooldownIn(steps[39].state, lobber)).toBe(0);
    expect(steps[64].state.switching).toBeNull();
    expect(magazineIn(steps[64].state, lobber)).toEqual({ rounds: 1, loading: null });
    // Her gun, put away in turn, as it was.
    expect(weaponStateOf(steps[64].state.weapons, gun)).toEqual(READY_WEAPON);
  });

  it('ends a switch she goes down in on the weapon picked: she comes back with it up', () => {
    const setup = switching();
    // Nearly down, and a rocket coming straight at her from in front.
    const from: GameState = {
      ...createGameState(setup),
      vitals: { ...FRESH, health: 1, shield: 0 },
      rockets: fireRocket(NO_ROCKETS, {
        shot: { origin: { x: 0, y: 1, z: 0 }, target: { x: 0, y: 1, z: 12 } },
        rocket: projectilesOf(setup).rockets[TEST_LAUNCHER.id],
        by: 0,
      }),
    };
    const back = Math.ceil(VITALS.respawnDelay / STEP) + 40;
    const steps = playFrom({
      setup,
      from,
      input: (n) => ({
        ...IDLE,
        pick: n === 0 ? 2 : null,
        trigger: { held: false, pressed: n === back },
      }),
      steps: back + 1,
    });
    const states = steps.map(({ state }) => state);
    const down = states.findIndex(({ vitals }) => vitals.downFor !== null);
    const respawned = stepsWith(steps, 'respawned')[0];

    // Down before her launcher was up (30 steps after her gun was away, at step 39).
    expect(down).toBeGreaterThan(0);
    expect(down).toBeLessThan(39);
    expect(states[down - 1].switching).not.toBeNull();
    expect(states[down]).toMatchObject({ armed: 2, switching: null });
    expect(respawned).toBeLessThan(back);
    expect(states[respawned]).toMatchObject({ armed: 2, switching: null });
    // Back, it is up: a press fires it at once.
    expect(heard(steps, 'rocketLaunch')).toEqual([back]);
  });

  it('plays the same at 30 and at 144 frames a second through its switches: only its steps count', () => {
    const setup = switching();
    /** Fires, and picks another weapon every 40 steps, now and then half way through a switch. */
    const busy = (n: number): GameInput => ({
      ...IDLE,
      pick:
        n % 40 === 0
          ? (([1, 4, 2, 1, 3, 4] as const)[(n / 40) % 6] ?? null)
          : n % 40 === 7
            ? 1
            : null,
      trigger: { held: n % 25 < 15, pressed: n % 25 === 0 },
      reload: n % 50 === 30,
    });
    /** The game's first 240 steps, run as the frames at `fps` ask for them. */
    function framedAt(fps: number): GameState[] {
      let clock = START_CLOCK;
      let state = createGameState(setup);
      const states: GameState[] = [];

      while (states.length < 240) {
        const ticked = tick(clock, { frameTime: 1 / fps, scale: 1, paused: false });
        clock = ticked.clock;
        for (let s = 0; s < ticked.steps && states.length < 240; s++) {
          const input = busy(states.length);
          state = stepGame(state, { input, dt: STEP, setup, ports: { laser: port() } }).state;
          states.push(state);
        }
      }

      return states;
    }
    const at30 = framedAt(30);

    expect(framedAt(144)).toEqual(at30);
    expect(at30.filter(({ switching: drawn }) => drawn !== null).length).toBeGreaterThan(60);
  });

  it('switches as fast as each weapon’s switch is tuned', () => {
    const setup = openGame({
      patrol: [at(8, -12), at(8, -16)],
      mode: 'frozen',
      content: TEST_SWITCHING_CONTENT,
      tuning: {
        ...TUNING,
        switches: { [gun]: { ...TEST_SWITCH, unequip: 2 }, [TEST_LAUNCHER.id]: TEST_HEAVY_SWITCH },
      },
    });
    const steps = playFrom({
      setup,
      input: (n) => ({ ...IDLE, pick: n === 0 ? 2 : null }),
      steps: 70,
    });

    // Her gun away in 30 steps as tuned, not 10 as its file says, then her launcher up in 30.
    expect(steps[29].state.switching?.drawn).toBe(2);
    expect(steps.findIndex(({ state }) => state.switching === null)).toBe(59);
  });
});

describe('her weapons in a fight, whatever the frame rate (phase 12 of the weapon spec)', () => {
  let rapier: RapierModule;

  beforeAll(async () => {
    rapier = await loadPhysics();
  });

  const rifle = TEST_ASSAULT_RIFLE.id;

  it('fires the assault rifle held through its magazine, reloads it by itself, fires as it is in: each shot a hit', () => {
    // A soldier standing still 6 m in front of her, tough enough to take every shot.
    const setup = openGame({
      patrol: [at(0, 0), at(0, -4)],
      mode: 'frozen',
      tuning: {
        ...TUNING,
        enemies: { ...TUNING.enemies, enemyType1: { ...TUNING.enemies.enemyType1, health: 1000 } },
      },
      content: {
        ...TEST_CONTENT,
        characters: [armedWith(TEST_CONTENT.characters[0], rifle)],
        weapons: [...TEST_CONTENT.weapons, TEST_ASSAULT_RIFLE],
      },
    });
    const reloadSteps = Math.ceil(TEST_MAGAZINE.reload / STEP);
    const steps: GameStep[] = [];
    let state = createGameState(setup);

    for (let n = 0; n < reloadSteps + 30; n++) {
      const input: GameInput = {
        ...IDLE,
        trigger: { held: true, pressed: n === 0 },
        aim: aimAt({ x: 0, y: 1, z: 0 }),
      };
      const step = stepGame(state, { input, dt: STEP, setup, ports: { laser: port() } });
      state = step.state;
      steps.push(step);
    }
    const firedAt = steps.flatMap(({ events }, n) =>
      events.some(({ kind }) => kind === 'playerFired') ? [n] : [],
    );
    const emptied = firedAt[TEST_MAGAZINE.rounds - 1];
    const health = [createGameState(setup), ...steps.map((step) => step.state)].map(
      ({ enemies }) => enemies[0].health,
    );
    const hurtAt = health.slice(1).flatMap((now, n) => (now < health[n] ? [n] : []));

    // Its magazine, a cooldown apart (the first step it is out), then empty and reloading by itself.
    const cooldownSteps = Math.ceil(intervalOf(TEST_GUN_FIRE) / STEP);
    expect(firedAt.slice(0, TEST_MAGAZINE.rounds)).toEqual(
      Array.from({ length: TEST_MAGAZINE.rounds }, (_, n) => n * cooldownSteps),
    );
    expect(magazineIn(steps[emptied].state, rifle)).toEqual({ rounds: 0, loading: 0 });
    // Nothing while it reloads, held all the while; full again after its reload time, and the
    // next shot goes in that very step.
    expect(firedAt[TEST_MAGAZINE.rounds]).toBe(emptied + reloadSteps);
    expect(magazineIn(steps[emptied + reloadSteps].state, rifle)).toEqual({
      rounds: TEST_MAGAZINE.rounds - 1,
      loading: null,
    });
    // Each shot hits at once, climbing as it goes, its damage taken off.
    expect(hurtAt).toEqual(firedAt);
    expect(health[0] - health.at(-1)!).toBe(firedAt.length * TEST_GUN.tuning.damage);
    expect(weaponStateOf(steps[emptied].state.weapons, rifle).handling?.up).toBeGreaterThan(0);
  });

  /**
   * A key or the left button going down or up, at a moment between frames: `at` seconds into the
   * fight.
   */
  interface Happening {
    at: number;
    /** The key's code, or `null` for the left button. */
    key: string | null;
    down: boolean;
  }

  /**
   * Somewhere in the `quarter`th quarter of a second of the fight, and in its first step: what
   * every rate from 4 frames a second to 1,000 reads in the same step (at 4, the frame at the end
   * of the quarter reads it before its first step; faster, the first step after it).
   */
  const inQuarter = (quarter: number, later = 0) => quarter / 4 + 0.005 + later;
  /** A key pressed and let go at once, or held from one quarter to another. */
  const tap = (key: string | null, quarter: number): Happening[] => [
    { at: inQuarter(quarter), key, down: true },
    { at: inQuarter(quarter, 0.003), key, down: false },
  ];
  const hold = (key: string | null, from: number, to: number): Happening[] => [
    { at: inQuarter(from), key, down: true },
    { at: inQuarter(to), key, down: false },
  ];
  /**
   * The fight, quarter by quarter (a quarter is 15 steps): she runs at two soldiers and fires two
   * shots of her assault rifle, reloads it on R, presses it while it reloads (nothing), and fires as
   * it is in; lobs grenades; holds her hot laser past its heat; fires a rocket; takes her rifle up
   * again strafing, presses R with the trigger (the shot, then the reload), jumps, and holds on.
   */
  const FIGHT: readonly Happening[] = [
    ...hold('KeyW', 0, 6),
    ...hold(null, 2, 3),
    ...tap('KeyR', 4),
    ...tap(null, 5),
    ...tap(null, 10),
    ...tap('Digit3', 11),
    ...hold(null, 13, 15),
    ...tap('Digit4', 16),
    ...hold(null, 18, 25),
    ...tap('Digit2', 26),
    ...tap(null, 29),
    ...tap('Digit1', 30),
    ...hold('KeyA', 30, 36),
    ...tap('KeyR', 33),
    ...tap(null, 33),
    ...tap('Space', 34),
    ...hold(null, 37, 40),
  ].sort((a, b) => a.at - b.at);
  const FIGHT_STEPS = 40 * 15;

  /** Her assault rifle on 1 and her hot laser on 4, every weapon of hers switching in time. */
  const fightContent: Content = {
    ...TEST_SWITCHING_CONTENT,
    characters: [armedWith(TEST_SWITCHING_CONTENT.characters[0], rifle)],
    weapons: [
      ...TEST_SWITCHING_CONTENT.weapons.map((weapon) =>
        weapon.id === TEST_LASER.id ? { ...TEST_HOT_LASER, switch: TEST_SWITCH } : weapon,
      ),
      { ...TEST_ASSAULT_RIFLE, switch: TEST_SWITCH },
    ],
  };
  /** Two soldiers ahead of her, patrolling, who see her and fight back. */
  const fight = () =>
    openGame({
      patrol: [at(-3, -4), at(3, -4)],
      others: [[at(4, -8), at(-4, -8)]],
      content: fightContent,
    });

  /** The crosshair on the nearest soldier up, from a camera behind her as `yaw` turns it. */
  function aimFrom(state: GameState, yaw: number): AimRay {
    const feet = state.player.position;
    const away = (point: Vec3) => Math.hypot(point.x - feet.x, point.z - feet.z);
    const [nearest] = state.enemies
      .filter((enemy) => enemy.downFor === null)
      .sort((a, b) => away(a.position) - away(b.position));
    const camera = {
      x: feet.x + Math.sin(yaw) * 3,
      y: feet.y + 2.2,
      z: feet.z + Math.cos(yaw) * 3,
    };

    return aimAt(
      nearest ? { ...nearest.position, y: nearest.position.y + 1 } : at(feet.x, feet.z - 10),
      camera,
    );
  }

  /** A key as the browser reports it: never a repeat, nothing held with it. */
  const keyPress = (code: string): KeyPress => ({
    code,
    repeat: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
  });

  /** What a fight did: every step, and what the laser asked of its port. */
  interface Fought {
    steps: GameStep[];
    calls: PortCall[];
  }

  /**
   * The fight as a game running at `fps` plays it: what happens between two frames goes into the
   * mouse and the keyboard as it comes, and each step reads them through their own readers, as
   * `createGame` does, which take a press as they read it.
   */
  function fightAt(fps: number): Fought {
    const setup = fight();
    const world = createPhysicsWorld(rapier, { level: setup.level });
    onTestFinished(() => world.dispose());
    const laserPort = port();
    const steps: GameStep[] = [];
    let clock = START_CLOCK;
    let mouse: MouseState = initialMouse(TEST_CAMERA);
    let keys = INITIAL_KEYBOARD;
    let state = createGameState(setup);
    let yaw = Math.PI;
    let next = 0;

    for (let frame = 1; steps.length < FIGHT_STEPS; frame++) {
      for (; next < FIGHT.length && FIGHT[next].at <= frame / fps; next++) {
        const { key, down } = FIGHT[next];
        if (key === null) {
          mouse = down ? buttonDown(mouse, 0, true) : buttonUp(mouse, 0);
        } else {
          keys = down ? keyDown(keys, keyPress(key)) : keyUp(keys, key);
        }
      }
      const ticked = tick(clock, { frameTime: 1 / fps, scale: 1, paused: false });
      clock = ticked.clock;

      for (let s = 0; s < ticked.steps && steps.length < FIGHT_STEPS; s++) {
        const intent = readIntent(keys);
        const pick = readWeaponKey(intent.state);
        const reload = readReloadKey(pick.state);
        const trigger = readTrigger(mouse);
        keys = reload.state;
        mouse = trigger.state;
        const stepped = stepGame(state, {
          input: {
            intent: intent.intent,
            cameraYaw: yaw,
            trigger: trigger.trigger,
            aim: aimFrom(state, yaw),
            pick: pick.pick,
            reload: reload.reload,
          },
          dt: STEP,
          setup,
          ports: { laser: laserPort, bodies: world },
        });
        state = stepped.state;
        yaw = stepped.cameraYaw;
        steps.push(stepped);
      }
    }

    return { steps, calls: laserPort.calls };
  }

  /** The steps a sound named `name` was heard in, by their number. */
  const heardAt = (steps: readonly GameStep[], name: string) =>
    steps.flatMap(({ events }, n) =>
      events.some((event) => event.kind === 'sound' && event.cue.name === name) ? [n] : [],
    );

  it('plays one fight the same at 4, 60 and 1,000 frames a second, each press acted on once', () => {
    const at60 = fightAt(60);
    const { steps } = at60;
    const beamOn = steps.flatMap(({ state }, n) => (state.laser.beam !== null ? [n] : []));
    const from = (first: number, last: number) =>
      Array.from({ length: last - first + 1 }, (_, n) => first + n);

    expect(fightAt(4)).toEqual(at60);
    expect(fightAt(1000)).toEqual(at60);
    // Each pick once, in its step, a quarter after the last.
    expect(
      steps.flatMap(({ events }, n) =>
        events.flatMap((event) => (event.kind === 'armed' ? [[n, event.key]] : [])),
      ),
    ).toEqual([
      [165, 3],
      [240, 4],
      [390, 2],
      [450, 1],
    ]);
    // Her rifle: two shots held; R reloads it from its last round (60), and a press while it
    // reloads (75) is lost; a press as it is in fires (150). R with the trigger (495): the shot,
    // then the reload; held on, it fires as that is in (585), and again a cooldown later.
    expect(heardAt(steps, 'playerShot')).toEqual([30, 38, 150, 495, 585, 593]);
    expect(heardAt(steps, 'reload')).toEqual([60, 495]);
    expect(heardAt(steps, 'reloaded')).toEqual([150, 585]);
    expect(heardAt(steps, 'dryFire')).toEqual([]);
    // One grenade, one rocket; her hot laser on for its beam time, off as it cools, on again.
    expect(heardAt(steps, 'grenadeLaunch')).toEqual([195]);
    expect(heardAt(steps, 'rocketLaunch')).toEqual([435]);
    expect(beamOn).toEqual([...from(270, 329), ...from(360, 374)]);
  });
});

describe('gameSetup, given a loadout', () => {
  const [player] = TEST_CONTENT.characters;
  const setupWith = (loadout?: Loadout) =>
    gameSetup({ content: TEST_CONTENT, level: 'test-level', tuning: TUNING, seed: 1, loadout });
  const carriedIds = (setup: GameSetup) => setup.carried.map(({ weapon }) => weapon.id);

  it('plays her own loadout when none is given: her file’s, on her keys in its order', () => {
    expect(carriedIds(setupWith())).toEqual(player.loadout.weapons);
    expect(setupWith().carried).toEqual(setupWith(defaultLoadout(player)).carried);
  });

  it('plays the loadout it is given, whole, its first weapon on key 1', () => {
    const setup = setupWith({
      character: player.id,
      weapons: [TEST_LASER.id, TEST_GUN.id],
      drones: [],
    });

    expect(carriedIds(setup)).toEqual([TEST_LASER.id, TEST_GUN.id]);
    expect(createGameState(setup).armed).toBe(1);
  });

  it('plays any loadout of her keys, over her cap too: the cap is a pick’s', () => {
    const three = [TEST_GUN.id, TEST_LAUNCHER.id, TEST_LASER.id];

    expect(three.length).toBeGreaterThan(player.carries.weapons);
    expect(carriedIds(setupWith({ character: player.id, weapons: three, drones: [] }))).toEqual(
      three,
    );
  });

  it('plays the character its loadout names, or the first by order when none is given', () => {
    const second = { ...player, id: 'second', label: 'Second', order: 2 };
    // Listed out of order: the first is the first by `order`, not by place.
    const content = { ...TEST_CONTENT, characters: [second, player] };
    const tuning = { ...TUNING, characters: { ...TUNING.characters, second: second.tuning } };
    const named = gameSetup({
      content,
      level: 'test-level',
      tuning,
      seed: 1,
      loadout: { character: second.id, weapons: [TEST_GUN.id], drones: [] },
    });

    expect(named.character).toBe(second);
    expect(gameSetup({ content, level: 'test-level', tuning, seed: 1 }).character).toBe(player);
    expect(setupWith().character).toBe(player);
  });

  it('reads the character’s tuning from the game’s, or from its file when the game has none', () => {
    const fast = { ...TUNING.characters[player.id], speed: 9 };
    const tuning = { ...TUNING, characters: { [player.id]: fast } };
    const setup = gameSetup({ content: TEST_CONTENT, level: 'test-level', tuning, seed: 1 });

    expect(characterTuningOf(setup)).toBe(fast);
    expect(characterTuningOf({ ...setup, tuning: { ...tuning, characters: {} } })).toBe(
      player.tuning,
    );
  });

  it('refuses a loadout for a character the content does not have', () => {
    expect(() => setupWith({ character: 'someone', weapons: [TEST_GUN.id], drones: [] })).toThrow(
      `No character "someone" (there is "${player.id}").`,
    );
  });

  it('flies her own drones when no loadout is given', () => {
    const setup = setupWith();

    expect(setup.drones).toEqual(player.loadout.drones);
    expect(createGameState(setup).drones.map(({ type }) => type)).toEqual(player.loadout.drones);
  });

  it('flies the loadout’s drones, as many as it names, over or under her slots, or none', () => {
    const own = defaultLoadout(player);
    const flown = (drones: readonly string[]) =>
      createGameState(setupWith({ ...own, drones })).drones.map(({ type }) => type);
    const two = [TEST_DRONE.id, TEST_DRONE.id];
    const six = Array.from({ length: 6 }, () => TEST_DRONE.id);

    expect(flown(two)).toEqual(two);
    expect(flown(six)).toEqual(six);
    expect(flown([])).toEqual([]);
  });

  it('gives out the lanes in the types’ order, drones of one type together as given', () => {
    // A second type, of fixture data, listed first but second by its order.
    const b = { ...TEST_DRONE, id: 'b', label: 'B', order: 2 };
    const a = { ...TEST_DRONE, id: 'a', label: 'A', order: 1 };
    const content: Content = { ...TEST_CONTENT, drones: [b, a] };
    const setup = gameSetup({
      content,
      level: 'test-level',
      tuning: TUNING,
      seed: 1,
      loadout: { ...defaultLoadout(player), drones: ['b', 'a', 'b'] },
    });

    expect(setup.drones).toEqual(['a', 'b', 'b']);
    expect(createGameState(setup).drones.map(({ id, type }) => [id, type])).toEqual([
      [0, 'a'],
      [1, 'b'],
      [2, 'b'],
    ]);
    expect(squadOf(content, ['b', 'a', 'b', 'a'])).toEqual(['a', 'a', 'b', 'b']);
  });

  it('refuses a loadout that flies a type of drone the content does not have, saying which', () => {
    expect(() =>
      setupWith({ ...defaultLoadout(player), drones: [TEST_DRONE.id, 'medic'] }),
    ).toThrow(`No type of drone "medic" (there are "${TEST_DRONE.id}").`);
  });
});

describe('her squad, changed during a game', () => {
  /** One soldier far off, standing still. */
  const far: Vec3[] = [at(20, -20), at(20, -24)];
  const two = [TEST_DRONE.id, TEST_DRONE.id];
  const typesOf = ({ drones }: GameState) => drones.map(({ type }) => type);
  const placesOf = ({ drones }: GameState) => drones.map(({ position }) => position);
  /** Long enough down to come back. */
  const back = Math.ceil(VITALS.respawnDelay / STEP) + 2;

  interface StoodParams {
    setup: GameSetup;
    from: GameState;
    steps: number;
  }

  /** `steps` steps of her standing still on `setup`, from `from`: the game as they leave it. */
  function stood({ setup, from, steps }: StoodParams): GameState {
    let state = from;
    for (let n = 0; n < steps; n++) {
      state = stepGame(state, { input: IDLE, dt: STEP, setup, ports: { laser: port() } }).state;
    }

    return state;
  }

  /** `state` with her down this very step. */
  const downed = (state: GameState): GameState => ({
    ...state,
    vitals: { ...state.vitals, health: 0, downFor: 0 },
  });

  it('brings back the loadout’s drones at a respawn', () => {
    const setup = openGame({ patrol: far, mode: 'frozen', drones: two });
    const lost = { ...downed(createGameState(setup)), drones: [] };

    expect(typesOf(stood({ setup, from: lost, steps: back }))).toEqual(two);
  });

  it('keeps the drones that stay where they are, and flies out the new ones', () => {
    const setup = openGame({ patrol: far, mode: 'frozen', drones: HER_DRONES });
    const flying = stood({ setup, from: createGameState(setup), steps: 30 });
    const six = resquadSetup(setup, [...HER_DRONES, ...two]);
    const more = resquadGame(flying, six);

    expect(six.drones).toEqual([...HER_DRONES, ...two]);
    expect(typesOf(more)).toEqual(six.drones);
    expect(placesOf(more).slice(0, HER_DRONES.length)).toEqual(placesOf(flying));
    expect(typesOf(resquadGame(flying, resquadSetup(setup, two)))).toEqual(two);
    expect(resquadGame(flying, resquadSetup(setup, [])).drones).toEqual([]);
    // The same squad: the very same drones.
    expect(resquadGame(flying, setup).drones).toBe(flying.drones);
  });

  it('brings the squad it was changed to back at a respawn', () => {
    const setup = openGame({ patrol: far, mode: 'frozen', drones: HER_DRONES });
    const changed = resquadSetup(setup, two);
    const from = downed(resquadGame(createGameState(setup), changed));

    expect(typesOf(stood({ setup: changed, from, steps: back }))).toEqual(two);
  });

  it('gives the new squad its lanes in the types’ order, and refuses a type there is not', () => {
    const b = { ...TEST_DRONE, id: 'b', label: 'B', order: 2 };
    const setup = openGame({
      patrol: far,
      mode: 'frozen',
      content: { ...TEST_CONTENT, drones: [TEST_DRONE, b] },
      drones: two,
    });

    expect(resquadSetup(setup, ['b', TEST_DRONE.id]).drones).toEqual([TEST_DRONE.id, 'b']);
    expect(() => resquadSetup(setup, ['medic'])).toThrow(
      `No type of drone "medic" (there are "${TEST_DRONE.id}", "b").`,
    );
  });

  it('is not what retuning changes: how many fly is the loadout’s', () => {
    const setup = openGame({ patrol: far, mode: 'frozen', drones: two });
    const state = createGameState(setup);
    const to: Tuning = {
      ...setup.tuning,
      drones: { [TEST_DRONE.id]: { ...setup.tuning.drones[TEST_DRONE.id], orbitSize: 2 } },
      squad: { volleyGap: 1.5 },
    };

    expect(retuneGame(state, { from: setup.tuning, to, character: setup.character }).drones).toBe(
      state.drones,
    );
  });
});

describe('Q: her other weapon (phase 3 of the loadout)', () => {
  const gun = TEST_GUN.id;
  const laser = TEST_LASER.id;
  /** One soldier far off and still, and her weapons switching in time, up in 15 steps, away in 10. */
  const withContent = (content: Content) =>
    openGame({ patrol: [at(8, -12), at(8, -16)], mode: 'frozen', content });
  /** Her gun and laser alone, on keys 1 and 2: a pick of two. */
  const two = () => withContent(carrying(TEST_SWITCHING_CONTENT, [gun, laser]));

  interface PlayParams {
    setup: GameSetup;
    /** What is asked of step `n`, over standing still. */
    input: (n: number) => Partial<GameInput>;
    steps: number;
    /** The game it starts from: a new one unless given. */
    from?: GameState;
  }

  /** `steps` steps of `input`: each step, as it left the game. */
  function play({ setup, input, steps, from = createGameState(setup) }: PlayParams): GameStep[] {
    const stepped: GameStep[] = [];
    let state = from;

    for (let n = 0; n < steps; n++) {
      const step = stepGame(state, {
        input: { ...IDLE, ...input(n) },
        dt: STEP,
        setup,
        ports: { laser: port() },
      });
      state = step.state;
      stepped.push(step);
    }

    return stepped;
  }

  /** The steps she picked a weapon in, and the key. */
  const picks = (steps: readonly GameStep[]) =>
    steps.flatMap(({ events }, n) =>
      events.flatMap((event) => (event.kind === 'armed' ? [[n, event.key]] : [])),
    );
  /** The first step after which the switch is over. */
  const upAt = (steps: readonly GameStep[]) =>
    steps.findIndex(({ state }) => state.switching === null);

  it('takes up the other of two as its key does, step for step, through the same switch', () => {
    const setup = two();
    const byQ = play({ setup, input: (n) => ({ swap: n === 0 }), steps: 40 });
    const byKey = play({ setup, input: (n) => ({ pick: n === 0 ? 2 : null }), steps: 40 });

    expect(byQ).toEqual(byKey);
    expect(picks(byQ)).toEqual([[0, 2]]);
    expect(byQ[0].state.previousArmed).toBe(1);
    // Her gun away in 10 steps, then her laser up in 15: 25 steps, 0 to 24.
    expect(upAt(byQ)).toBe(24);
  });

  it('goes back and forth between the two, a press each', () => {
    const steps = play({
      setup: two(),
      input: (n) => ({ swap: n === 0 || n === 30 || n === 60 }),
      steps: 90,
    });

    expect(picks(steps)).toEqual([
      [0, 2],
      [30, 1],
      [60, 2],
    ]);
    expect(steps[89].state).toMatchObject({ armed: 2, previousArmed: 1, switching: null });
  });

  it('takes up the one she held before with four, and key 2 before her first switch', () => {
    const steps = play({
      setup: withContent(TEST_SWITCHING_CONTENT),
      input: (n) => ({ swap: n === 0 || n === 80 || n === 120, pick: n === 40 ? 4 : null }),
      steps: 160,
    });

    expect(picks(steps)).toEqual([
      [0, 2],
      [40, 4],
      [80, 2],
      [120, 4],
    ]);
  });

  it('brings the weapon going away back up from where it is: a switch under way goes on toward it', () => {
    const steps = play({
      setup: two(),
      input: (n) => ({ pick: n === 0 ? 2 : null, swap: n === 4 }),
      steps: 30,
    });

    expect(picks(steps)).toEqual([
      [0, 2],
      [4, 1],
    ]);
    // Her laser never came up: her gun, 0.6 up after 4 steps away, comes back in 6 more.
    expect(steps.every(({ state }) => (state.switching?.drawn ?? 1) === 1)).toBe(true);
    expect(upAt(steps)).toBe(9);
    expect(steps[9].state).toMatchObject({ armed: 1, previousArmed: 2 });
  });

  it('does nothing while she is down, nor with one weapon', () => {
    const setup = two();
    const down: GameState = {
      ...createGameState(setup),
      vitals: { ...FRESH, health: 0, downFor: 0.5 },
    };
    const refused = [
      play({ setup, from: down, input: () => ({ swap: true }), steps: 1 }),
      play({
        setup: withContent(carrying(TEST_SWITCHING_CONTENT, [gun])),
        input: () => ({ swap: true }),
        steps: 1,
      }),
    ];

    for (const [step] of refused) {
      expect(step.state).toMatchObject({ armed: 1, previousArmed: null, switching: null });
      expect(picks([step])).toEqual([]);
    }
  });

  it('gives way to a key pressed in the same step', () => {
    const [step] = play({
      setup: withContent(TEST_SWITCHING_CONTENT),
      input: () => ({ pick: 3, swap: true }),
      steps: 1,
    });

    expect(step.state.armed).toBe(3);
  });
});

describe('her health, her character’s (phase 3 of the characters)', () => {
  const [her] = TEST_CONTENT.characters;
  /** A soldier far off, standing still: it fires at nobody. */
  const FAR = [at(8, -12), at(8, -16)];
  /** The soldiers' rifle, as a bolt of it takes 100 points off her and lands at once. */
  const ONE_HUNDRED = { speed: 120, damage: 100 };

  interface TunedParams {
    /** Her character's health. */
    health: number;
    /** Another character's settings beside hers, if any. */
    other?: string;
  }

  /** The step's tuning with her health at `health`, and the soldiers' bolts taking 100 points. */
  function tuned({ health, other }: TunedParams): Tuning {
    const hers = { ...TUNING.characters[her.id], health };

    return {
      ...TUNING,
      characters: {
        [her.id]: hers,
        ...(other === undefined ? {} : { [other]: TUNING.characters[her.id] }),
      },
      weapons: { ...TUNING.weapons, [TEST_RIFLE.id]: ONE_HUNDRED },
    };
  }

  /** Up, unshielded, and a soldier's bolt a metre and a half from her chest, flying at it. */
  function struck(setup: GameSetup, health: number): GameState {
    const start = createGameState(setup);
    const { position } = start.player;
    const chest = { ...position, y: position.y + 1.1 };
    const bolt = launch(
      EMPTY_FLIGHT,
      { origin: { ...chest, z: chest.z - 1.5 }, target: chest },
      ONE_HUNDRED.speed,
    ).state;

    return {
      ...start,
      vitals: { ...freshVitals(health), shield: 0 },
      bolts: { ...start.bolts, enemyType1: bolt },
    };
  }

  interface RunParams {
    setup: GameSetup;
    from: GameState;
    seconds: number;
  }

  /** `seconds` of standing still: the game after them, and everything they caused. */
  function run({ setup, from, seconds }: RunParams): GameStep {
    let state = from;
    const events: GameEvent[] = [];
    for (let n = 0; n < Math.round(seconds / STEP); n++) {
      const stepped = stepGame(state, { input: IDLE, dt: STEP, setup, ports: { laser: port() } });
      state = stepped.state;
      events.push(...stepped.events);
    }

    return { state, events, cameraYaw: IDLE.cameraYaw };
  }

  it('starts her with all of it', () => {
    const setup = openGame({ patrol: FAR, mode: 'frozen', tuning: tuned({ health: 125 }) });

    expect(createGameState(setup).vitals).toEqual(freshVitals(125));
  });

  it('leaves a character with 125 health up after a hit of 100, which downs one with 100', () => {
    const tough = openGame({ patrol: FAR, mode: 'frozen', tuning: tuned({ health: 125 }) });
    const plain = openGame({ patrol: FAR, mode: 'frozen', tuning: tuned({ health: 100 }) });
    const { state, events } = run({ setup: tough, from: struck(tough, 125), seconds: 0.5 });

    expect(state.vitals.health).toBe(25);
    expect(state.vitals.downFor).toBeNull();
    expect(eventsOf([events], 'health').map(({ health }) => health)).toEqual([25]);
    expect(
      run({ setup: plain, from: struck(plain, 100), seconds: 0.5 }).state.vitals.downFor,
    ).not.toBeNull();
  });

  it('takes off her the share of its weapon’s damage its type takes: all at 1, half at a half', () => {
    const sharing = (damageShare: number): GameSetup => {
      const tuning = tuned({ health: 125 });
      const soldier = { ...tuning.enemies.enemyType1, damageShare };

      return openGame({
        patrol: FAR,
        mode: 'frozen',
        tuning: { ...tuning, enemies: { ...tuning.enemies, enemyType1: soldier } },
      });
    };
    const left = (setup: GameSetup) =>
      run({ setup, from: struck(setup, 125), seconds: 0.5 }).state.vitals.health;

    expect(left(sharing(1))).toBe(25);
    expect(left(sharing(0.5))).toBe(75);
    expect(left(sharing(0))).toBe(125);
  });

  it('heals a character with 125 health to 125, and no further', () => {
    const setup = openGame({ patrol: FAR, mode: 'frozen', tuning: tuned({ health: 125 }) });
    const hit = run({ setup, from: struck(setup, 125), seconds: 0.5 }).state;
    const healed = run({ setup, from: hit, seconds: VITALS.regenDelay + 100 / VITALS.regenRate });

    expect(healed.state.vitals.health).toBe(125);
    expect(run({ setup, from: healed.state, seconds: 5 }).state.vitals.health).toBe(125);
    expect(eventsOf([healed.events], 'health').at(-1)?.health).toBe(125);
  });

  it('brings a character with 125 health back with 125', () => {
    const setup = openGame({ patrol: FAR, mode: 'frozen', tuning: tuned({ health: 125 }) });
    const from = {
      ...createGameState(setup),
      vitals: { ...freshVitals(100), health: 0, downFor: 0 },
    };
    const { state, events } = run({ setup, from, seconds: VITALS.respawnDelay + 0.1 });

    expect(events.filter(({ kind }) => kind === 'respawned')).toHaveLength(1);
    expect(state.vitals.health).toBe(125);
    expect(state.vitals.downFor).toBeNull();
  });

  describe('retuneGame', () => {
    const setup = openGame({ patrol: FAR, mode: 'frozen', tuning: tuned({ health: 100 }) });
    const up = (health: number): GameState => ({
      ...createGameState(setup),
      vitals: { ...freshVitals(100), health, shield: 0 },
    });
    const retuned = (from: GameState, health: number): GameState =>
      retuneGame(from, {
        from: setup.tuning,
        to: tuned({ health }),
        character: setup.character,
      });

    it('moves her health by as much as her character’s is raised or lowered', () => {
      expect(retuned(up(60), 125).vitals.health).toBe(85);
      expect(retuned(up(60), 80).vitals.health).toBe(40);
    });

    it('takes her full to the new health, raised or lowered', () => {
      expect(retuned(up(100), 125).vitals.health).toBe(125);
      expect(retuned(up(100), 50).vitals.health).toBe(50);
    });

    it('never takes her under a point', () => {
      expect(retuned(up(20), 50).vitals.health).toBe(1);
      expect(retuned(up(20), 5).vitals.health).toBe(1);
    });

    it('changes nothing while she is down, and she comes back with the new health', () => {
      const down = { ...up(0), vitals: { ...up(0).vitals, health: 0, downFor: 0 } };
      const after = retuned(down, 125);
      const back = run({
        setup: { ...setup, tuning: tuned({ health: 125 }) },
        from: after,
        seconds: VITALS.respawnDelay + 0.1,
      });

      expect(after.vitals).toBe(down.vitals);
      expect(back.state.vitals.health).toBe(125);
    });

    it('ignores another character’s health changing', () => {
      const other = 'other';
      const content: Content = {
        ...TEST_CONTENT,
        characters: [...TEST_CONTENT.characters, { ...her, id: other, label: 'Other', order: 2 }],
      };
      const two = openGame({
        patrol: FAR,
        mode: 'frozen',
        content,
        tuning: tuned({ health: 100, other }),
      });
      const from = { ...createGameState(two), vitals: { ...freshVitals(100), health: 60 } };
      const to: Tuning = {
        ...two.tuning,
        characters: {
          ...two.tuning.characters,
          [other]: { ...two.tuning.characters[other], health: 150 },
        },
      };

      expect(retuneGame(from, { from: two.tuning, to, character: two.character }).vitals).toBe(
        from.vitals,
      );
    });
  });
});

describe('her Medics, which repair her (phase 5 of the drones)', () => {
  const [her] = TEST_MEDIC_CONTENT.characters;
  /** A soldier far off, standing still: it fires at nobody. */
  const FAR = [at(8, -12), at(8, -16)];
  /** The soldiers' rifle, as a bolt of it takes 30 points off her and lands at once. */
  const THIRTY = { speed: 120, damage: 30 };
  /** The fixtures with the Medic, its own numbers its file's, and the soldiers' bolts taking 30. */
  const MEDIC_TUNING: Tuning = {
    ...defaultTuning(TEST_MEDIC_CONTENT),
    weapons: { ...defaultTuning(TEST_MEDIC_CONTENT).weapons, [TEST_RIFLE.id]: THIRTY },
  };
  const FULL = MEDIC_TUNING.characters[her.id].health;
  const RATE = TEST_MEDIC.tuning.repairRate;
  const MEDIC = TEST_MEDIC.id;

  /** A game on the open floor, standing still, with `drones` flying with her. */
  function withDrones(drones: readonly string[]): GameSetup {
    return openGame({
      patrol: FAR,
      mode: 'frozen',
      content: TEST_MEDIC_CONTENT,
      tuning: MEDIC_TUNING,
      drones,
    });
  }

  /** Up, unshielded, at full health, and a soldier's bolt a metre and a half from her chest. */
  function struck(setup: GameSetup): GameState {
    const start = createGameState(setup);
    const { position } = start.player;
    const chest = { ...position, y: position.y + 1.1 };
    const bolt = launch(
      EMPTY_FLIGHT,
      { origin: { ...chest, z: chest.z - 1.5 }, target: chest },
      THIRTY.speed,
    ).state;

    return {
      ...start,
      vitals: { ...freshVitals(FULL), shield: 0 },
      bolts: { ...start.bolts, enemyType1: bolt },
    };
  }

  /** Each of `steps` steps standing still, from `from`. */
  function play(setup: GameSetup, from: GameState, steps: number): GameStep[] {
    const played: GameStep[] = [];
    let state = from;
    for (let n = 0; n < steps; n++) {
      const stepped = stepGame(state, { input: IDLE, dt: STEP, setup, ports: { laser: port() } });
      played.push(stepped);
      state = stepped.state;
    }

    return played;
  }

  it('heals her on the step a hit lands in: after its damage, a Medic’s rate a second each', () => {
    const health = (drones: readonly string[]) => {
      const setup = withDrones(drones);
      const [first] = play(setup, struck(setup), 1);

      return first.state.vitals.health;
    };

    // At full health before the hit, a repair first would have given her nothing.
    expect(health([])).toBe(FULL - THIRTY.damage);
    expect(health([MEDIC])).toBeCloseTo(FULL - THIRTY.damage + RATE * STEP, 12);
    expect(health([MEDIC, MEDIC])).toBeCloseTo(FULL - THIRTY.damage + 2 * RATE * STEP, 12);
    // A Sentinel repairs nothing.
    expect(health([TEST_DRONE.id, MEDIC])).toBeCloseTo(FULL - THIRTY.damage + RATE * STEP, 12);
  });

  it('repairs from where part 5 moved the drones this step, not from where it found them', () => {
    const setup = withDrones([MEDIC]);
    const start = createGameState(setup);
    const middle = {
      ...start.player.position,
      y: start.player.position.y + PLAYER_SIZE.height / 2,
    };
    const [medic] = start.drones;
    const out = unit(sub(medic.position, middle)) ?? { x: 0, y: 1, z: 0 };
    const range = TEST_MEDIC.tuning.repairRange;
    // Just out of its range, on the far side of its spot: this step it closes into range.
    const away = add(middle, {
      x: out.x * (range + 0.05),
      y: out.y * (range + 0.05),
      z: out.z * (range + 0.05),
    });
    const from: GameState = {
      ...start,
      // Hit a moment ago: her own healing waits.
      vitals: { ...freshVitals(FULL), health: FULL - 30, shield: 0, sinceHit: 0 },
      drones: [{ ...medic, position: away }],
    };
    const [first] = play(setup, from, 1);

    expect(Math.hypot(...Object.values(sub(away, middle)))).toBeGreaterThan(range);
    expect(Math.hypot(...Object.values(sub(first.state.drones[0].position, middle)))).toBeLessThan(
      range,
    );
    expect(first.state.vitals.health).toBeCloseTo(FULL - 30 + RATE * STEP, 12);
  });

  it('gives nothing to her once a hit downs her, nor brings her back', () => {
    const setup = withDrones([MEDIC, MEDIC]);
    const nearly = { ...struck(setup), vitals: { ...freshVitals(FULL), health: 10, shield: 0 } };
    const played = play(setup, nearly, Math.round((VITALS.respawnDelay - 0.5) / STEP));

    for (const { state } of played) {
      expect(state.vitals.health).toBe(0);
      expect(isAlive(state.vitals)).toBe(false);
    }
  });

  it('reports her health in whole points as it comes back, one at a time', () => {
    const setup = withDrones([MEDIC, MEDIC]);
    const played = play(setup, struck(setup), 2 * Math.round(1 / STEP));
    const reported = eventsOf(
      played.map(({ events }) => events),
      'health',
    ).map(({ health }) => health);
    const healed = played[played.length - 1].state.vitals.health;

    // The hit, then a point at a time up to what two seconds of two Medics give back.
    expect(healed).toBeCloseTo(FULL - THIRTY.damage + 2 * RATE * 2, 9);
    expect(reported[0]).toBe(FULL - THIRTY.damage + 1);
    expect(reported.every(Number.isInteger)).toBe(true);
    expect(reported.slice(1).every((health, n) => health === reported[n] + 1)).toBe(true);
    expect(reported.at(-1)).toBe(Math.ceil(healed));
  });

  it('leaves her own healing to wait its delay after a hit, then adds to it', () => {
    const setup = withDrones([MEDIC]);
    const played = play(setup, struck(setup), Math.round((VITALS.regenDelay + 1) / STEP));
    const at = (seconds: number) => played[Math.round(seconds / STEP) - 1].state.vitals;
    const rate = (from: number, to: number) => (at(to).health - at(from).health) / (to - from);

    expect(rate(1, VITALS.regenDelay - 1)).toBeCloseTo(RATE, 6);
    expect(at(VITALS.regenDelay - 1).sinceHit).toBeCloseTo(VITALS.regenDelay - 1, 6);
    // Before she is back to full, which two adding up have her at soon after.
    expect(rate(VITALS.regenDelay + 0.1, VITALS.regenDelay + 0.4)).toBeCloseTo(
      RATE + VITALS.regenRate,
      6,
    );
  });

  it('has her back to full sooner with Medics than her own healing does, and no further', () => {
    const fullAfter = (drones: readonly string[]) => {
      const setup = withDrones(drones);
      const played = play(setup, struck(setup), Math.round((VITALS.regenDelay + 5) / STEP));

      expect(played.at(-1)?.state.vitals.health).toBe(FULL);
      return played.findIndex(({ state }) => state.vitals.health === FULL) * STEP;
    };
    const alone = fullAfter([]);
    const two = fullAfter([MEDIC, MEDIC]);

    expect(alone).toBeGreaterThan(VITALS.regenDelay);
    expect(two).toBeLessThan(VITALS.regenDelay);
    expect(two).toBeCloseTo(THIRTY.damage / (2 * RATE), 1);
  });

  it('keeps a flight of shots for each type of drone that carries a weapon, and none for the Medic', () => {
    const state = createGameState(withDrones([MEDIC, TEST_DRONE.id]));

    expect(Object.keys(state.droneShots)).toEqual([TEST_DRONE.id]);
  });
});

describe('her Interceptors, which stop what is fired at her', () => {
  const [her] = TEST_INTERCEPTOR_CONTENT.characters;
  /** A soldier far off, standing still: it fires at nobody. */
  const FAR = [at(8, -12), at(8, -16)];
  /** The soldiers' rifle, as a bolt of it takes 30 points off her and flies 2 m a step. */
  const THIRTY = { speed: 120, damage: 30 };
  /** The fixtures with the Interceptor, its own numbers its file's, and the soldiers' bolts taking 30. */
  const GUARD_TUNING: Tuning = {
    ...defaultTuning(TEST_INTERCEPTOR_CONTENT),
    weapons: { ...defaultTuning(TEST_INTERCEPTOR_CONTENT).weapons, [TEST_RIFLE.id]: THIRTY },
  };
  const FULL = GUARD_TUNING.characters[her.id].health;
  const INTERCEPTOR = TEST_INTERCEPTOR.id;
  const { interceptRange: RANGE, bulletAmmo: BULLETS } = TEST_INTERCEPTOR.tuning;
  let rapier: RapierModule;

  beforeAll(async () => {
    rapier = await loadPhysics();
  });

  /** A game on the open floor, standing still, with `drones` flying with her, tuned as given. */
  function withDrones(drones: readonly string[], tuning: Tuning = GUARD_TUNING): GameSetup {
    return openGame({
      patrol: FAR,
      mode: 'frozen',
      content: TEST_INTERCEPTOR_CONTENT,
      tuning,
      drones,
    });
  }

  /** Her chest, standing at the spawn of `state`. */
  function chestOf({ player }: GameState): Vec3 {
    return { ...player.position, y: player.position.y + 1.1 };
  }

  /**
   * Up, unshielded, at full health, with soldiers' bolts flying at her chest from in front (−z),
   * one from each of `distances` metres off.
   */
  function struck(setup: GameSetup, distances: readonly number[] = [1.5]): GameState {
    const start = createGameState(setup);
    const chest = chestOf(start);
    const bolts = distances.reduce(
      (flight, distance) =>
        launch(flight, { origin: { ...chest, z: chest.z - distance }, target: chest }, THIRTY.speed)
          .state,
      EMPTY_FLIGHT,
    );

    return {
      ...start,
      vitals: { ...freshVitals(FULL), shield: 0 },
      bolts: { ...start.bolts, enemyType1: bolts },
    };
  }

  /**
   * What plays a game in the physics engine's world `bodies` (in none unless given): each of
   * `steps` steps standing still, from `from`.
   */
  const playIn =
    (bodies?: BodiesPort) =>
    (setup: GameSetup, from: GameState, steps: number): GameStep[] => {
      const played: GameStep[] = [];
      let state = from;
      for (let n = 0; n < steps; n++) {
        const stepped = stepGame(state, {
          input: IDLE,
          dt: STEP,
          setup,
          ports: { laser: port(), bodies },
        });
        played.push(stepped);
        state = stepped.state;
      }

      return played;
    };
  /** Each of `steps` steps standing still, from `from`, with no physics engine. */
  const play = playIn();

  /** The names of the sounds a step made. */
  const soundsOf = ({ events }: GameStep) =>
    events.flatMap((event) => (event.kind === 'sound' ? [event.cue.name] : []));

  /** What every drone of `state` has spent, bullets then projectiles. */
  const spentBy = ({ drones }: GameState) =>
    drones.map(({ ammo }) => [ammo.bullets.spent, ammo.projectiles.spent]);

  it('stops a bolt in the step it would have landed in: before the bolts fly (part 10)', () => {
    const after = (drones: readonly string[]) => {
      const setup = withDrones(drones);

      return play(setup, struck(setup), 1)[0];
    };
    const bare = after([]);
    const guarded = after([INTERCEPTOR]);

    // A bolt a metre and a half from her lands this step: stopped after part 10, it had hit her.
    expect(bare.state.vitals.health).toBe(FULL - THIRTY.damage);
    expect(guarded.state.vitals.health).toBe(FULL);
    expect(guarded.state.bolts.enemyType1.projectiles).toEqual([]);
    // Gone, not landed: it left no impact.
    expect(guarded.state.bolts.enemyType1.impacts).toEqual([]);
    expect(spentBy(guarded.state)).toEqual([[1, 0]]);
    expect(soundsOf(guarded)).toContain('droneIntercept');
    expect(soundsOf(bare)).not.toContain('droneIntercept');
    // A Sentinel stops nothing.
    expect(after([TEST_DRONE.id]).state.vitals.health).toBe(FULL - THIRTY.damage);
  });

  it('keeps each stop a moment to be drawn: which drone, from where, and where the bolt was', () => {
    const setup = withDrones([TEST_DRONE.id, INTERCEPTOR]);
    const from = struck(setup);
    const [bolt] = from.bolts.enemyType1.projectiles;
    const played = play(setup, from, 20);
    const [shown] = played[0].state.interceptions.shown;

    expect(played[0].state.interceptions.shown).toHaveLength(1);
    expect(shown).toMatchObject({ id: 1, drone: 1, kind: 'bullets', at: bolt.position, age: 0 });
    expect(shown.from).toEqual(played[0].state.drones[1].position);
    expect(played.at(-1)?.state.interceptions).toEqual({ shown: [], nextId: 2 });
  });

  it('runs out: of four bolts a step apart it stops three, and the fourth lands', () => {
    // No bullet back meanwhile, so what it stops is its ammo and no more.
    const never: Tuning = {
      ...GUARD_TUNING,
      drones: { [INTERCEPTOR]: { ...TEST_INTERCEPTOR.tuning, bulletRecharge: 0 } },
    };
    const setup = withDrones([INTERCEPTOR], never);
    const played = play(setup, struck(setup, [1.5, 3.5, 5.5, 7.5]), 4);

    expect(BULLETS).toBe(3);
    expect(played.map(({ state }) => state.vitals.health)).toEqual([FULL, FULL, FULL, FULL - 30]);
    expect(spentBy(played[3].state)).toEqual([[3, 0]]);
    expect(played.map((step) => soundsOf(step).includes('droneIntercept'))).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it('stops one a step for each Interceptor: two stop two of three that land together', () => {
    const health = (drones: readonly string[]) => {
      const setup = withDrones(drones);

      return play(setup, struck(setup, [1.5, 1.6, 1.7]), 1)[0].state.vitals.health;
    };

    expect(health([INTERCEPTOR])).toBe(FULL - 2 * THIRTY.damage);
    expect(health([INTERCEPTOR, INTERCEPTOR])).toBe(FULL - THIRTY.damage);
  });

  it('stops from where part 5 moved the drones this step, not from where it found them', () => {
    const setup = withDrones([INTERCEPTOR]);
    const start = struck(setup);
    const [bolt] = start.bolts.enemyType1.projectiles;
    const [drone] = start.drones;
    const out = unit(sub(drone.position, bolt.position)) ?? { x: 0, y: 1, z: 0 };
    // Just out of its range of the bolt, on the far side of its place: this step it closes in.
    const away = add(bolt.position, out, RANGE + 0.05);
    const [first] = play(setup, { ...start, drones: [{ ...drone, position: away }] }, 1);
    const apart = (a: Vec3, b: Vec3) => Math.hypot(...Object.values(sub(a, b)));

    expect(apart(away, bolt.position)).toBeGreaterThan(RANGE);
    expect(apart(first.state.drones[0].position, bolt.position)).toBeLessThan(RANGE);
    expect(first.state.vitals.health).toBe(FULL);
    expect(spentBy(first.state)).toEqual([[1, 0]]);
  });

  it('stops nothing once she is down', () => {
    const setup = withDrones([INTERCEPTOR]);
    const down = {
      ...struck(setup),
      vitals: { ...freshVitals(FULL), health: 0, shield: 0, downFor: 0 },
    };
    const [first] = play(setup, down, 1);

    expect(spentBy(first.state)).toEqual([[0, 0]]);
    expect(first.state.interceptions.shown).toEqual([]);
  });

  it('has all its ammo again after a respawn', () => {
    const never: Tuning = {
      ...GUARD_TUNING,
      drones: { [INTERCEPTOR]: { ...TEST_INTERCEPTOR.tuning, bulletRecharge: 0 } },
    };
    const setup = withDrones([INTERCEPTOR], never);
    const start = struck(setup);
    const empty: Drone[] = start.drones.map((drone) => ({
      ...drone,
      ammo: { ...FULL_AMMO, bullets: { spent: BULLETS, recharged: 0 } },
    }));
    // Out of bullets, it lets the bolt through, and it downs her.
    const nearly = {
      ...start,
      drones: empty,
      vitals: { ...freshVitals(FULL), health: 10, shield: 0 },
    };
    const played = play(setup, nearly, Math.round((VITALS.respawnDelay + 0.5) / STEP));

    expect(played[0].state.vitals.health).toBe(0);
    expect(spentBy(played[0].state)).toEqual([[BULLETS, 0]]);
    expect(played.some(({ events }) => events.some(({ kind }) => kind === 'respawned'))).toBe(true);
    expect(played.at(-1)?.state.drones[0].ammo).toEqual(FULL_AMMO);
  });

  describe('an enemy’s rocket', () => {
    /** A world that tells which bodies the step took out of it. */
    function watched(setup: GameSetup) {
      const world = createPhysicsWorld(rapier, { level: setup.level });
      onTestFinished(() => world.dispose());
      const removed: number[] = [];
      const bodies: BodiesPort = {
        ...world,
        remove(id) {
          removed.push(id);
          world.remove(id);
        },
      };

      return { bodies, removed };
    }

    /** `state` with a rocket fired by the soldier (enemy 0) from `distance` in front of her, at her chest. */
    function rocketed(setup: GameSetup, distance: number, by: number = 0): GameState {
      const start = struck(setup, []);
      const chest = chestOf(start);

      return {
        ...start,
        rockets: fireRocket(NO_ROCKETS, {
          shot: { origin: { ...chest, z: chest.z - distance }, target: chest },
          rocket: projectilesOf(setup).rockets[TEST_LAUNCHER.id],
          by,
        }),
      };
    }

    const burstsIn = (played: readonly GameStep[]) =>
      played.flatMap(({ events }) => events.filter(({ kind }) => kind === 'exploded'));

    it('is stopped on its way in, out of the world too, and nothing bursts', () => {
      const flown = (drones: readonly string[]) => {
        const setup = withDrones(drones);
        const { bodies, removed } = watched(setup);
        // From 12 m: out of reach at first, so it is in the world, flying, when it is stopped.
        const played = playIn(bodies)(setup, rocketed(setup, 12), 60);

        return { played, removed, last: played.at(-1)!.state };
      };
      const bare = flown([]);
      const guarded = flown([INTERCEPTOR]);

      expect(burstsIn(bare.played)).toHaveLength(1);
      expect(bare.last.vitals.health).toBeLessThan(FULL);
      expect(burstsIn(guarded.played)).toEqual([]);
      expect(guarded.last.vitals.health).toBe(FULL);
      expect(guarded.last.rockets.flying).toEqual([]);
      expect(guarded.last.explosions.going).toEqual([]);
      expect(spentBy(guarded.last)).toEqual([[0, 1]]);
      // It flew some steps first, then its body was taken out of the world, once.
      expect(guarded.played[0].state.rockets.flying).toHaveLength(1);
      expect(guarded.removed).toEqual([rocketBody(1)]);
    });

    it('is stopped in the step it would have burst in: before the rockets fly (part 7)', () => {
      const first = (drones: readonly string[]) => {
        const setup = withDrones(drones);
        const { bodies } = watched(setup);
        // In the world a step already, its nose half a metre from her: it bursts on her next step.
        const [flying] = playIn(bodies)(setup, rocketed(setup, 1.4), 1);

        return playIn(bodies)(setup, flying.state, 2);
      };

      expect(burstsIn(first([]))).toHaveLength(1);
      expect(burstsIn(first([INTERCEPTOR]))).toEqual([]);
    });

    it('is let through once its one projectile is spent, and bursts', () => {
      const setup = withDrones([INTERCEPTOR]);
      const { bodies } = watched(setup);
      const start = rocketed(setup, 12);
      const spent: Drone[] = start.drones.map((drone) => ({
        ...drone,
        ammo: { ...FULL_AMMO, projectiles: { spent: 1, recharged: 0 } },
      }));
      const played = playIn(bodies)(setup, { ...start, drones: spent }, 60);

      expect(burstsIn(played)).toHaveLength(1);
    });

    it('is never stopped when it is hers', () => {
      const setup = withDrones([INTERCEPTOR]);
      // Hers, a metre and a half in front of her: with no world it stays where it is.
      const [first] = play(setup, rocketed(setup, 1.5, playerId(0)), 1);

      expect(first.state.rockets.flying).toHaveLength(1);
      expect(spentBy(first.state)).toEqual([[0, 0]]);
    });
  });
});

describe('a game’s state through JSON', () => {
  /** Two Sentinels, a Medic and an Interceptor fly with her. */
  const SQUAD = [TEST_DRONE.id, TEST_MEDIC.id, TEST_DRONE.id, TEST_INTERCEPTOR.id];
  /**
   * The fixtures with every type of drone the tests have, and the soldiers' rifle with a
   * magazine, for them to empty and reload.
   */
  const EVERY_DRONE: Content = {
    ...TEST_CONTENT,
    drones: [TEST_DRONE, TEST_MEDIC, TEST_INTERCEPTOR],
    weapons: TEST_CONTENT.weapons.map((each) =>
      each.id === TEST_RIFLE.id ? { ...each, magazine: TEST_MAGAZINE } : each,
    ),
  };
  /**
   * The Interceptor with one bullet, back in 8 s: it stops a bolt now and then, and the rest still
   * hurt her, for the Medic to repair. The enemies fire three rounds a burst: a soldier's magazine,
   * whole.
   */
  const MEDIC_TUNING: Tuning = {
    ...defaultTuning(EVERY_DRONE),
    drones: {
      ...defaultTuning(EVERY_DRONE).drones,
      [TEST_INTERCEPTOR.id]: { ...TEST_INTERCEPTOR.tuning, bulletAmmo: 1, bulletRecharge: 8 },
    },
    enemies: Object.fromEntries(
      Object.entries(defaultTuning(EVERY_DRONE).enemies).map(([id, each]) => [
        id,
        { ...each, burst: TEST_MAGAZINE.rounds },
      ]),
    ),
  };
  /** Her four weapons on keys 1 to 4, and her squad, on the fixtures' level, enemies fighting. */
  const SETUP = gameSetup({
    content: EVERY_DRONE,
    level: 'test-level',
    tuning: MEDIC_TUNING,
    seed: 3,
    loadout: { ...TEST_HER_FOUR, drones: SQUAD },
  });
  const KINDS = droneKindsOf({ content: EVERY_DRONE, tuning: MEDIC_TUNING });
  /** How long the game is, and every how many steps its state is compared. */
  const STEPS = 1800;
  const EVERY = 3;
  let rapier: RapierModule;

  beforeAll(async () => {
    rapier = await loadPhysics();
  });

  /**
   * Her player here: each ten seconds she walks, backs up, strafes and jumps twice (the second in
   * the air, the lift) without firing, for the enemies to fire at her, then takes up each of her
   * weapons in turn (bursts of her gun, a rocket a half second, her grenade launcher held, then
   * her laser swept, onto a piece at the end), aimed at the nearest enemy up.
   */
  function everything({ n, state, yaw }: ScriptParams): GameInput {
    const feet = state.player.position;
    const away = (point: Vec3) => Math.hypot(point.x - feet.x, point.z - feet.z);
    const [nearest] = state.enemies
      .filter((enemy) => enemy.downFor === null)
      .sort((a, b) => away(a.position) - away(b.position));
    const [piece] = state.fragments.bodies;
    const cycle = n % 600;
    const quiet = cycle < 180;
    const key = cycle < 240 ? 1 : cycle < 320 ? 2 : cycle < 400 ? 3 : 4;
    const onPiece = key === 4 && cycle >= 540 && piece;
    const target = onPiece
      ? piece.position
      : nearest
        ? { ...nearest.position, y: nearest.position.y + 0.9 + 0.3 * Math.sin(n / 7) }
        : { x: feet.x, y: 0, z: feet.z - 10 };
    const camera = {
      x: feet.x + Math.sin(yaw) * 3,
      y: feet.y + 2.2,
      z: feet.z + Math.cos(yaw) * 3,
    };
    const pressed = key === 2 && cycle % 30 === 0;

    return {
      intent: {
        forward: cycle < 60 ? 1 : cycle < 80 ? -1 : 0,
        strafe: cycle >= 80 && cycle < 110 ? 1 : 0,
        turn: key === 4 && cycle >= 460 ? (n % 40 < 20 ? 1 : -1) : 0,
        jump: cycle === 30 || cycle === 38,
      },
      cameraYaw: yaw,
      trigger: {
        held: !quiet && (key === 1 ? cycle % 30 < 20 : key !== 2 || pressed),
        pressed,
      },
      pick: key,
      aim: aimAt(target, camera),
    };
  }

  /** Whether a drone of hers repairs her in `state` (`squadRepair`, as the step asks it). */
  function repairing({ drones, player, vitals }: GameState): boolean {
    const maxHealth = characterTuningOf(SETUP).health;
    const patient = { position: player.position, health: vitals.health, maxHealth, alive: true };

    return isAlive(vitals) && squadRepair(drones, { kinds: KINDS, patient, dt: STEP }) > 0;
  }

  /** The Medics in `state`, as it is and as its step began. */
  const medicsOf = ({ drones, before }: GameState) =>
    [...drones, ...before.drones].filter(({ type }) => type === TEST_MEDIC.id);

  it('goes through JSON and back unchanged, with every part of a game in it', () => {
    const world = createPhysicsWorld(rapier, { level: SETUP.level });
    onTestFinished(() => world.dispose());
    const port = createBoxLaserPort();
    const compared: GameState[] = [];
    let state = createGameState(SETUP);
    let yaw = Math.PI;

    for (let n = 0; n < STEPS; n++) {
      const input = everything({ n, state, yaw });
      const stepped = stepGame(state, {
        input,
        dt: STEP,
        setup: SETUP,
        ports: { laser: port, bodies: world },
      });
      state = stepped.state;
      yaw = stepped.cameraYaw;
      if (n % EVERY === 0) {
        compared.push(state);
      }
    }

    // Each part of a game is in the states compared.
    expect({
      droneShot: compared.some(
        ({ droneShots }) => droneShots[TEST_DRONE.id].projectiles.length > 0,
      ),
      rocket: compared.some(({ rockets }) => rockets.flying.length > 0),
      grenade: compared.some(({ grenades }) => grenades.flying.length > 0),
      piece: compared.some(({ fragments }) => fragments.bodies.length > 0),
      repair: compared.some(repairing),
      sentinelFired: compared.some(({ drones }) =>
        drones.some(({ type, sinceShot }) => type === TEST_DRONE.id && sinceShot !== null),
      ),
      medicNeverFired: compared.every((each) =>
        medicsOf(each).every(({ sinceShot }) => sinceShot === null),
      ),
      // An Interceptor's stop kept to be drawn, and its ammo part spent, part recharged.
      stop: compared.some(({ interceptions }) => interceptions.shown.length > 0),
      recharging: compared.some(({ drones }) =>
        drones.some(({ ammo }) => ammo.bullets.spent > 0 && ammo.bullets.recharged > 0),
      ),
      // An enemy in the middle of its burst, one with rounds spent, and one reloading.
      burst: compared.some(({ enemies }) => enemies.some(({ burst }) => burst !== null)),
      spent: compared.some(({ enemies }) =>
        enemies.some(({ magazine }) => magazine !== null && magazine.loading === null),
      ),
      reloading: compared.some(({ enemies }) =>
        enemies.some(({ magazine }) => magazine !== null && magazine.loading !== null),
      ),
    }).toEqual({
      droneShot: true,
      rocket: true,
      grenade: true,
      piece: true,
      repair: true,
      sentinelFired: true,
      medicNeverFired: true,
      stop: true,
      recharging: true,
      burst: true,
      spent: true,
      reloading: true,
    });
    expect(medicsOf(state)).toHaveLength(2);

    for (const each of compared) {
      expect(JSON.parse(JSON.stringify(each))).toStrictEqual(each);
    }
  });
});
