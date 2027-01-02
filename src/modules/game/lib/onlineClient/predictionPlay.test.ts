import { beforeAll, describe, expect, it } from 'vitest';
import { loadPhysics, type RapierModule } from '@/modules/game/engine/physicsWorld';
import { CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import type { BodiesPort } from '@/modules/game/lib/bodies';
import { type Clock, START_CLOCK, STEP, tick } from '@/modules/game/lib/clock';
import { levelOf, type Loadout } from '@/modules/game/lib/content';
import {
  TEST_CONTENT,
  TEST_INPUT,
  TEST_LEVEL_DEFINITION,
  TEST_TUNING,
} from '@/modules/game/lib/fixtures';
import type { Block, Level, Vec3 } from '@/modules/game/lib/level';
import {
  encodeMessage,
  readClientMessage,
  readServerMessage,
} from '@/modules/game/lib/online/protocol';
import {
  createRoom,
  queueSeatInput,
  type Room,
  stepRoom,
  takeSeat,
} from '@/modules/game/lib/online/room';
import { matchSetupOf, type RoomSetup, roomSetupOf } from '@/modules/game/lib/online/roomSetup';
import { predictionSetupOf } from '@/modules/game/lib/onlineClient/herPart';
import {
  inputFor,
  NOTHING_PRESSED,
  type StepControls,
} from '@/modules/game/lib/onlineClient/inputs';
import {
  LAG_PROFILES,
  type LagProfile,
  oneWay,
  type Random,
  releaseTime,
  seededRandom,
  type Stalls,
  stallEnd,
  startWeather,
  weatherAt,
} from '@/modules/game/lib/onlineClient/lag';
import {
  type Correction,
  drawnPlayer,
  fadeGap,
  PREDICTION,
  type Prediction,
  predictInput,
  START_PREDICTION,
  takeState,
} from '@/modules/game/lib/onlineClient/prediction';
import { TEST_LOADOUT } from '@/modules/game/lib/onlineClient/testStates';
import { createPlayerState, type PlayerState } from '@/modules/game/lib/physics';
import { createRoomWorlds } from '../../../../../server/worlds';

/**
 * Whole matches over a slow link, in simulated time: the server's room, its queue and its step,
 * 60 ticks a second, as `server/` runs them; the page's frames, its fixed steps, the inputs it
 * sends and the prediction drawn from them; and between the two, the link the relay adds
 * (`lag.ts`), each way. Every message goes as text and is read by the reader at the other end.
 */

const TICK_MS = 1000 / 60;

/** An open floor 20 m across, spawning in the middle: nothing in the way unless a test adds it. */
const FLOOR: Level = { halfExtent: 10, spawn: { x: 0, y: 0, z: 0 }, enemies: [], blocks: [] };

/** Two steps at a run, a little over: what a state lets in while the server catches up. */
const TWO_STEPS = (2 * TEST_TUNING.characters['test-player'].speed) / 60 + 1e-9;

function setupOn(level: Level): RoomSetup {
  const { id } = TEST_LEVEL_DEFINITION;

  return roomSetupOf({ ...TEST_CONTENT, levels: [{ ...TEST_LEVEL_DEFINITION, ...level }] }, id);
}

/** What the page draws in one frame, and where the server has her at that moment. */
interface Frame {
  /** When, in ms. */
  at: number;
  /** Her position as drawn, or `null` before the first state. */
  drawn: Vec3 | null;
  /** Her position on the server, as its last tick left it. */
  server: Vec3;
  /** Whether she pressed anything this frame. */
  pressing: boolean;
}

interface Played {
  frames: Frame[];
  corrections: Correction[];
  prediction: Prediction;
  /** Inputs not yet answered, frame by frame. */
  ahead: number[];
}

interface PlayParams {
  profile: LagProfile;
  /** What she presses at each moment, in seconds from the start. */
  keys: (seconds: number) => StepControls;
  seconds: number;
  /** What the server plays on. */
  server: RoomSetup;
  /** What the page predicts on: the server's unless a test makes them differ. */
  client?: RoomSetup;
  /** How long each frame is, in seconds: 1/60 unless given. */
  frameTime?: (random: Random) => number;
  seed?: number;
  /** Now and then, nothing through, then everything at once: none unless given. */
  stalls?: Stalls;
  /** What she plays with: the tests' own unless given. */
  loadout?: Loadout;
  /** The server's physics worlds: none unless given, and then no launcher of hers fires. */
  bodies?: readonly BodiesPort[];
}

interface Delivery {
  at: number;
  text: string;
}

function anaOf(room: Room): PlayerState {
  return room.match.seats[0].player;
}

/** `room` with Ana at the level's spawn, where the walls of a test are set round her. */
function atSpawn(room: Room, { content, level }: RoomSetup): Room {
  const player = createPlayerState(levelOf(content, level).spawn);
  const seats = room.match.seats.map((her, seat) => (seat === 0 ? { ...her, player } : her));

  return { ...room, match: { ...room.match, seats } };
}

/** A match of one player, Ana, in seat 0, over `profile`. */
function play({
  profile,
  keys,
  seconds,
  server,
  client = server,
  frameTime = () => STEP,
  seed = 1,
  stalls,
  loadout = TEST_LOADOUT,
  bodies,
}: PlayParams): Played {
  const random = seededRandom(seed);
  const frameRandom = seededRandom(seed + 1000);
  let weather = startWeather({ profile, at: 0, random });
  const last = { up: 0, down: 0 };
  const hold = (way: 'up' | 'down', at: number): number => {
    weather = weatherAt(weather, { profile, at, random });
    const leaves = stalls && (way === 'up' || stalls.both) ? stallEnd(at, stalls) : at;
    last[way] = releaseTime(last[way], { at: leaves, hold: oneWay(weather, { profile, random }) });
    return last[way];
  };

  const empty = createRoom({ code: 'K7QF3M', setup: server, seats: 2 });
  const taken = takeSeat(empty, {
    account: 'ana',
    name: 'Ana',
    loadout,
    setup: server,
  });
  let room = taken ? atSpawn(taken.room, server) : empty;
  const setup = predictionSetupOf(matchSetupOf(room, client), 0);
  const up: Delivery[] = [];
  const down: Delivery[] = [];
  let clock: Clock = START_CLOCK;
  let prediction = START_PREDICTION;
  let seq = 0;
  const frames: Frame[] = [];
  const corrections: Correction[] = [];
  const ahead: number[] = [];
  let nextTick = TICK_MS;
  let length = frameTime(frameRandom);
  let nextFrame = length * 1000;
  const end = seconds * 1000;

  while (Math.min(nextTick, nextFrame) <= end) {
    if (nextTick <= nextFrame) {
      while (up.length > 0 && up[0].at <= nextTick) {
        const read = readClientMessage((up.shift() as Delivery).text);
        if (read.ok && read.message.t === 'input') {
          room = queueSeatInput(room, { seat: 0, input: read.message });
        }
      }
      const stepped = stepRoom(room, { setup: server, bodies });
      room = stepped.room;
      down.push({ at: hold('down', nextTick), text: stepped.state });
      nextTick += TICK_MS;
      continue;
    }

    const at = nextFrame;
    while (down.length > 0 && down[0].at <= at) {
      const read = readServerMessage((down.shift() as Delivery).text);
      const seat = read.ok && read.message.t === 'state' ? read.message.seats[0] : null;
      if (read.ok && read.message.t === 'state' && seat) {
        const result = takeState(prediction, { state: read.message, setup });
        prediction = result.prediction;
        if (result.correction) {
          corrections.push(result.correction);
        }
      }
    }
    const ticked = tick(clock, { frameTime: length, scale: 1, paused: false });
    clock = ticked.clock;
    const controls = keys(at / 1000);
    for (let count = 0; count < ticked.steps; count++) {
      seq += 1;
      const text = encodeMessage({ t: 'input', ...inputFor(seq, controls), at: Math.round(at) });
      const read = readClientMessage(text);
      if (read.ok && read.message.t === 'input') {
        ({ prediction } = predictInput(prediction, { input: read.message, setup }));
      }
      up.push({ at: hold('up', at), text });
    }
    prediction = fadeGap(prediction, ticked.real);
    frames.push({
      at,
      drawn: drawnPlayer(prediction, ticked.alpha)?.position ?? null,
      server: anaOf(room).position,
      pressing: controls.intent.forward !== 0 || controls.intent.strafe !== 0,
    });
    ahead.push(prediction.pending.length);
    length = frameTime(frameRandom);
    nextFrame += length * 1000;
  }

  return { frames, corrections, prediction, ahead };
}

const STILL: StepControls = {
  ...NOTHING_PRESSED,
  yaw: 0,
  run: true,
  aim: TEST_INPUT.aim,
  seen: null,
};
const FORWARD: StepControls = {
  ...STILL,
  intent: { forward: 1, strafe: 0, turn: 0, jump: false },
};

/** Keys a player at random presses: a new set every 0.4 s, the camera turning, now and then a jump. */
function wandering(seed: number): (seconds: number) => StepControls {
  const random = seededRandom(seed);
  const axes = [-1, 0, 1, 1] as const;
  const sets = Array.from({ length: 1000 }, () => ({
    forward: axes[Math.floor(random() * 4)],
    strafe: axes[Math.floor(random() * 3)],
    turn: axes[Math.floor(random() * 3)],
  }));
  const jumps = Array.from({ length: 60_000 }, () => random() < 0.02);
  // Jumps are pressed on a step, not held: one press now and then, by the step it falls on.
  return (seconds) => {
    const keys = sets[Math.floor(seconds / 0.4) % sets.length];
    return {
      ...STILL,
      intent: { ...keys, jump: jumps[Math.floor(seconds * 60) % jumps.length] },
      yaw: Math.sin(seconds * 0.7) * 3,
      run: Math.floor(seconds / 1.3) % 3 !== 0,
      // Bursts of fire: what her weapon does moves her nowhere.
      trigger: { held: seconds % 2 < 1, pressed: seconds % 2 < STEP },
    };
  };
}

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** A frame time as a browser's: 60 a second on average, each one late or early by up to 4 ms. */
const browserFrames = (random: Random): number => STEP + (random() - 0.5) * 0.008;

describe('a match over a slow link', () => {
  it('corrects nothing at a steady 150 ms: the server answers each input as she was predicted', () => {
    const played = play({
      profile: LAG_PROFILES.steady,
      keys: wandering(5),
      seconds: 60,
      server: setupOn(FLOOR),
    });
    expect(played.corrections).toEqual([]);
    // Ahead by the round trip and the server's wait for its tick: 9 to 11 inputs.
    const settled = played.ahead.slice(60);
    expect(Math.min(...settled)).toBeGreaterThanOrEqual(9);
    expect(Math.max(...settled)).toBeLessThanOrEqual(11);
  });

  it('answers her keys in the frame that reads them, 150 ms from the server', () => {
    const played = play({
      profile: LAG_PROFILES.steady,
      keys: (seconds) => (seconds < 1 ? STILL : FORWARD),
      seconds: 1.5,
      server: setupOn(FLOOR),
    });
    const first = played.frames.findIndex((frame) => frame.at / 1000 >= 1);
    const [before, reading, next] = played.frames.slice(first - 1, first + 2);
    // The frame that reads the key steps her; the server has not heard of it yet.
    expect(reading.server).toEqual(before.server);
    const moved = (frame: Frame) => distance(frame.drawn as Vec3, before.drawn as Vec3);
    // Drawn between her last two steps, as single-player draws: moved in that frame, or in the
    // next when the frame falls right on a step.
    expect(Math.max(moved(reading), moved(next))).toBeGreaterThan(0.01);
  });

  it.each([
    ['frames as a browser’s', browserFrames],
    ['frames at an even 60', () => STEP],
  ])('never disagrees on the rules over a phone’s connection, %s', (_, frameTime) => {
    const played = play({
      profile: LAG_PROFILES.phone,
      keys: wandering(9),
      seconds: 120,
      server: setupOn(FLOOR),
      frameTime,
    });
    const rules = played.corrections.filter((each) => each.kind === 'rules');
    expect(rules).toEqual([]);
    expect(played.prediction.corrections.rules.count).toBe(0);
  });
});

describe('a match through a link that stalls', () => {
  it.each([
    ['her inputs', false],
    ['both ways', true],
  ])('after a second with nothing through (%s), she is not pulled back', (_, both) => {
    // Five stalls of a second, as the live matches had, while she runs straight on.
    const played = play({
      profile: { delay: 100, jitter: 10, rough: null },
      keys: () => FORWARD,
      seconds: 30,
      server: setupOn({ ...FLOOR, halfExtent: 100 }),
      frameTime: browserFrames,
      stalls: { lasting: 1000, every: 5_000, both },
    });
    const { network, rules } = played.prediction.corrections;
    // The server played her late inputs out: no snap, and nothing like the 4.6 m that dropping
    // them cost her before. It waited for them, so what is left is her page's own: past a second
    // ahead it stands her, and each state then lets in the two steps a tick catches up.
    expect(played.corrections.filter((each) => each.snapped)).toEqual([]);
    expect(network.largest).toBeLessThanOrEqual(TWO_STEPS);
    expect(rules.count).toBe(0);
  });

  it.each([
    ['her inputs', false],
    ['both ways', true],
  ])(
    'after 1.7 s with nothing through (%s), turning meanwhile, she is not pulled back',
    (_, both) => {
      // The longest stall the live matches had, while she zigzags: right, then left, each 0.7 s.
      // Had the server dropped the oldest of the stall's inputs, the page would snap her back.
      const played = play({
        profile: { delay: 100, jitter: 10, rough: null },
        keys: (seconds) => ({
          ...FORWARD,
          intent: { ...FORWARD.intent, strafe: Math.floor(seconds / 0.7) % 2 === 0 ? 1 : -1 },
        }),
        seconds: 40,
        server: setupOn({ ...FLOOR, halfExtent: 100 }),
        frameTime: browserFrames,
        stalls: { lasting: 1700, every: 10_000, both },
      });
      const { network, rules } = played.prediction.corrections;
      expect(played.corrections.filter((each) => each.snapped)).toEqual([]);
      expect(network.largest).toBeLessThanOrEqual(TWO_STEPS);
      expect(rules.count).toBe(0);
    },
  );

  it('with her inputs held a third of a second every 3 s, never corrects her at a wall', () => {
    // Phase 8's run C: her inputs held 365 ms every 3 s, while she runs into a wall and along it,
    // up to its ends and back, jumping now and then. A step either way decides whether she clears
    // its end or lands a jump, and a correction there was metres, not centimetres. The server
    // waits for her inputs and takes each as her page did, so there is none.
    const played = play({
      profile: { delay: 128, jitter: 20, rough: null },
      keys: (seconds) => ({
        ...FORWARD,
        intent: {
          ...FORWARD.intent,
          strafe: Math.floor(seconds / 1.2) % 2 === 0 ? 1 : -1,
          jump: Math.round(seconds * 60) % 54 === 0,
        },
      }),
      seconds: 60,
      server: setupOn({ ...FLOOR, blocks: [WALL] }),
      frameTime: browserFrames,
      stalls: { lasting: 365, every: 3_000, both: false },
    });
    const touching = played.frames.filter((frame) => frame.server.z <= WALL.max.z + 0.41);

    expect(touching.length).toBeGreaterThan(played.frames.length / 2);
    expect(played.prediction.corrections).toEqual(START_PREDICTION.corrections);
  });
});

/** A wall across her way, 3 m ahead of the spawn as she walks (toward -z): 10 m wide, 3 m high. */
const WALL: Block = {
  kind: 'block',
  color: '#888888',
  min: { x: -5, y: 0, z: -3.5 },
  max: { x: 5, y: 3, z: -3 },
};

/** She walks into it for `pushing` seconds, then lets go. */
function intoTheWall(pushing: number): (seconds: number) => StepControls {
  return (seconds) => (seconds < pushing ? FORWARD : STILL);
}

interface Settling {
  /** The frames after she let go. */
  after: Frame[];
  /** The frames from a second after she let go. */
  rest: Frame[];
}

function settling(played: Played, pushing: number): Settling {
  const after = played.frames.filter((frame) => frame.at / 1000 >= pushing);
  return { after, rest: after.filter((frame) => frame.at / 1000 >= pushing + 1) };
}

/** The most the drawn position went back along z, against the way it was going, in metres. */
function mostReversed(frames: readonly Frame[]): number {
  let most = 0;
  let direction = 0;
  for (let index = 1; index < frames.length; index++) {
    const move = (frames[index].drawn as Vec3).z - (frames[index - 1].drawn as Vec3).z;
    if (Math.abs(move) <= PREDICTION.tolerance) {
      continue;
    }
    if (direction !== 0 && Math.sign(move) !== direction) {
      most = Math.max(most, Math.abs(move));
    }
    direction = Math.sign(move);
  }

  return most;
}

describe('a page and a server that disagree on the walls', () => {
  it.each([
    ['a wall the page does not have', { ...FLOOR, blocks: [WALL] }, FLOOR],
    ['a wall the server does not have', FLOOR, { ...FLOOR, blocks: [WALL] }],
  ])('settle where the server has her, without shaking: %s', (_, serverLevel, clientLevel) => {
    const pushing = 2;
    const played = play({
      profile: LAG_PROFILES.steady,
      keys: intoTheWall(pushing),
      seconds: pushing + 2,
      server: setupOn(serverLevel),
      client: setupOn(clientLevel),
    });
    // They disagreed, and the page saw it as the rules', not the network's.
    expect(played.prediction.corrections.rules.count).toBeGreaterThan(0);
    expect(played.prediction.corrections.network.count).toBe(0);
    const { after, rest } = settling(played, pushing);
    // From a second after she let go, she is drawn where the server has her, and stays.
    for (const frame of rest) {
      expect(distance(frame.drawn as Vec3, frame.server)).toBeLessThanOrEqual(PREDICTION.tolerance);
    }
    // Getting there, she never went back and forth.
    expect(mostReversed(after)).toBeLessThanOrEqual(PREDICTION.tolerance);
  });
});

/** She fights: runs about, looks round and down, and fires, changes weapon, reloads and sets off. */
function fighting(seed: number): (seconds: number) => StepControls {
  const moves = wandering(seed);

  return (seconds) => {
    const step = Math.round(seconds * 60);
    const yaw = Math.sin(seconds * 0.7) * 3;
    const pitch = -0.5 + Math.sin(seconds * 0.4) * 0.45;
    const flat = Math.cos(pitch);
    const holding = step % 150;

    return {
      ...moves(seconds),
      yaw,
      aim: {
        origin: { x: 0, y: 3, z: 0 },
        direction: { x: -Math.sin(yaw) * flat, y: Math.sin(pitch), z: -Math.cos(yaw) * flat },
        near: 0,
      },
      trigger: { held: holding < 95, pressed: holding === 0, released: holding === 95 },
      swap: step % 700 === 699,
      reload: step % 400 === 399,
      detonate: step % 330 === 329,
    };
  };
}

describe('a fight over a slow link, with every weapon she may carry', () => {
  const YARD = roomSetupOf(CONTENT, GAME_LEVEL);
  const [hero] = CONTENT.characters;
  let rapier: RapierModule;

  beforeAll(async () => {
    rapier = await loadPhysics();
  });

  /** Half a minute of it: long enough that both weapons fire, reload and are swapped back to. */
  function fight(
    weapons: readonly string[],
    { seed, ...link }: Pick<PlayParams, 'profile' | 'frameTime'> & { seed: number },
  ) {
    const worlds = createRoomWorlds(rapier, { setup: YARD, seats: 2 });
    const { corrections, weapon } = play({
      ...link,
      keys: fighting(seed),
      seconds: 30,
      server: YARD,
      loadout: { character: hero.id, weapons, drones: ['sentinel', 'medic'] },
      bodies: worlds.bodies,
    }).prediction;
    worlds.free();

    return { corrections, weapon };
  }

  // Each fight is a test of its own: together they ran past Vitest's 5 s on a slow runner.
  const FIGHTS = [
    ['compact-gun', 'rocket-launcher'],
    ['grenade-launcher', 'laser'],
    ['ptr41', 'frag-grenade'],
    ['c4', 'compact-gun'],
  ].flatMap((weapons) => [3, 4].map((seed) => ({ weapons, seed })));

  it.each(FIGHTS)(
    '$weapons, fight $seed: only what the match did is set right over an even link',
    ({ weapons, seed }) => {
      const { corrections, weapon } = fight(weapons, { profile: LAG_PROFILES.steady, seed });
      expect([corrections.rules.count, corrections.network.count]).toEqual([0, 0]);
      expect([weapon.rules, weapon.network]).toEqual([0, 0]);
    },
  );

  it.each(FIGHTS)(
    '$weapons, fight $seed: the rules set nothing right over a phone’s connection',
    ({ weapons, seed }) => {
      const { corrections, weapon } = fight(weapons, {
        profile: LAG_PROFILES.phone,
        frameTime: browserFrames,
        seed,
      });
      expect(corrections.rules.count).toBe(0);
      expect(weapon.rules).toBe(0);
    },
  );
});
