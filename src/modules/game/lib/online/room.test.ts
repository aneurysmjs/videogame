import { beforeAll, describe, expect, it } from 'vitest';
import {
  createPhysicsWorld,
  loadPhysics,
  type PhysicsWorld,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import { CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import { characterTuningOf } from '@/modules/game/lib/character';
import { STEP } from '@/modules/game/lib/clock';
import { levelOf, type Loadout } from '@/modules/game/lib/content';
import {
  TEST_CONTENT,
  TEST_INPUT,
  TEST_LEVEL,
  TEST_LEVEL_DEFINITION,
  TEST_TUNING,
} from '@/modules/game/lib/fixtures';
import { chance } from '@/modules/game/lib/hash';
import type { Level, Vec3 } from '@/modules/game/lib/level';
import { defaultLoadout, loadoutProblems } from '@/modules/game/lib/loadout';
import { stepMatch } from '@/modules/game/lib/match';
import { NO_LASER_PORT } from '@/modules/game/lib/noLaserPort';
import { INPUT_QUEUE } from '@/modules/game/lib/online/inputQueue';
import { gameInputOf } from '@/modules/game/lib/online/playerInput';
import {
  encodeMessage,
  INPUT_BOUNDS,
  type PlayerInput,
  readClientMessage,
  readServerMessage,
  type StateMessage,
} from '@/modules/game/lib/online/protocol';
import {
  createRoom,
  dropSeat,
  leaveSeat,
  queueSeatInput,
  returnToSeat,
  type Room,
  rosterOf,
  SEND_RATE,
  seatOf,
  stepRoom,
  TICK_RATE,
  takeSeat,
  welcomeOf,
} from '@/modules/game/lib/online/room';
import { matchSetupOf, type RoomSetup, roomSetupOf } from '@/modules/game/lib/online/roomSetup';
import { isSound } from '@/modules/game/lib/online/soundness';
import { placesOf } from '@/modules/game/lib/online/spawns';
import { cameraYawBehind } from '@/modules/game/lib/orbit';
import {
  createPlayerState,
  overlaps,
  PLAYER_SIZE,
  type PlayerState,
  playerBox,
} from '@/modules/game/lib/physics';
import { seatSetupOf } from '@/modules/game/lib/step/matchSetup';
import { createMatchState } from '@/modules/game/lib/step/matchState';
import { add } from '@/modules/game/lib/vec3';

const SPEED = TEST_TUNING.characters['test-player'].speed;

/** The test player's own loadout: what everyone plays unless a test says otherwise. */
const HERS = defaultLoadout(TEST_CONTENT.characters[0]);

/** A room's setup on `level`, with the tests' content. */
function setupOn(level: Level): RoomSetup {
  const { id } = TEST_LEVEL_DEFINITION;

  return roomSetupOf({ ...TEST_CONTENT, levels: [{ ...TEST_LEVEL_DEFINITION, ...level }] }, id);
}

/** Where `seated` starts seat `index`: on the level's spawn, then 2 m right, left and behind. */
function spawnOf({ content, level }: RoomSetup, index: number): Vec3 {
  const beside = [at3(0, 0, 0), at3(2, 0, 0), at3(-2, 0, 0), at3(0, 0, 2)];

  return add(levelOf(content, level).spawn, beside[index]);
}

const SETUP = setupOn(TEST_LEVEL);

/** Input `seq`, standing still unless `change` says otherwise. */
function input(seq: number, change: Partial<PlayerInput> = {}): PlayerInput {
  return { ...TEST_INPUT, seq, ...change };
}

/** The camera's yaw that walks her toward `heading` (`facing` convention: 0 faces +z). */
function yawToward(heading: number): number {
  return cameraYawBehind(heading);
}

/** A room on `setup` with a player in each seat, `ana` and then `ben`, `cy`…, where it put them. */
function taken(setup: RoomSetup = SETUP, loadouts: readonly Loadout[] = [HERS, HERS]): Room {
  let room = createRoom({ code: 'K7QF3M', setup, seats: loadouts.length });
  for (const [seat, loadout] of loadouts.entries()) {
    const account = ['ana', 'ben', 'cy', 'dee'][seat];
    const name = account === 'ben' ? null : account;
    const next = takeSeat(room, { account, name, loadout, setup });
    room = next ? next.room : room;
  }

  return room;
}

/** The same, each started at a place known beforehand (`spawnOf`). */
function seated(setup: RoomSetup = SETUP, loadouts?: readonly Loadout[]): Room {
  const room = taken(setup, loadouts);
  const spots = room.seats.map((_, index) => spawnOf(setup, index));

  return { ...room, match: createMatchState(matchSetupOf(room, setup), spots) };
}

interface PlacedParams {
  index: number;
  spot: Vec3;
}

/** `room` with seat `index`'s player standing at `spot`. */
function placed(room: Room, { index, spot }: PlacedParams): Room {
  return moved(room, index, createPlayerState(spot));
}

/** `room` with seat `index`'s movement as `player`. */
function moved(room: Room, index: number, player: PlayerState): Room {
  const seats = room.match.seats.map((her, at) => (at === index ? { ...her, player } : her));

  return { ...room, match: { ...room.match, seats } };
}

interface PlayParams {
  setup?: RoomSetup;
  /** The seats' physics worlds: none, unless what is fired must fly. */
  bodies?: readonly PhysicsWorld[];
  ticks: number;
  /** The inputs arriving from seat `seat` before tick `tick` (from 1). */
  inputs: (tick: number, seat: number) => readonly PlayerInput[];
}

interface Played {
  room: Room;
  /** Each tick's encoded state. */
  states: string[];
  /** Each tick's room. */
  rooms: Room[];
}

/** `room`, ticked `ticks` times, with each seat's inputs queued before each tick. */
function play(room: Room, { setup = SETUP, bodies, ticks, inputs }: PlayParams): Played {
  const states: string[] = [];
  const rooms: Room[] = [];
  let current = room;
  for (let tick = 1; tick <= ticks; tick++) {
    for (const [seat] of current.seats.entries()) {
      for (const each of inputs(tick, seat)) {
        current = queueSeatInput(current, { seat, input: each });
      }
    }
    const step = stepRoom(current, { setup, bodies });
    current = step.room;
    states.push(step.state);
    rooms.push(current);
  }

  return { room: current, states, rooms };
}

/** A walk that turns, strafes, jumps, aims, fires and changes weapons: the same for the same tick and seat. */
function wander(tick: number, seat: number): PlayerInput[] {
  const roll = (salt: number) => chance([tick >> 4, seat, salt]);
  const axis = (salt: number) => (Math.floor(roll(salt) * 3) - 1) as PlayerInput['forward'];

  return [
    input(tick, {
      forward: axis(1),
      strafe: axis(2),
      turn: axis(3),
      jump: tick % 40 === seat * 7,
      yaw: (roll(4) * 2 - 1) * Math.PI,
      run: roll(7) < 0.7,
      aim: { ...TEST_INPUT.aim, direction: { x: roll(5) * 2 - 1, y: -1, z: roll(6) * 2 - 1 } },
      trigger: {
        held: tick % 50 < 30,
        pressed: tick % 50 === 0,
        released: tick % 50 === 30,
      },
      swap: tick % 170 === seat * 11,
    }),
  ];
}

/** The player of seat `index`. */
function playerOf(room: Room, index: number): PlayerState {
  return room.match.seats[index].player;
}

/** The state message `text` holds, as a page reads it. */
function stateIn(text: string): StateMessage {
  const read = readServerMessage(text);
  if (!read.ok || read.message.t !== 'state') {
    throw new Error(`Not a state: ${text.slice(0, 80)}`);
  }

  return read.message;
}

/** Seat 0's player in each of `rooms`. */
function pathOf(rooms: readonly Room[]): PlayerState[] {
  return rooms.map((room) => playerOf(room, 0));
}

/** Seat 0's player in `steady`, at each of `rooms`' last input used: where those inputs put her. */
function steadyAlong(rooms: readonly Room[], steady: readonly Room[]): (PlayerState | undefined)[] {
  const byInput = new Map(
    steady.map((room) => [room.seats[0]?.queue.last?.seq, playerOf(room, 0)]),
  );

  return rooms.map((room) => byInput.get(room.seats[0]?.queue.last?.seq));
}

/** Whether `player` stands inside one of `level`'s blocks. */
function inABlock(player: PlayerState, level: Level): boolean {
  return level.blocks.some((block) => overlaps(playerBox(player.position), block));
}

describe('a room', () => {
  it('is made empty, at tick 0, with as many seats as asked', () => {
    const room = createRoom({ code: 'K7QF3M', setup: SETUP, seats: 2 });

    expect(room).toMatchObject({
      code: 'K7QF3M',
      level: 'test-level',
      tick: 0,
      seats: [null, null],
    });
    // Played by stand-ins, who do nothing and have no drones to do it for them.
    expect(room.match.seats.map(({ drones }) => drones)).toEqual([[], []]);
  });

  it('seats players in turn until it is full', () => {
    const room = seated();

    expect(room.seats.map((seat) => seat?.account)).toEqual(['ana', 'ben']);
    expect(room.seats[1]?.name).toBeNull();
    expect(takeSeat(room, { account: 'cy', name: 'cy', loadout: HERS, setup: SETUP })).toBeNull();
    expect(seatOf(room, 'ben')).toBe(1);
    expect(seatOf(room, 'cy')).toBeNull();
  });

  it('gives an account the seat it holds, where she stands, connected again', () => {
    const moved = play(seated(), { ticks: 30, inputs: (tick) => [input(tick, { forward: 1 })] });
    const dropped = dropSeat(moved.room, 0);
    const back = takeSeat(dropped, {
      account: 'ana',
      name: 'ana',
      loadout: { ...HERS, weapons: HERS.weapons.slice(1) },
      setup: SETUP,
    });

    expect(back?.seat).toBe(0);
    expect(back?.returning).toBe(true);
    expect(back?.room.seats[0]?.connected).toBe(true);
    expect(back && playerOf(back.room, 0)).toEqual(playerOf(dropped, 0));
    // With the loadout she has been playing, whatever she asks for now.
    expect(back?.room.loadouts[0]).toEqual(HERS);
    expect(back?.refused).toBe(false);
  });

  it('steps the match single-player steps, with each player’s input as it came', () => {
    const { rooms } = play(seated(), {
      ticks: 240,
      inputs: (tick, seat) => wander(tick, seat),
    });
    const setup = matchSetupOf(seated(), SETUP);
    let match = createMatchState(setup, [spawnOf(SETUP, 0), spawnOf(SETUP, 1)]);
    for (const [at, room] of rooms.entries()) {
      ({ match } = stepMatch(match, {
        inputs: [0, 1].map((seat) => wander(at + 1, seat).map(gameInputOf)),
        dt: STEP,
        setup,
        ports: { laser: NO_LASER_PORT },
      }));

      expect(room.match, `tick ${at + 1}`).toEqual(match);
    }
    expect(playerOf(rooms[239], 0).position).not.toEqual(spawnOf(SETUP, 0));
  });

  it('counts its ticks, and encodes its state once a tick as the protocol reads it', () => {
    const { room, states } = play(seated(), {
      ticks: 3,
      inputs: (tick, seat) => (seat === 0 ? [input(tick + 9, { forward: 1 })] : []),
    });
    const last = stateIn(states[2]);

    expect(room.tick).toBe(3);
    expect(last).toMatchObject({
      tick: 3,
      seats: [
        { connected: true, ack: 12, player: playerOf(room, 0) },
        { connected: true, ack: null, player: playerOf(room, 1) },
      ],
    });
  });

  it('acknowledges the input each step used, the last one again when none came', () => {
    const { states } = play(seated(), {
      ticks: 4,
      inputs: (tick, seat) => (seat === 0 && tick <= 2 ? [input(tick)] : []),
    });
    const acks = states.map((state) => stateIn(state).seats[0]?.ack);

    expect(acks).toEqual([1, 2, 2, 2]);
  });

  it('plays the same match twice from the same inputs, to the last digit', () => {
    const first = play(seated(), { ticks: 600, inputs: wander });
    const second = play(seated(), { ticks: 600, inputs: wander });

    expect(second.states).toEqual(first.states);
  });

  it('plays on the same after a trip through JSON, mid-match', () => {
    const half = play(seated(), { ticks: 300, inputs: wander });
    const later = (tick: number, seat: number) => wander(tick + 300, seat);
    const kept = play(half.room, { ticks: 300, inputs: later });
    const carried = play(JSON.parse(JSON.stringify(half.room)) as Room, {
      ticks: 300,
      inputs: later,
    });

    expect(carried.states).toEqual(kept.states);
  });

  it('moves her no further in a second than her speed allows, however many inputs come', () => {
    // An open floor, so no wall stops her short of where her speed takes her.
    const setup = setupOn({ ...TEST_LEVEL, halfExtent: 30, blocks: [] });
    const toward = yawToward(-Math.PI / 2);
    const one = play(seated(setup), {
      setup,
      ticks: 60,
      inputs: (tick, seat) => (seat === 0 ? [input(tick, { forward: 1, yaw: toward })] : []),
    });
    const flood = play(seated(setup), {
      setup,
      ticks: 60,
      inputs: (tick, seat) =>
        seat === 0
          ? Array.from({ length: 100 }, (_, at) =>
              input(tick * 100 + at, { forward: 1, yaw: toward }),
            )
          : [],
    });
    const travelled = (room: Room) => {
      const { position } = playerOf(room, 0);
      return Math.hypot(position.x - spawnOf(setup, 0).x, position.z - spawnOf(setup, 0).z);
    };

    expect(travelled(one.room)).toBeGreaterThan(SPEED * 0.9);
    expect(travelled(flood.room)).toBeLessThanOrEqual(SPEED * 1);
    expect(travelled(flood.room)).toBe(travelled(one.room));
    expect(flood.room.seats[0]?.queue.waiting.length).toBeLessThanOrEqual(INPUT_QUEUE.most);
    expect(flood.room.seats[0]?.queue.caughtUp).toBe(0);
  });

  it('plays a stall’s late inputs out two a tick, never past her speed since they stopped', () => {
    const setup = setupOn({ ...TEST_LEVEL, halfExtent: 30, blocks: [] });
    const toward = yawToward(-Math.PI / 2);
    const forward = (seq: number) => input(seq, { forward: 1, yaw: toward });
    // Inputs 61 to 110 held by the link, and let go together on tick 111.
    const stalled = play(seated(setup), {
      setup,
      ticks: 240,
      inputs: (tick, seat) => {
        if (seat !== 0 || (tick > 60 && tick < 111)) {
          return [];
        }
        return tick === 111
          ? Array.from({ length: 51 }, (_, at) => forward(61 + at))
          : [forward(tick)];
      },
    });
    const steady = play(seated(setup), {
      setup,
      ticks: 240,
      inputs: (tick, seat) => (seat === 0 ? [forward(tick)] : []),
    });
    const from = (room: Room) => {
      const { position } = playerOf(room, 0);
      return Math.hypot(position.x - spawnOf(setup, 0).x, position.z - spawnOf(setup, 0).z);
    };
    const stopped = from(stalled.rooms[59]);
    const moves = stalled.rooms.slice(1).map((room, at) => from(room) - from(stalled.rooms[at]));

    // From the tick her inputs stopped coming, never further than her speed allows.
    const beyond = stalled.rooms
      .slice(60)
      .map((room, at) => from(room) - stopped - (SPEED * (at + 1)) / 60);
    expect(Math.max(...beyond)).toBeLessThanOrEqual(1e-9);
    // Catching up, two steps a tick; and no input of hers was thrown away for the stall.
    expect(Math.max(...moves)).toBeGreaterThan((1.9 * SPEED) / 60);
    expect(stalled.room.seats[0]?.queue.caughtUp).toBeGreaterThan(40);
    // She waited for her inputs, unstepped: at every tick she is where the same inputs put her
    // with no stall, as her page had her.
    expect(pathOf(stalled.rooms)).toEqual(steadyAlong(stalled.rooms, steady.rooms));
  });

  it('keeps her to the path her own inputs make, however late they come', () => {
    // Her wander among the test level's blocks (turns, strafes, jumps), held by the link for a
    // second and a half in every 200 ticks, then let go together: no tick steps her with an input
    // she did not send, so no state has her anywhere her page did not.
    const held = (tick: number) => tick % 200 > 100 && tick % 200 <= 190;
    const stalled = play(seated(), {
      ticks: 1200,
      inputs: (tick, seat) =>
        seat !== 0 || held(tick)
          ? []
          : tick % 200 === 191
            ? Array.from({ length: 91 }, (_, at) => wander(tick - 90 + at, 0)).flat()
            : wander(tick, 0),
    });
    const steady = play(seated(), {
      ticks: 1200,
      inputs: (tick, seat) => (seat === 0 ? wander(tick, 0) : []),
    });

    expect(pathOf(stalled.rooms)).toEqual(steadyAlong(stalled.rooms, steady.rooms));
    // Made up after each stall, and none of her inputs dropped.
    expect(stalled.room.seats[0]?.queue.caughtUp).toBeGreaterThan(0);
    expect(stalled.room.seats[0]?.queue.dropped).toBe(0);
  });

  it('lets players pass through each other', () => {
    // Ben starts 2 m to Ana's right, and walks left, through her and on.
    const { room } = play(seated(), {
      ticks: 60,
      inputs: (tick, seat) =>
        seat === 1 ? [input(tick, { forward: 1, yaw: yawToward(-Math.PI / 2) })] : [],
    });
    const same = play(placed(seated(), { index: 1, spot: spawnOf(SETUP, 0) }), {
      ticks: 30,
      inputs: (tick) => [input(tick, { forward: 1 })],
    });

    expect(playerOf(room, 1).position.x).toBeLessThan(spawnOf(SETUP, 0).x - PLAYER_SIZE.width * 2);
    expect(playerOf(room, 0).position).toEqual(spawnOf(SETUP, 0));
    expect(playerOf(same.room, 1)).toEqual(playerOf(same.room, 0));
  });

  it('keeps a dropped seat, standing still, and takes her player back where she stood', () => {
    const running = play(seated(), { ticks: 30, inputs: (tick) => [input(tick, { forward: 1 })] });
    const dropped = play(dropSeat(running.room, 0), {
      ticks: 60,
      inputs: (tick) => [input(100 + tick, { forward: 1 })],
    });
    const stood = playerOf(dropped.room, 0);
    const back = returnToSeat(dropped.room, 0);
    const walked = play(back, {
      ticks: 10,
      inputs: (tick, seat) => (seat === 0 ? [input(tick - 1, { forward: 1 })] : []),
    });

    expect(dropped.room.seats[0]?.connected).toBe(false);
    expect(Math.hypot(stood.velocity.x, stood.velocity.z)).toBe(0);
    expect(playerOf(dropped.rooms[30], 0)).toEqual(stood);
    expect(rosterOf(dropped.room).seats[0]).toMatchObject({ name: 'ana', connected: false });
    // A new connection starts its seq again, from 0.
    expect(walked.room.seats[0]?.queue.last?.seq).toBe(9);
    expect(playerOf(walked.room, 0).position).not.toEqual(stood.position);
  });

  it('frees a seat when its player leaves, for the next to start afresh', () => {
    const played = play(seated(), { ticks: 30, inputs: (tick) => [input(tick, { forward: 1 })] });
    const left = leaveSeat(played.room, { seat: 1, setup: SETUP });
    const next = takeSeat(left, { account: 'cy', name: 'Cy', loadout: HERS, setup: SETUP });

    expect(left.seats[1]).toBeNull();
    expect(stepRoom(left, { setup: SETUP }).room.seats[1]).toBeNull();
    expect(next?.seat).toBe(1);
    expect(next?.returning).toBe(false);
    const fresh = next && playerOf(next.room, 1);
    expect(fresh).toEqual(createPlayerState(fresh?.position ?? TEST_LEVEL.spawn));
    expect(fresh?.position).not.toEqual(playerOf(played.room, 1).position);
  });

  it('puts a player whose numbers break back in the match, alone, and says so', () => {
    const room = seated();
    const ana = playerOf(room, 0);
    const broken = moved(room, 0, { ...ana, position: { ...ana.position, x: Number.NaN } });
    const step = stepRoom(broken, { setup: SETUP });

    const again = playerOf(step.room, 0);
    expect(again).toEqual(createPlayerState(again.position));
    expect(placesOf(levelOf(SETUP.content, SETUP.level))).toContainEqual(again.position);
    expect(step.room.seats.map((seat) => seat?.returns)).toEqual([1, 0]);
    expect(step.events).toHaveLength(1);
    expect(step.events[0]).toMatchObject({ kind: 'reset', seat: 0, input: null });
    expect(Number.isNaN(step.events[0].player.position.x)).toBe(true);
    expect(playerOf(step.room, 1)).toEqual(playerOf(stepRoom(room, { setup: SETUP }).room, 1));
    expect(readServerMessage(step.state).ok).toBe(true);
  });

  it('holds a player sound only while every number is finite and she is on the level', () => {
    const fine = createPlayerState(at3(1, 0, 1));

    expect(isSound(fine, TEST_LEVEL)).toBe(true);
    expect(isSound({ ...fine, velocity: { x: Infinity, y: 0, z: 0 } }, TEST_LEVEL)).toBe(false);
    expect(isSound({ ...fine, facing: Number.NaN }, TEST_LEVEL)).toBe(false);
    expect(isSound({ ...fine, airTime: -Infinity }, TEST_LEVEL)).toBe(false);
    expect(isSound(createPlayerState(at3(TEST_LEVEL.halfExtent + 1, 0, 0)), TEST_LEVEL)).toBe(
      false,
    );
    expect(isSound(createPlayerState(at3(0, -0.5, 0)), TEST_LEVEL)).toBe(false);
  });

  it('seats as many players as it has seats: nothing assumes two', () => {
    const { room, states } = play(seated(SETUP, [HERS, HERS, HERS, HERS]), {
      ticks: 120,
      inputs: wander,
    });

    expect(room.seats.map((seat) => seat?.account)).toEqual(['ana', 'ben', 'cy', 'dee']);
    expect(stateIn(states[119]).seats).toHaveLength(4);
    expect(
      new Set([0, 1, 2, 3].map((seat) => JSON.stringify(playerOf(room, seat).position))).size,
    ).toBe(4);
  });

  it('notes the tick of the last input that asked for anything, for the server’s idle rule', () => {
    const { room } = play(seated(), {
      ticks: 20,
      inputs: (tick, seat) => (seat === 0 ? [input(tick, tick === 5 ? { turn: 1 } : {})] : []),
    });

    expect(room.seats[0]?.movedAt).toBe(5);
    expect(room.seats[1]?.movedAt).toBe(0);
  });

  it('tells its roster and its welcome as the protocol reads them', () => {
    const room = dropSeat(seated(), 1);
    const welcome = welcomeOf(room, {
      seat: 0,
      returning: false,
      refused: false,
      resume: 'r3sume-token',
    });

    expect(readServerMessage(JSON.stringify(rosterOf(room)))).toEqual({
      ok: true,
      message: {
        t: 'roster',
        seats: [
          { name: 'ana', connected: true, loadout: HERS },
          { name: null, connected: false, loadout: HERS },
        ],
      },
    });
    expect(readServerMessage(JSON.stringify(welcome))).toEqual({ ok: true, message: welcome });
    expect(welcome).toMatchObject({ room: 'K7QF3M', you: 0, tickRate: 60, sendRate: 60 });
    expect([TICK_RATE, SEND_RATE]).toEqual([60, 60]);
  });
});

describe('a room on yard', () => {
  const yard = levelOf(CONTENT, GAME_LEVEL);
  const setup = roomSetupOf(CONTENT, GAME_LEVEL);
  const loadouts = CONTENT.characters.slice(0, 2).map(defaultLoadout);

  it('never leaves a player inside a block, walking and jumping into each from every side', () => {
    let approaches = 0;
    // One room for every walk: making one takes longer than walking in it.
    const alone = seated(setup, loadouts.slice(0, 1));
    for (const block of yard.blocks) {
      const middle = { x: (block.min.x + block.max.x) / 2, z: (block.min.z + block.max.z) / 2 };
      const half = { x: (block.max.x - block.min.x) / 2, z: (block.max.z - block.min.z) / 2 };
      const sides = [
        { x: middle.x + half.x + 1.5, z: middle.z },
        { x: middle.x - half.x - 1.5, z: middle.z },
        { x: middle.x, z: middle.z + half.z + 1.5 },
        { x: middle.x, z: middle.z - half.z - 1.5 },
      ];
      for (const side of sides) {
        const start = at3(side.x, 0, side.z);
        const room = placed(alone, { index: 0, spot: start });
        const limit = yard.halfExtent - PLAYER_SIZE.width / 2;
        if (
          inABlock(playerOf(room, 0), yard) ||
          Math.max(Math.abs(side.x), Math.abs(side.z)) > limit
        ) {
          continue;
        }
        approaches += 1;
        const heading = Math.atan2(middle.x - side.x, middle.z - side.z);
        const { rooms } = play(room, {
          setup,
          ticks: 90,
          inputs: (tick, seat) =>
            seat === 0
              ? [input(tick, { forward: 1, yaw: yawToward(heading), jump: tick % 30 === 0 })]
              : [],
        });

        // One assertion a walk, not one a tick: there are some fifteen thousand ticks.
        const inside = rooms.findIndex((each) => inABlock(playerOf(each, 0), yard));
        expect(
          inside,
          `${JSON.stringify(block.min)} from ${JSON.stringify(side)}: the tick she is in it`,
        ).toBe(-1);
      }
    }

    expect(approaches).toBeGreaterThan(yard.blocks.length * 2);
  }, 20_000);

  it('keeps two wandering players out of every block, sound, for 30 seconds', () => {
    const { rooms } = play(seated(setup, loadouts), { setup, ticks: 30 * 60, inputs: wander });

    for (const room of rooms) {
      for (const index of [0, 1]) {
        expect(inABlock(playerOf(room, index), yard)).toBe(false);
        expect(isSound(playerOf(room, index), yard)).toBe(true);
      }
    }
  });
});

describe('what each player fires', () => {
  let rapier: RapierModule;

  beforeAll(async () => {
    rapier = await loadPhysics();
  });

  const setup = roomSetupOf(CONTENT, GAME_LEVEL);
  const [first] = CONTENT.characters;
  const ROCKETS: Loadout = {
    character: first.id,
    weapons: ['rocket-launcher', 'compact-gun'],
    drones: ['sentinel', 'medic'],
  };
  const CHARGES: Loadout = { ...ROCKETS, weapons: ['c4', 'frag-grenade'] };

  /** `run` with a physics world for each of a room's two seats, freed after it. */
  function withWorlds<T>(run: (bodies: PhysicsWorld[]) => T): T {
    const bodies = [0, 1].map(() =>
      createPhysicsWorld(rapier, { level: levelOf(CONTENT, GAME_LEVEL) }),
    );
    try {
      return run(bodies);
    } finally {
      bodies.forEach((world) => world.dispose());
    }
  }

  /** Every press of a trigger held for `held` of each `every` ticks. */
  function firing(tick: number, { held, every }: { held: number; every: number }) {
    const at = tick % every;

    return { held: at < held, pressed: at === 0, released: at === held };
  }

  /** Down a little: at the floor some ten metres ahead, unless a wall is nearer. */
  const SLANT = { x: 0, y: -0.2, z: -0.98 };

  /** An aim at the floor just ahead of where seat `seat` starts. */
  function atTheFloor(seat: number): PlayerInput['aim'] {
    const { x, z } = spawnOf(setup, seat);

    return { origin: { x, y: 2, z }, direction: { x: 0, y: -0.8, z: -0.6 }, near: 0 };
  }

  it('is in every state: her weapon, her rockets and the blasts, with no debug’s lists', () => {
    const { states } = withWorlds((bodies) =>
      play(seated(setup, [ROCKETS, CHARGES]), {
        setup,
        bodies,
        ticks: 400,
        // Her rockets far off, past where their fuzes arm; his charges on the floor at his feet.
        inputs: (tick, seat) => [
          input(tick, {
            trigger: firing(tick, { held: 5, every: 30 }),
            aim: seat === 1 ? atTheFloor(seat) : { ...atTheFloor(seat), direction: SLANT },
          }),
        ],
      }),
    );
    const read = states.map(stateIn);

    expect(
      read.some(({ rockets }) => JSON.stringify(rockets[0]) !== JSON.stringify(rockets[1])),
    ).toBe(true);
    expect(
      read.some(({ planted }) => JSON.stringify(planted[0]) !== JSON.stringify(planted[1])),
    ).toBe(true);
    expect(read.some(({ explosions }) => explosions.going.length > 0)).toBe(true);
    expect(states.some((state) => /"(among|interceptions)"/.test(state))).toBe(false);
    expect(read.some(({ events }) => events.some((event) => event.kind === 'sound'))).toBe(true);
  });

  it('plays the same whoever is beside her, and hurts nobody else', () => {
    const alone = withWorlds((bodies) =>
      play(seated(setup, [ROCKETS, CHARGES]), {
        setup,
        bodies,
        ticks: 600,
        inputs: (tick, seat) => (seat === 0 ? wander(tick, 0) : []),
      }),
    );
    const beside = withWorlds((bodies) =>
      play(seated(setup, [ROCKETS, CHARGES]), { setup, bodies, ticks: 600, inputs: wander }),
    );

    expect(beside.rooms.map((room) => room.match.seats[0])).toEqual(
      alone.rooms.map((room) => room.match.seats[0]),
    );
    const { health } = characterTuningOf(seatSetupOf(matchSetupOf(alone.room, setup), 1));
    // Ben stood still beside her rockets for ten seconds.
    expect(alone.rooms.every((room) => room.match.seats[1].vitals.health === health)).toBe(true);
  });

  it('comes no faster from a page that says the trigger was pressed on every input', () => {
    const fired = (press: (tick: number) => PlayerInput['trigger']) =>
      withWorlds((bodies) =>
        play(seated(setup, [ROCKETS, CHARGES]), {
          setup,
          bodies,
          ticks: 600,
          inputs: (tick, seat) => (seat === 0 ? [input(tick, { trigger: press(tick) })] : []),
        }),
      ).states.flatMap((state) =>
        stateIn(state).events.filter((event) => event.kind === 'reloading'),
      ).length;
    const lying = fired(() => ({ held: true, pressed: true, released: true }));
    // Its 20 shots a minute, and the one ready as she starts.
    expect(lying).toBeGreaterThan(0);
    expect(lying).toBeLessThanOrEqual(4);
  });

  it('goes as far as an honest aim’s, however long the direction sent', () => {
    const along = (size: number) =>
      play(seated(setup, [ROCKETS, CHARGES]), {
        setup,
        ticks: 120,
        inputs: (tick, seat) =>
          seat === 0
            ? [
                input(tick, {
                  aim: {
                    origin: { x: 0, y: 2, z: 0 },
                    direction: { x: 0, y: 0, z: -size },
                    near: 1,
                  },
                  trigger: firing(tick, { held: 5, every: 30 }),
                }),
              ]
            : [],
      }).room.match;

    expect(along(8)).toEqual(along(1));
  });

  it('is her character’s own loadout when she asks for one she may not have', () => {
    const own = defaultLoadout(first);
    const refused: Loadout[] = [
      { ...ROCKETS, character: 'nobody' },
      { ...ROCKETS, weapons: ['iron-reaper'] },
      { ...ROCKETS, weapons: first.arsenal.slice(0, 3) },
      { ...ROCKETS, weapons: [] },
      { ...ROCKETS, weapons: ['c4', 'c4'] },
      { ...ROCKETS, drones: Array.from({ length: 16 }, () => 'sentinel') },
      { ...ROCKETS, drones: ['__proto__', 'constructor'] },
    ];
    for (const loadout of refused) {
      const room = createRoom({ code: 'K7QF3M', setup, seats: 2 });
      const taken = takeSeat(room, { account: 'ana', name: null, loadout, setup });

      expect(taken?.refused, JSON.stringify(loadout)).toBe(true);
      expect(taken?.room.loadouts[0], JSON.stringify(loadout)).toEqual(own);
      expect(taken && rosterOf(taken.room).seats[0]?.loadout).toEqual(own);
    }
    const allowed = takeSeat(createRoom({ code: 'K7QF3M', setup, seats: 2 }), {
      account: 'ana',
      name: null,
      loadout: CHARGES,
      setup,
    });
    expect(allowed?.refused).toBe(false);
    expect(allowed?.room.loadouts[0]).toEqual(CHARGES);
  });

  it('goes with her when she leaves, and the next in her seat starts with her own', () => {
    withWorlds((bodies) => {
      const played = play(seated(setup, [CHARGES, ROCKETS]), {
        setup,
        bodies,
        ticks: 200,
        inputs: (tick) => [input(tick, { trigger: firing(tick, { held: 5, every: 30 }) })],
      });
      const left = leaveSeat(played.room, { seat: 1, setup });
      const fresh = createMatchState(matchSetupOf(left, setup));
      const next = takeSeat(left, { account: 'cy', name: 'Cy', loadout: CHARGES, setup });

      expect(played.room.match.shared.rockets[1]).not.toEqual(fresh.shared.rockets[1]);
      expect(left.match.shared.rockets[1]).toEqual(fresh.shared.rockets[1]);
      expect(left.match.shared.before.rockets[1]).toEqual(fresh.shared.rockets[1]);
      // Ana's stay as they were.
      expect(left.match.seats[0]).toBe(played.room.match.seats[0]);
      expect(left.match.shared.planted[0]).toBe(played.room.match.shared.planted[0]);
      expect(next?.room.loadouts).toEqual([CHARGES, CHARGES]);
      expect(next?.room.match.seats[1].weapons).toEqual(fresh.seats[1].weapons);
    });
  });

  it('flies on while her seat is kept, her trigger let go of', () => {
    withWorlds((bodies) => {
      const held = { held: true, pressed: false, released: false };
      const played = play(seated(setup, [{ ...ROCKETS, weapons: ['laser'] }, CHARGES]), {
        setup,
        bodies,
        ticks: 60,
        inputs: (tick) => [input(tick, { trigger: { ...held, pressed: tick === 1 } })],
      });
      const dropped = stepRoom(dropSeat(played.room, 0), { setup, bodies }).room;

      expect(played.room.match.seats[0].beam).not.toBeNull();
      expect(dropped.match.seats[0].beam).toBeNull();
      // She keeps facing where she faced.
      expect(dropped.match.seats[0].heading).toBe(played.room.match.seats[0].heading);
    });
  });

  it('starts her seat again when any number of hers breaks, in her weapon’s too', () => {
    const room = seated(setup, [ROCKETS, CHARGES]);
    const broken: Room = {
      ...room,
      match: {
        ...room.match,
        seats: room.match.seats.map((her, at) =>
          at === 0 ? { ...her, vitals: { ...her.vitals, health: Number.NaN } } : her,
        ),
      },
    };
    const step = stepRoom(broken, { setup });

    expect(step.events).toMatchObject([{ kind: 'reset', seat: 0 }]);
    const { position } = playerOf(step.room, 0);
    const fresh = createMatchState(matchSetupOf(room, setup), [position]);
    expect(step.room.match.seats[0]).toEqual(fresh.seats[0]);
    expect(step.room.match.seats[1]).toEqual(stepRoom(room, { setup }).room.match.seats[1]);
  });

  it('never breaks a room, whatever the readers let through', () => {
    // Every input here is one `readClientMessage` takes, at the edges of what it takes.
    const { origin: far, near, direction } = INPUT_BOUNDS;
    const edge = (values: readonly number[], roll: number) =>
      values[Math.floor(roll * values.length)];
    const wild = (tick: number, seat: number): PlayerInput => {
      const roll = (salt: number) => chance([tick, seat, salt]);
      const place = [-far, -12, -0.5, 0, 1e-300, 1.2, 9, far];
      const part = [-direction.most / 2, -1, -1e-9, 0, 0.3, 1, direction.most / 2];
      const axis = (salt: number) => (Math.floor(roll(salt) * 3) - 1) as PlayerInput['forward'];
      const way = { x: edge(part, roll(4)), y: edge(part, roll(5)), z: edge(part, roll(6)) };
      const slow = (salt: number) => chance([tick >> 4, seat, salt]);

      return input(tick, {
        forward: axis(1),
        strafe: axis(2),
        turn: axis(3),
        jump: roll(7) < 0.1,
        run: roll(8) < 0.5,
        yaw: (roll(9) * 4 - 2) * Math.PI,
        aim: {
          origin: { x: edge(place, roll(10)), y: edge(place, roll(11)), z: edge(place, roll(12)) },
          direction: Math.hypot(way.x, way.y, way.z) < direction.least ? { x: 0, y: 1, z: 0 } : way,
          near: edge([0, 1, near], roll(13)),
        },
        trigger: { held: slow(14) < 0.7, pressed: roll(15) < 0.2, released: roll(16) < 0.1 },
        pick: roll(17) < 0.02 ? (edge([1, 2, 3, 4], roll(18)) as 1 | 2 | 3 | 4) : null,
        swap: roll(19) < 0.01,
        reload: roll(20) < 0.01,
        detonate: roll(21) < 0.02,
      });
    };
    const read = (each: PlayerInput): PlayerInput => {
      const back = readClientMessage(encodeMessage({ t: 'input', ...each, at: 1 }));
      if (!back.ok || back.message.t !== 'input') {
        throw new Error(`Refused: ${JSON.stringify(each)}`);
      }
      return back.message;
    };
    const plays = CONTENT.characters.flatMap(({ id, arsenal, carries }) =>
      arsenal.map((weapon, at): Loadout => ({
        character: id,
        weapons: [weapon, arsenal[(at + 1) % arsenal.length]],
        drones: Array.from(
          { length: carries.drones },
          (_, slot) => CONTENT.drones[(at + slot) % CONTENT.drones.length].id,
        ),
      })),
    );
    for (const [at, loadout] of plays.entries()) {
      const other = plays[(at + 5) % plays.length];
      expect(loadoutProblems(loadout, { content: CONTENT })).toEqual([]);
      const { rooms, states } = withWorlds((bodies) =>
        play(seated(setup, [loadout, other]), {
          setup,
          bodies,
          ticks: 500,
          inputs: (tick, seat) => [read(wild(tick + at * 1000, seat))],
        }),
      );

      // Played on, never started again, and read by the page to the last state.
      expect(rooms.at(-1)?.tick).toBe(500);
      expect(stateIn(states[499]).seats.every((each) => each !== null)).toBe(true);
    }
  }, 20_000);
});

/** A point. */
function at3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}
