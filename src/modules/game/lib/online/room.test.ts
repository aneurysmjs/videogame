import { describe, expect, it } from 'vitest';
import { CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import { STEP } from '@/modules/game/lib/clock';
import { levelOf } from '@/modules/game/lib/content';
import { applyControls } from '@/modules/game/lib/controls';
import { TEST_LEVEL, TEST_TUNING } from '@/modules/game/lib/fixtures';
import { chance } from '@/modules/game/lib/hash';
import type { Level, Vec3 } from '@/modules/game/lib/level';
import { INPUT_QUEUE } from '@/modules/game/lib/online/inputQueue';
import { type PlayerInput, readServerMessage } from '@/modules/game/lib/online/protocol';
import {
  createRoom,
  dropSeat,
  isSound,
  leaveSeat,
  queueSeatInput,
  returnToSeat,
  type Room,
  type RoomSetup,
  rosterOf,
  SEND_RATE,
  seatOf,
  stepRoom,
  TICK_RATE,
  takeSeat,
  welcomeOf,
} from '@/modules/game/lib/online/room';
import { spawnsOf } from '@/modules/game/lib/online/spawns';
import { cameraYawBehind } from '@/modules/game/lib/orbit';
import {
  createPlayerState,
  overlaps,
  PLAYER_SIZE,
  type PlayerState,
  playerBox,
  stepPlayer,
} from '@/modules/game/lib/physics';

const SPEED = TEST_TUNING.characters['test-player'].speed;

/** A room's setup on `level`, for `seats` seats, at the tests' speed. */
function setupOn(level: Level, seats = 2): RoomSetup {
  return { level, spawns: spawnsOf(level, seats), speed: SPEED };
}

const SETUP = setupOn(TEST_LEVEL);

/** Input `seq`, standing still unless `change` says otherwise. */
function input(seq: number, change: Partial<PlayerInput> = {}): PlayerInput {
  return { seq, forward: 0, strafe: 0, turn: 0, jump: false, yaw: 0, pointing: null, ...change };
}

/** The camera's yaw that walks her toward `heading` (`facing` convention: 0 faces +z). */
function yawToward(heading: number): number {
  return cameraYawBehind(heading);
}

/** A room on `setup` with a player in each seat, `ana` and then `ben`, `cy`…. */
function seated(setup: RoomSetup = SETUP, seats = setup.spawns.length): Room {
  let room = createRoom({ code: 'K7QF3M', level: 'test-level', seats });
  for (const account of ['ana', 'ben', 'cy', 'dee'].slice(0, seats)) {
    const taken = takeSeat(room, { account, name: account === 'ben' ? null : account, setup });
    room = taken ? taken.room : room;
  }

  return room;
}

interface PlacedParams {
  index: number;
  spot: Vec3;
}

/** `room` with seat `index`'s player standing at `spot`. */
function placed(room: Room, { index, spot }: PlacedParams): Room {
  return {
    ...room,
    seats: room.seats.map((seat, at) =>
      seat && at === index ? { ...seat, player: createPlayerState(spot) } : seat,
    ),
  };
}

interface PlayParams {
  setup?: RoomSetup;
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
function play(room: Room, { setup = SETUP, ticks, inputs }: PlayParams): Played {
  const states: string[] = [];
  const rooms: Room[] = [];
  let current = room;
  for (let tick = 1; tick <= ticks; tick++) {
    for (const [seat] of current.seats.entries()) {
      for (const each of inputs(tick, seat)) {
        current = queueSeatInput(current, { seat, input: each });
      }
    }
    const step = stepRoom(current, setup);
    current = step.room;
    states.push(step.state);
    rooms.push(current);
  }

  return { room: current, states, rooms };
}

/** A walk that turns, strafes, jumps and points: the same for the same tick and seat. */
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
      pointing: roll(5) < 0.3 ? (roll(6) * 2 - 1) * Math.PI : null,
    }),
  ];
}

