import { beforeAll, describe, expect, it } from 'vitest';
import { loadPhysics, type RapierModule } from '@/modules/game/engine/physicsWorld';
import { CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import { characterTuningOf } from '@/modules/game/lib/character';
import { STEP } from '@/modules/game/lib/clock';
import type { Loadout } from '@/modules/game/lib/content';
import { TEST_CONTENT, TEST_INPUT } from '@/modules/game/lib/fixtures';
import type { Vec3 } from '@/modules/game/lib/level';
import { takeInput } from '@/modules/game/lib/online/inputQueue';
import {
  encodeMessage,
  type PlayerInput,
  readClientMessage,
  type StateMessage,
} from '@/modules/game/lib/online/protocol';
import {
  createRoom,
  queueSeatInput,
  type Room,
  stepRoom,
  takeSeat,
} from '@/modules/game/lib/online/room';
import { matchSetupOf, type RoomSetup, roomSetupOf } from '@/modules/game/lib/online/roomSetup';
import { predictionSetupOf, sentHers, stepHers } from '@/modules/game/lib/onlineClient/herPart';
import { type Random, seededRandom } from '@/modules/game/lib/onlineClient/lag';
import { TEST_LOADOUT, testSeat, testState } from '@/modules/game/lib/onlineClient/testStates';
import { EYES, createPlayerState } from '@/modules/game/lib/physics';
import type { MatchEvent } from '@/modules/game/lib/step/matchEvents';
import type { HerThings } from '@/modules/game/lib/step/parts/her';
import { isAlive } from '@/modules/game/lib/vitals';
import { createRoomWorlds } from '../../../../../server/worlds';

/** A room with her in `seat`, playing `loadout`, and someone in every seat before it. */
function roomWithHer(setup: RoomSetup, loadout: Loadout, seat = 0): Room {
  let room = createRoom({ code: 'K7QF3M', setup, seats: 2 });
  for (let n = 0; n <= seat; n++) {
    const taken = takeSeat(room, { account: `a${n}`, name: null, loadout, setup });
    if (!taken || taken.refused) {
      throw new Error('The room would not have her play this.');
    }
    ({ room } = taken);
  }

  return room;
}

/** All of hers in `room`, as its last tick left it. */
function hersIn({ match: { seats, shared } }: Room, seat = 0): HerThings {
  return {
    her: seats[seat],
    rockets: shared.rockets[seat],
    grenades: shared.grenades[seat],
    planted: shared.planted[seat],
  };
}

const AXES = [-1, 0, 1] as const;

/** Makes the inputs of a player at random: keys held a while, a turning camera, every key of hers. */
function randomPlayer(random: Random, lowest: number): (seq: number, at: Vec3) => PlayerInput {
  const often = (share: number) => random() < share;
  let keys = { forward: 0, strafe: 0, turn: 0, run: false } as Pick<
    PlayerInput,
    'forward' | 'strafe' | 'turn' | 'run'
  >;
  let yaw = 0;
  let pitch = lowest / 2;
  let held = false;
  let left = 30;

  return (seq, at) => {
    if (often(0.05)) {
      const axis = () => AXES[Math.floor(random() * 3)];
      keys = { forward: axis(), strafe: axis(), turn: axis(), run: often(0.6) };
    }
    yaw += (random() - 0.5) * 0.2;
    pitch = Math.max(lowest, Math.min(lowest / 2 + 0.3, pitch + (random() - 0.5) * 0.2));
    left -= 1;
    const turned = left <= 0;
    if (turned) {
      held = !held;
      left = held ? 5 + Math.floor(random() * 120) : 5 + Math.floor(random() * 60);
    }
    const ahead = { x: Math.sin(yaw) * Math.cos(pitch), z: Math.cos(yaw) * Math.cos(pitch) };
    const text = encodeMessage({
      t: 'input',
      ...TEST_INPUT,
      ...keys,
      seq,
      jump: often(0.03),
      yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)),
      aim: {
        origin: { x: at.x - ahead.x * 3, y: at.y + 2, z: at.z - ahead.z * 3 },
        direction: { ...ahead, y: Math.sin(pitch) },
        near: 3,
      },
      trigger: { held, pressed: turned && held, released: turned && !held },
      pick: often(0.004) ? (often(0.5) ? 1 : 2) : null,
      swap: often(0.004),
      reload: often(0.005),
      detonate: often(0.02),
      at: 0,
    });
    // As the server reads it: as text, by its own reader.
    const read = readClientMessage(text);
    if (!read.ok || read.message.t !== 'input') {
      throw new Error('The server would refuse this input.');
    }
    const { t: _input, at: _at, ...input } = read.message;

    return input;
  };
}

