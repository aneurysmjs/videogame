import { beforeAll, describe, expect, it } from 'vitest';
import { loadPhysics, type RapierModule } from '@/modules/game/engine/physicsWorld';
import { CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import { STEP } from '@/modules/game/lib/clock';
import type { Loadout } from '@/modules/game/lib/content';
import { TEST_CONTENT, TEST_INPUT } from '@/modules/game/lib/fixtures';
import type { Vec3 } from '@/modules/game/lib/level';
import { defaultCharacter } from '@/modules/game/lib/loadout';
import { type FrameTimes, matchFrameOf } from '@/modules/game/lib/matchFrame';
import {
  EMPTY_BUFFER,
  bufferState,
  momentAt,
  sampleSeats,
  type StateBuffer,
} from '@/modules/game/lib/online/interpolation';
import { type PlayerInput, readServerMessage } from '@/modules/game/lib/online/protocol';
import {
  createRoom,
  matchSetupOf,
  queueSeatInput,
  type Room,
  roomSetupOf,
  stepRoom,
  takeSeat,
} from '@/modules/game/lib/online/room';
import {
  remoteFrameOf,
  type RemotePlayer,
  startRemoteMatch,
} from '@/modules/game/lib/onlineClient/remoteFrame';
import { TEST_LOADOUT, testSeat, testState } from '@/modules/game/lib/onlineClient/testStates';
import { createPlayerState } from '@/modules/game/lib/physics';
import { herPlanted } from '@/modules/game/lib/step/readouts';
import type { GameState } from '@/modules/game/lib/step/state';
import { createRoomWorlds } from '../../../../../server/worlds';

const TIMES: FrameTimes = { alpha: 0.25, elapsed: STEP, real: STEP, owed: 0, step: 7 };
const match = startRemoteMatch({
  content: TEST_CONTENT,
  code: 'K7QF3M',
  level: 'test-level',
  loadouts: [TEST_LOADOUT, null],
});
const at = (x: number): RemotePlayer => ({
  player: { ...createPlayerState({ x, y: 0, z: 1 }), facing: x },
  jumped: false,
  arrived: false,
});
const momentOf = (players: readonly (RemotePlayer | null)[]) =>
  momentAt(
    bufferState(
      EMPTY_BUFFER,
      testState(
        5,
        players.map((each) => each && testSeat(each.player)),
      ),
    ),
    5,
  );

describe('startRemoteMatch', () => {
  it('has each seat with what it plays, and a free one with the first character and no drones', () => {
    const { seats, shared } = match.setup;
    const hero = defaultCharacter(TEST_CONTENT);

    expect(seats.map(({ character }) => character)).toEqual([hero, hero]);
    expect(seats[0].carried.map(({ weapon }) => weapon.id)).toEqual(TEST_LOADOUT.weapons);
    expect(match.start.seats[1].drones).toEqual([]);
    expect(shared.level.id).toBe('test-level');
    expect(match.start.shared.enemies).toEqual([]);
  });
});

describe('remoteFrameOf', () => {
  it('draws each player exactly where she is given, wherever the frame is between two states', () => {
    const players = [at(2), at(-3)];
    const moment = momentOf(players);
    const frame = remoteFrameOf(match, { ...TIMES, moment, players, you: 1, cut: false });

    frame.seats.forEach((seat, index) => {
      const { player } = players[index];
      expect(seat?.state.player).toBe(player);
      expect(seat?.state.before.player).toEqual(player.position);
      expect(seat?.state.heading).toBe(player.facing);
    });
    expect(frame.you).toBe(1);
  });

  it('has no game for a seat nobody is in, nor for any before a state', () => {
    const players = [null, at(1)];
    const { seats } = remoteFrameOf(match, {
      ...TIMES,
      moment: momentOf(players),
      players,
      you: 1,
      cut: false,
    });
    expect(seats.map((seat) => seat === null)).toEqual([true, false]);

    const none = remoteFrameOf(match, { ...TIMES, moment: null, players, you: 0, cut: false });
    expect(none.seats).toEqual([null, null]);
  });

  it('cuts the camera for the player whose page it is alone, and says who arrived', () => {
    const players = [{ ...at(1), arrived: true }, at(2)];
    const moment = momentOf(players);
    const { seats } = remoteFrameOf(match, { ...TIMES, moment, players, you: 1, cut: true });

    expect(seats.map((seat) => seat?.yours)).toEqual([false, true]);
    expect(seats.map((seat) => seat?.respawned)).toEqual([false, true]);
    expect(seats.map((seat) => seat?.arrived)).toEqual([true, false]);
  });

  it('has her own health as her page has it newest, and another’s as drawn', () => {
    const { vitals } = testSeat(createPlayerState({ x: 0, y: 0, z: 0 }));
    const hurt = { ...vitals, health: 1 };
    const players = [{ ...at(1), vitals: hurt }, at(2)];
    const moment = momentOf(players);
    const { seats } = remoteFrameOf(match, { ...TIMES, moment, players, you: 0, cut: false });

    expect(seats[0]?.state.vitals).toBe(hurt);
    expect(seats[1]?.state.vitals).toEqual(vitals);
  });
});

describe('a match the server steps, as a page draws it', () => {
  let rapier: RapierModule;

  beforeAll(async () => {
    rapier = await loadPhysics();
  });

  const [first] = CONTENT.characters;
  const LOADOUTS: Loadout[] = [
    { character: first.id, weapons: ['rocket-launcher', 'laser'], drones: ['sentinel', 'medic'] },
    { character: first.id, weapons: ['frag-grenade', 'c4'], drones: ['sentinel', 'sentinel'] },
  ];

  /** Two players who run, turn, fire, throw and switch: the same for the same tick and seat. */
  function inputOf(seq: number, seat: number, { x, y, z }: Vec3): PlayerInput {
    const turned = seq / 90 + seat * 2;
    const beat = (seq + seat * 17) % 50;

    return {
      ...TEST_INPUT,
      seq,
      forward: seq % 300 < 200 ? 1 : 0,
      jump: seq % 130 === 0,
      yaw: Math.atan2(Math.sin(turned), Math.cos(turned)),
      aim: {
        origin: { x, y: y + 2, z },
        // Seat 1's at the floor by her feet: within reach of her charges.
        direction: { x: Math.sin(turned), y: seat === 0 ? -0.3 : -1.5, z: Math.cos(turned) },
        near: 1,
      },
      trigger: { held: beat < 30, pressed: beat === 0, released: beat === 30 },
      swap: seq % 220 === 0,
    };
  }

  /**
   * What a state must carry of a seat's game: all of it but where the step before left it, whom a
   * blast reached and what her drones stopped (a debug view's, and the enemies' fire), what the
   * enemies would hear, and where her aim heads, which the page never draws.
   */
  function drawnOf({ explosions, ...state }: GameState) {
    const { before: _before, interceptions: _interceptions, ...rest } = state;
    const going = explosions.going.map(({ among: _among, ...explosion }) => explosion);

    return { ...rest, noises: [], heading: 0, explosions: { ...explosions, going } };
  }

  it('is the server’s own, seat by seat and blast by blast, at each of its ticks', () => {
    const setup = roomSetupOf(CONTENT, GAME_LEVEL);
    const worlds = createRoomWorlds(rapier, { setup, seats: 2 });
    let room: Room = createRoom({ code: 'K7QF3M', setup, seats: 2 });
    for (const [seat, loadout] of LOADOUTS.entries()) {
      const taken = takeSeat(room, { account: `a${seat}`, name: null, loadout, setup });
      room = taken ? taken.room : room;
    }
    const played = matchSetupOf(room, setup);
    const remote = startRemoteMatch({
      content: CONTENT,
      code: room.code,
      level: GAME_LEVEL,
      loadouts: LOADOUTS,
    });
    // The seed too: what her page rolls for her shots is what the server rolls.
    expect(remote.setup).toEqual(played);
    let buffer: StateBuffer = EMPTY_BUFFER;
    const seen = { rockets: 0, grenades: 0, planted: 0, blasts: 0, beams: 0 };

    for (let tick = 1; tick <= 900; tick++) {
      for (const seat of [0, 1]) {
        room = queueSeatInput(room, {
          seat,
          input: inputOf(tick, seat, room.match.seats[seat].player.position),
        });
      }
      const step = stepRoom(room, { setup, bodies: worlds.bodies });
      ({ room } = step);
      const read = readServerMessage(step.state);
      if (!read.ok || read.message.t !== 'state') {
        throw new Error('The page cannot read this state.');
      }
      buffer = bufferState(buffer, read.message);

      // Between the last two states, all but at the newer: what flies is that state's own.
      const justBefore = tick - 1e-9;
      const frame = remoteFrameOf(remote, {
        ...TIMES,
        moment: momentAt(buffer, justBefore),
        players: sampleSeats(buffer, { tick, tickRate: 60 }).map(
          (seat) => seat && { player: seat.player, jumped: seat.jumped, arrived: false },
        ),
        you: 0,
        cut: false,
      });
      const own = matchFrameOf({
        ...TIMES,
        match: room.match,
        setup: played,
        you: 0,
        respawned: false,
      });

      for (const seat of [0, 1]) {
        const drawn = frame.seats[seat]?.state;
        expect(drawn && drawnOf(drawn)).toEqual(drawnOf(own.seats[seat].state));
        expect(frame.seats[seat]?.setup.carried).toEqual(own.seats[seat].setup.carried);
      }
      // Her HUD counts her own, whichever seat is hers.
      const hers = frame.seats[1];
      expect(hers && herPlanted(hers.setup, hers.state)[2]?.count).toBe(
        room.match.shared.planted[1].flying.length,
      );
      const { shared } = frame;
      seen.rockets += shared.rockets[0].flying.length;
      seen.grenades += shared.grenades[1].flying.length;
      seen.planted += shared.planted[1].flying.length;
      seen.blasts += shared.explosions.going.length;
      seen.beams += frame.seats[0]?.state.beam ? 1 : 0;
    }
    worlds.free();

    // All of it was there to compare.
    expect(Object.entries(seen).filter(([, count]) => count === 0)).toEqual([]);
  });
});