/** The player of seat `index`. */
function playerOf(room: Room, index: number): PlayerState {
  const seat = room.seats[index];
  if (!seat) {
    throw new Error(`Seat ${index} is free.`);
  }

  return seat.player;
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
    expect(createRoom({ code: 'K7QF3M', level: 'yard', seats: 2 })).toEqual({
      code: 'K7QF3M',
      level: 'yard',
      tick: 0,
      seats: [null, null],
    });
  });

  it('seats players in turn, each at their seat’s spawn, until it is full', () => {
    const room = seated();

    expect(room.seats.map((seat) => seat?.account)).toEqual(['ana', 'ben']);
    expect(playerOf(room, 0)).toEqual(createPlayerState(SETUP.spawns[0]));
    expect(playerOf(room, 1)).toEqual(createPlayerState(SETUP.spawns[1]));
    expect(room.seats[1]?.name).toBeNull();
    expect(takeSeat(room, { account: 'cy', name: 'cy', setup: SETUP })).toBeNull();
    expect(seatOf(room, 'ben')).toBe(1);
    expect(seatOf(room, 'cy')).toBeNull();
  });

  it('gives an account the seat it holds, where she stands, connected again', () => {
    const moved = play(seated(), { ticks: 30, inputs: (tick) => [input(tick, { forward: 1 })] });
    const dropped = dropSeat(moved.room, 0);
    const back = takeSeat(dropped, { account: 'ana', name: 'ana', setup: SETUP });

    expect(back?.seat).toBe(0);
    expect(back?.returning).toBe(true);
    expect(back?.room.seats[0]?.connected).toBe(true);
    expect(back && playerOf(back.room, 0)).toEqual(playerOf(dropped, 0));
  });

  it('moves a seat with the calls single-player makes, with the same arguments', () => {
    // stepGame: applyControls with the camera's yaw, her heading and what she points at, then
    // stepPlayer against the level's blocks at the tuning's speed (lib/game.ts).
    const { rooms } = play(seated(), {
      ticks: 240,
      inputs: (tick, seat) => (seat === 0 ? wander(tick, 0) : []),
    });
    let player = createPlayerState(SETUP.spawns[0]);
    for (const [at, room] of rooms.entries()) {
      const [asked] = wander(at + 1, 0);
      const controlled = applyControls(asked, {
        aim: { cameraYaw: asked.yaw, heading: player.facing },
        pointing: asked.pointing,
        dt: STEP,
      });
      player = stepPlayer(player, {
        input: controlled.move,
        level: TEST_LEVEL,
        dt: STEP,
        speed: SPEED,
      });

      expect(playerOf(room, 0), `tick ${at + 1}`).toEqual(player);
    }
    expect(player.position).not.toEqual(SETUP.spawns[0]);
  });

  it('counts its ticks, and encodes its state once a tick as the protocol reads it', () => {
    const { room, states } = play(seated(), {
      ticks: 3,
      inputs: (tick, seat) => (seat === 0 ? [input(tick + 9, { forward: 1 })] : []),
    });
    const last = readServerMessage(states[2]);

    expect(room.tick).toBe(3);
    expect(last).toEqual({
      ok: true,
      message: {
        t: 'state',
        tick: 3,
        seats: [
          { connected: true, ack: 12, player: playerOf(room, 0) },
          { connected: true, ack: null, player: playerOf(room, 1) },
        ],
      },
    });
  });

  it('acknowledges the input each step used, the last one again when none came', () => {
    const { states } = play(seated(), {
      ticks: 4,
      inputs: (tick, seat) => (seat === 0 && tick <= 2 ? [input(tick)] : []),
    });
    const acks = states.map((state) => {
      const read = readServerMessage(state);
      return read.ok && read.message.t === 'state' ? read.message.seats[0]?.ack : undefined;
    });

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
      return Math.hypot(position.x - setup.spawns[0].x, position.z - setup.spawns[0].z);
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
      return Math.hypot(position.x - setup.spawns[0].x, position.z - setup.spawns[0].z);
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
    const same = play(placed(seated(), { index: 1, spot: SETUP.spawns[0] }), {
      ticks: 30,
      inputs: (tick) => [input(tick, { forward: 1 })],
    });

    expect(playerOf(room, 1).position.x).toBeLessThan(SETUP.spawns[0].x - PLAYER_SIZE.width * 2);
    expect(playerOf(room, 0).position).toEqual(SETUP.spawns[0]);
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
    expect(dropped.rooms[30].seats[0]?.player).toEqual(stood);
    expect(rosterOf(dropped.room).seats[0]).toEqual({ name: 'ana', connected: false });
    // A new connection starts its seq again, from 0.
    expect(walked.room.seats[0]?.queue.last?.seq).toBe(9);
    expect(playerOf(walked.room, 0).position).not.toEqual(stood.position);
  });

  it('frees a seat when its player leaves, for the next to start at its spawn', () => {
    const played = play(seated(), { ticks: 30, inputs: (tick) => [input(tick, { forward: 1 })] });
    const left = leaveSeat(played.room, 1);
    const next = takeSeat(left, { account: 'cy', name: 'Cy', setup: SETUP });

    expect(left.seats[1]).toBeNull();
    expect(stepRoom(left, SETUP).room.seats[1]).toBeNull();
    expect(next?.seat).toBe(1);
    expect(next?.returning).toBe(false);
    expect(next && playerOf(next.room, 1)).toEqual(createPlayerState(SETUP.spawns[1]));
  });

  it('puts a player whose numbers break back on her spawn, alone, and says so', () => {
    const room = seated();
    const ana = playerOf(room, 0);
    const broken: Room = {
      ...room,
      seats: room.seats.map((seat, at) =>
        seat && at === 0
          ? { ...seat, player: { ...ana, position: { ...ana.position, x: Number.NaN } } }
          : seat,
      ),
    };
    const step = stepRoom(broken, SETUP);

    expect(playerOf(step.room, 0)).toEqual(createPlayerState(SETUP.spawns[0]));
    expect(step.events).toHaveLength(1);
    expect(step.events[0]).toMatchObject({ kind: 'reset', seat: 0, input: null });
    expect(Number.isNaN(step.events[0].player.position.x)).toBe(true);
    expect(playerOf(step.room, 1)).toEqual(playerOf(stepRoom(room, SETUP).room, 1));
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
    const setup = setupOn(TEST_LEVEL, 4);
    const { room, states } = play(seated(setup), { setup, ticks: 120, inputs: wander });
    const last = readServerMessage(states.at(-1) ?? '');

    expect(room.seats.map((seat) => seat?.account)).toEqual(['ana', 'ben', 'cy', 'dee']);
    expect(last.ok && last.message.t === 'state' && last.message.seats).toHaveLength(4);
    expect(new Set(room.seats.map((seat) => JSON.stringify(seat?.player.position))).size).toBe(4);
  });

  it('notes the tick of the last input that asked to move, for the server’s idle rule', () => {
    const { room } = play(seated(), {
      ticks: 20,
      inputs: (tick, seat) => (seat === 0 ? [input(tick, tick === 5 ? { turn: 1 } : {})] : []),
    });

    expect(room.seats[0]?.movedAt).toBe(5);
    expect(room.seats[1]?.movedAt).toBe(0);
  });

  it('tells its roster and its welcome as the protocol reads them', () => {
    const room = dropSeat(seated(), 1);
    const welcome = welcomeOf(room, { seat: 0, returning: false, resume: 'r3sume-token' });

    expect(readServerMessage(JSON.stringify(rosterOf(room)))).toEqual({
      ok: true,
      message: {
        t: 'roster',
        seats: [
          { name: 'ana', connected: true },
          { name: null, connected: false },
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
  const setup = setupOn(yard);

  it('never leaves a player inside a block, walking and jumping into each from every side', () => {
    let approaches = 0;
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
        const room = placed(seated(setup), { index: 0, spot: start });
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

        for (const [tick, each] of rooms.entries()) {
          expect(
            inABlock(playerOf(each, 0), yard),
            `${JSON.stringify(block.min)} from ${JSON.stringify(side)}, tick ${tick + 1}`,
          ).toBe(false);
        }
      }
    }

    expect(approaches).toBeGreaterThan(yard.blocks.length * 2);
  });

  it('keeps two wandering players out of every block, sound, for 30 seconds', () => {
    const { rooms } = play(seated(setup), { setup, ticks: 30 * 60, inputs: wander });

    for (const room of rooms) {
      for (const index of [0, 1]) {
        expect(inABlock(playerOf(room, index), yard)).toBe(false);
        expect(isSound(playerOf(room, index), yard)).toBe(true);
      }
    }
  });
});

/** A point. */
function at3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}