/** Her heading and her weapon, without what goes on once a tick however many inputs it uses. */
function asked({ her, rockets, grenades, planted }: HerThings) {
  return {
    heading: her.heading,
    armed: her.armed,
    previousArmed: her.previousArmed,
    switching: her.switching,
    weapons: her.weapons,
    salvo: her.salvo,
    targeting: her.targeting,
    aim: her.aim,
    laser: her.laser,
    beam: her.beam,
    charging: her.charging,
    // What has left flies on in the server's world: how many ever left is hers.
    left: [rockets.nextId, grenades.nextId, planted.nextId],
    shots: Object.entries(her.shots).map(([weapon, { nextId }]) => [weapon, nextId]),
  };
}

/** The events her own part caused: not her health's, nor the drones' or a blast's. */
function hersAmong(events: readonly MatchEvent[], seat: number): readonly MatchEvent[] {
  return events.filter(
    (event) =>
      'seat' in event &&
      (event.seat === seat || event.seat === null) &&
      event.kind !== 'health' &&
      event.kind !== 'respawned' &&
      !(event.kind === 'sound' && (event.seat === null || event.name === 'playerDown')),
  );
}

const [hero] = CONTENT.characters;
const YARD = roomSetupOf(CONTENT, GAME_LEVEL);
const drones = ['sentinel', 'medic'];
const TICKS = 3_000;

describe("her part, as the server's step takes it", () => {
  let rapier: RapierModule;

  beforeAll(async () => {
    rapier = await loadPhysics();
  });

  it.each([
    { weapons: ['compact-gun', 'rocket-launcher'], seat: 0, seed: 7, fells: false },
    { weapons: ['grenade-launcher', 'laser'], seat: 0, seed: 6, fells: true },
    { weapons: ['ptr41', 'frag-grenade'], seat: 0, seed: 1, fells: true },
    { weapons: ['c4', 'compact-gun'], seat: 0, seed: 2, fells: true },
    { weapons: ['c4', 'rocket-launcher'], seat: 1, seed: 2, fells: true },
    { weapons: ['laser', 'grenade-launcher'], seat: 1, seed: 6, fells: false },
  ])(
    'is the same to the last digit with $weapons in seat $seat, waiting and catching up',
    (given) => {
      const { weapons, seat, seed, fells } = given;
      const loadout: Loadout = { character: hero.id, weapons, drones };
      const worlds = createRoomWorlds(rapier, { setup: YARD, seats: 2 });
      const random = seededRandom(11);
      const play = randomPlayer(seededRandom(seed), -1.4);
      let room = roomWithHer(YARD, loadout, seat);
      const on = predictionSetupOf(matchSetupOf(room, YARD), seat);
      const seen = { waited: 0, one: 0, two: 0, down: 0, flips: 0, thrown: 0, beams: 0 };
      const actual: unknown[] = [];
      const expected: unknown[] = [];
      let sent: PlayerInput[] = [];
      let held = 0;
      for (let seq = 1; seq <= TICKS; seq++) {
        // Now and then nothing of hers comes for a third of a second, then all of it at once.
        held = held > 0 ? held - 1 : random() < 0.01 ? 20 : 0;
        sent.push(play(seq, room.match.seats[seat].player.position));
        if (held === 0) {
          room = sent.reduce((to, input) => queueSeatInput(to, { seat, input }), room);
          sent = [];
        }
        const before = hersIn(room, seat);
        const queue = room.seats[seat]?.queue;
        const inputs = queue ? takeInput(queue).inputs : [];
        const stepped = stepRoom(room, { setup: YARD, bodies: worlds.bodies });
        ({ room } = stepped);
        const after = hersIn(room, seat);

        const alive = isAlive(after.her.vitals);
        const flipped = isAlive(before.her.vitals) !== alive;
        const thrown = room.match.shared.explosions.going.some(({ age }) => age < STEP);
        seen.flips += flipped ? 1 : 0;
        seen.down += alive ? 0 : 1;
        seen.thrown += thrown && !flipped ? 1 : 0;
        seen.beams += after.her.beam ? 1 : 0;
        if (inputs.length === 0) {
          // Waiting for her, the server steps none of it: neither did her page.
          seen.waited += queue?.last ? 1 : 0;
        } else {
          seen[inputs.length === 1 ? 'one' : 'two'] += 1;
        }
        // Going down and coming back are the match's, not her part's. Nor is what the server does of
        // itself with no input of hers: it stands her still before the first, and takes her weapon from
        // her hands once she is down.
        if (flipped || (inputs.length === 0 && (!queue?.last || !alive))) {
          continue;
        }
        let hers = before;
        const events: MatchEvent[] = [];
        for (const input of inputs) {
          const step = stepHers(hers, input, on);
          ({ hers } = step);
          events.push(...step.events);
        }
        actual.push(asked(hers));
        expected.push(asked(after));
        if (!thrown) {
          // A blast of her own throws her, after her part.
          actual.push(hers.her.player);
          expected.push(after.her.player);
        }
        if (inputs.length === 1) {
          // One input a tick, as she mostly plays: her shots' ages, her charges and every event too.
          actual.push([hers.her.shots, hers.planted, hersAmong(events, seat)]);
          expected.push([
            after.her.shots,
            after.planted,
            hersAmong((JSON.parse(stepped.state) as StateMessage).events, seat),
          ]);
        }
      }
      worlds.free();

      expect(actual).toStrictEqual(expected);
      // And it was played: she waited, caught up, went down and came back, and used both weapons.
      expect(Math.min(seen.waited, seen.two)).toBeGreaterThan(300);
      expect(seen.one).toBeGreaterThan(2_000);
      expect(seen.flips).toBeGreaterThanOrEqual(fells ? 2 : 0);
      expect(seen.down).toBeGreaterThanOrEqual(fells ? 100 : 0);
      const { her, rockets, grenades, planted } = hersIn(room, seat);
      const used: Record<string, number> = {
        'rocket-launcher': rockets.nextId - 1,
        'grenade-launcher': grenades.nextId - 1,
        'frag-grenade': grenades.nextId - 1,
        c4: planted.nextId - 1,
        laser: seen.beams,
      };
      const unused = weapons.filter((id) => (used[id] ?? (her.shots[id]?.nextId ?? 1) - 1) === 0);
      expect(unused).toEqual([]);
    },
  );
});

