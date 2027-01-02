import { describe, expect, it } from 'vitest';
import { CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import { levelOf } from '@/modules/game/lib/content';
import { TEST_INPUT } from '@/modules/game/lib/fixtures';
import { chance } from '@/modules/game/lib/hash';
import type { Vec3 } from '@/modules/game/lib/level';
import { defaultLoadout } from '@/modules/game/lib/loadout';
import { LOOK_BACK } from '@/modules/game/lib/online/lookBack';
import type { PlayerInput } from '@/modules/game/lib/online/protocol';
import {
  createRoom,
  dropSeat,
  leaveSeat,
  queueSeatInput,
  returnToSeat,
  type Room,
  type RoomStep,
  stepRoom,
  takeSeat,
  TICK_RATE,
} from '@/modules/game/lib/online/room';
import { roomSetupOf } from '@/modules/game/lib/online/roomSetup';
import { isSeen, placesOf, SPAWNS } from '@/modules/game/lib/online/spawns';
import { playerBox } from '@/modules/game/lib/physics';
import { VITALS } from '@/modules/game/lib/vitals';

/** Where a room puts its players, and what it remembers of where they have been. */

const SETUP = roomSetupOf(CONTENT, GAME_LEVEL);
const LEVEL = levelOf(CONTENT, GAME_LEVEL);
const HERS = defaultLoadout(CONTENT.characters[0]);
const LENS = CONTENT.camera.settings;

function join(room: Room, account: string): Room {
  const taken = takeSeat(room, { account, name: account, loadout: HERS, setup: SETUP });
  if (!taken) {
    throw new Error('The room is full.');
  }

  return taken.room;
}

/** A room `code` with Ana, then Ben, in it. */
function two(code = 'K7QF3M'): Room {
  return join(join(createRoom({ code, setup: SETUP, seats: 2 }), 'ana'), 'ben');
}

function placeOf(room: Room, seat: number): Vec3 {
  return room.match.seats[seat].player.position;
}

/** Whether `place` is out of sight of one at `foe` and far from her. */
function isApart(place: Vec3, foe: Vec3): boolean {
  const away = Math.hypot(place.x - foe.x, place.z - foe.z);

  return !isSeen(place, foe, { level: LEVEL, lens: LENS }) && away >= SPAWNS.far * LEVEL.halfExtent;
}

/** `room` with each of `seats` down, due back in the next step. */
function down(room: Room, seats: readonly number[]): Room {
  const match = room.match.seats.map((her, seat) =>
    seats.includes(seat)
      ? { ...her, vitals: { ...her.vitals, health: 0, downFor: VITALS.respawnDelay } }
      : her,
  );

  return { ...room, match: { ...room.match, seats: match } };
}

const step = (room: Room): RoomStep => stepRoom(room, { setup: SETUP });

/** `room` after `ticks` steps with `inputs` queued for each seat before each. */
function play(
  room: Room,
  ticks: number,
  inputs: (tick: number, seat: number) => PlayerInput | null = () => null,
): Room {
  let now = room;
  for (let n = 0; n < ticks; n++) {
    const tick = now.tick + 1;
    for (const seat of now.seats.keys()) {
      const input = inputs(tick, seat);
      now = input ? queueSeatInput(now, { seat, input }) : now;
    }
    ({ room: now } = step(now));
  }

  return now;
}

const input = (seq: number, change: Partial<PlayerInput> = {}): PlayerInput => ({
  ...TEST_INPUT,
  seq,
  ...change,
});

const codes = Array.from({ length: 30 }, (_, at) => `ROOM${at}`);

describe('where a room starts its players', () => {
  it('is out of each other’s sight and far apart, and elsewhere in another room', () => {
    const rooms = codes.map(two);

    for (const room of rooms) {
      expect(isApart(placeOf(room, 1), placeOf(room, 0)), room.code).toBe(true);
    }
    expect(new Set(rooms.map((room) => JSON.stringify(placeOf(room, 0)))).size).toBeGreaterThan(15);
  });

  it('is the same for the same room, and its state is what JSON says of it', () => {
    expect(two()).toEqual(two());
    expect(JSON.parse(JSON.stringify(two()))).toEqual(two());
  });

  it('hides from a player who dropped, and not from a seat nobody has', () => {
    const dropped = dropSeat(
      join(createRoom({ code: 'AAAAAA', setup: SETUP, seats: 2 }), 'ana'),
      0,
    );
    const joined = join(dropped, 'ben');
    expect(isApart(placeOf(joined, 1), placeOf(joined, 0))).toBe(true);

    // With Ana gone the stand-in is at the level's spawn: some of the next start in its sight.
    const after = codes
      .slice(0, 12)
      .map((code) => join(leaveSeat(two(code), { seat: 0, setup: SETUP }), 'cy'));
    expect(after.every((room) => isApart(placeOf(room, 0), placeOf(room, 1)))).toBe(true);
    const alone = codes
      .slice(0, 12)
      .map((code) => join(createRoom({ code, setup: SETUP, seats: 2 }), 'ana'));
    expect(
      alone.some((room) => isSeen(placeOf(room, 0), LEVEL.spawn, { level: LEVEL, lens: LENS })),
    ).toBe(true);
  });
});

describe('where a room brings a player back', () => {
  it('is out of the other’s sight and far, and somewhere else each time', () => {
    let room = two();
    const places: Vec3[] = [];
    for (let n = 0; n < 12; n++) {
      ({ room } = step(down(room, [0])));
      expect(room.match.seats[0].vitals.downFor).toBeNull();
      expect(isApart(placeOf(room, 0), placeOf(room, 1))).toBe(true);
      places.push(placeOf(room, 0));
    }

    expect(room.seats.map((seat) => seat?.returns)).toEqual([12, 0]);
    expect(new Set(places.map((place) => JSON.stringify(place))).size).toBeGreaterThan(5);
  });

  it('is any place when the other is down too', () => {
    const waiting = codes.map((code) => {
      const room = down(two(code), [0, 1]);
      const [ana, ben] = room.match.seats;
      const later = { ...ben, vitals: { ...ben.vitals, downFor: 0 } };
      return step({ ...room, match: { ...room.match, seats: [ana, later] } }).room;
    });

    expect(waiting.every((room) => room.match.seats[1].vitals.downFor !== null)).toBe(true);
    expect(waiting.some((room) => !isApart(placeOf(room, 0), placeOf(room, 1)))).toBe(true);
  });

  it('is apart for two back in the same tick, the first to have joined placed first', () => {
    for (const code of codes) {
      const { room } = step(down(two(code), [0, 1]));

      expect(isApart(placeOf(room, 1), placeOf(room, 0)), code).toBe(true);
      expect(placesOf(LEVEL)).toContainEqual(placeOf(room, 0));
    }
  });
});

describe('a room with its seats swapped', () => {
  /** `room` with each player in the other's seat: who joined first stays who did. */
  const swapped = (room: Room): Room => ({
    ...room,
    seats: [...room.seats].reverse(),
    loadouts: [...room.loadouts].reverse(),
    match: { ...room.match, seats: [...room.match.seats].reverse() },
  });

  it('gives each player the same places, the same path and the same looks', () => {
    const wander = (tick: number, who: number): PlayerInput => {
      const axis = (salt: number) =>
        (Math.floor(chance([tick >> 4, who, salt]) * 3) - 1) as PlayerInput['forward'];

      return input(tick, {
        forward: axis(1),
        strafe: axis(2),
        yaw: chance([tick >> 4, who, 3]) * 6 - 3,
        trigger: { held: tick % 40 < 20, pressed: tick % 40 === 0, released: tick % 40 === 20 },
        seen: Math.max(0, tick - 9.75 - who),
      });
    };
    const both = [two(), swapped(two())];
    for (let tick = 1; tick <= 600; tick++) {
      const steps = both.map((room, order) => {
        // Down one at a time, and both at once.
        const due = [0, 1].filter((who) => tick % 200 === 0 || tick % 90 === who * 45);
        const ready = down(
          room,
          due.map((who) => (order === 0 ? who : 1 - who)),
        );
        const queued = [0, 1].reduce(
          (now, seat) =>
            queueSeatInput(now, { seat, input: wander(tick, order === 0 ? seat : 1 - seat) }),
          ready,
        );
        return step(queued);
      });
      both.splice(0, 2, ...steps.map(({ room }) => room));
      const [as, other] = steps.map(({ room, looks }, order) =>
        [0, 1].map((who) => {
          const seat = order === 0 ? who : 1 - who;
          return {
            player: room.match.seats[seat].player,
            vitals: room.match.seats[seat].vitals,
            kept: room.seats[seat],
            looks: looks[seat].map(({ boxes, ...look }) => ({
              ...look,
              boxes: boxes.map(({ box }) => box),
            })),
          };
        }),
      );

      expect(other, `tick ${tick}`).toEqual(as);
    }
    expect(both[0].seats.every((seat) => (seat?.returns ?? 0) > 5)).toBe(true);
  });
});

describe('what a room remembers of where its players were', () => {
  it('is each tick she stood, for half a second, and where her player is now', () => {
    const room = play(two(), 50, (tick, seat) => (seat === 0 ? input(tick, { forward: 1 }) : null));
    const history = room.seats[0]?.history;

    expect(history?.tick).toBe(room.tick);
    expect(history?.stood).toHaveLength(LOOK_BACK.keep);
    expect(history?.stood.at(-1)).toEqual({ position: placeOf(room, 0), up: true });
  });

  it('is emptied when she comes back, when her numbers break and when her seat is taken', () => {
    const room = play(two(), 20);
    const back = step(down(room, [1])).room;
    const [ana, ben] = room.match.seats;
    const lost = { ...ben, player: { ...ben.player, position: { x: Number.NaN, y: 0, z: 0 } } };
    const reset = step({ ...room, match: { ...room.match, seats: [ana, lost] } });
    const taken = join(leaveSeat(room, { seat: 1, setup: SETUP }), 'cy');

    expect(reset.events).toHaveLength(1);
    for (const again of [back, reset.room, step(taken).room]) {
      expect(again.seats[1]?.history.stood).toEqual([{ position: placeOf(again, 1), up: true }]);
      expect(again.seats[0]?.history.stood).toHaveLength(21);
    }
    expect(isApart(placeOf(reset.room, 1), placeOf(reset.room, 0))).toBe(true);
  });

  it('goes on through a drop, and the last moment she saw too', () => {
    const room = play(two(), 20, (tick, seat) =>
      seat === 0 ? input(tick, { seen: tick - 1 }) : null,
    );
    const back = step(returnToSeat(dropSeat(room, 0), 0)).room;

    expect(room.seats[0]?.seen).not.toBeNull();
    expect(back.seats[0]?.seen).toBe(room.seats[0]?.seen);
    expect(back.seats[0]?.history.stood).toHaveLength(21);
  });
});

describe('what an input is judged by', () => {
  /** Ana's looks at the input she sends with `seen`, in the tick it is used. */
  const looksAt = (room: Room, seen: number | null) => {
    let now = queueSeatInput(room, { seat: 0, input: input(1000, { seen }) });
    for (let n = 0; n < 8; n++) {
      const stepped = step(now);
      if (stepped.looks[0].length > 0) {
        return { looks: stepped.looks[0], tick: stepped.room.tick };
      }
      now = stepped.room;
    }
    throw new Error('The input was never used.');
  };
  const walked = play(two(), TICK_RATE, (tick, seat) =>
    seat === 1 ? input(tick, { forward: 1 }) : null,
  );

  it('is the other’s box at the moment it was made, and never her own', () => {
    const { looks, tick } = looksAt(walked, walked.tick - 5);
    const then = walked.seats[1]?.history.stood.at(-6)?.position;

    expect(then).not.toEqual(placeOf(walked, 1));
    expect(looks).toEqual([
      {
        asked: tick - (walked.tick - 5),
        held: null,
        boxes: [{ seat: 1, box: playerBox(then ?? LEVEL.spawn) }],
      },
    ]);
  });

  it('is nobody when the other’s seat is free: a stand-in is no target', () => {
    const alone = play(leaveSeat(walked, { seat: 1, setup: SETUP }), 20);

    expect(looksAt(alone, alone.tick - 2).looks).toMatchObject([{ held: null, boxes: [] }]);
  });

  it('is nothing for the inputs a silent page is stepped with', () => {
    let room = play(two(), 20, (tick, seat) => (seat === 0 ? input(tick, { seen: 1 }) : null));
    for (let n = 0; n < TICK_RATE * 3; n++) {
      const stepped = step(room);
      ({ room } = stepped);
      if (n > 20) {
        expect(stepped.looks).toEqual([[], []]);
      }
    }
  });
});