describe('her part', () => {
  const setup = roomSetupOf(TEST_CONTENT, 'test-level');
  const on = predictionSetupOf(matchSetupOf(roomWithHer(setup, TEST_LOADOUT), setup), 0);
  const along = (run: boolean) => {
    let hers = on.fresh;
    for (let seq = 1; seq <= 30; seq++) {
      ({ hers } = stepHers(hers, { ...TEST_INPUT, seq, forward: 1, run }, on));
    }
    const { position } = hers.her.player;
    const from = on.fresh.her.player.position;

    return Math.hypot(position.x - from.x, position.z - from.z);
  };

  it('walks slower than it runs', () => {
    const { speed, walkSpeed } = characterTuningOf(on.setup);

    expect(along(false)).toBeGreaterThan(0);
    expect(along(false) / along(true)).toBeCloseTo(walkSpeed / speed, 1);
  });

  it('starts her again, as the server does, once a number of hers breaks', () => {
    const adrift = { ...on.fresh.her.player, position: { x: Number.NaN, y: 0, z: 0 } };
    const broken = sentHers(testSeat(adrift), testState(1, [testSeat(adrift)]), on);

    expect(stepHers(broken, { ...TEST_INPUT, seq: 1 }, on).hers).toBe(on.fresh);
  });

  it('starts her aim where the server does, however far off the page says it is', () => {
    const room = roomWithHer(setup, TEST_LOADOUT);
    const from = room.match.seats[0].player.position;
    const shots = [0, 20, 500].map((away) => {
      const input: PlayerInput = {
        ...TEST_INPUT,
        seq: 1,
        aim: {
          origin: { x: from.x + away, y: from.y + EYES, z: from.z },
          direction: { x: 0, y: -0.6, z: -0.8 },
          near: 0,
        },
        trigger: { held: true, pressed: true, released: false },
      };
      const there = Array.from({ length: 8 }).reduce<Room>(
        (now) => (now.seats[0]?.queue.last ? now : stepRoom(now, { setup }).room),
        queueSeatInput(room, { seat: 0, input }),
      );
      const here = stepHers(hersIn(room), input, on).hers.her;

      expect(here.aim).toEqual(there.match.seats[0].aim);
      expect(here.heading).toBe(there.match.seats[0].heading);

      return here.aim;
    });

    expect(shots[1]).toEqual(shots[2]);
    expect(shots[0]).not.toEqual(shots[1]);
  });

  it('is all of hers a state says, in her own seat', () => {
    const player = createPlayerState({ x: 2, y: 0, z: 1 });
    const sent = testState(4, [null, testSeat(player)]);
    const hers = sentHers(testSeat(player), sent, { ...on, seat: 1 });

    expect(hers.her.player).toBe(player);
    expect(hers.her.before.player).toBe(player.position);
    expect([hers.rockets, hers.grenades, hers.planted]).toEqual([
      sent.rockets[1],
      sent.grenades[1],
      sent.planted[1],
    ]);
  });
});
