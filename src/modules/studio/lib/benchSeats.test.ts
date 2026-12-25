import { describe, expect, it } from 'vitest';
import { STEP } from '@/modules/game/lib/clock';
import { defaultTuning } from '@/modules/game/lib/content';
import { TEST_CAMERA, TEST_CONTENT, TEST_HER_FOUR } from '@/modules/game/lib/fixtures';
import { stepGame } from '@/modules/game/lib/game';
import { inHand } from '@/modules/game/lib/inventory';
import type { Vec3 } from '@/modules/game/lib/level';
import { isWalkable } from '@/modules/game/lib/navigation';
import { type GameSetup, gameSetup } from '@/modules/game/lib/step/setup';
import { createGameState } from '@/modules/game/lib/step/state';
import { createBoxLaserPort } from '@/modules/game/lib/testLaserPort';
import { benchPlan } from '@/modules/studio/lib/bench';
import { botInput, botStep, startBot } from '@/modules/studio/lib/benchBot';
import { benchSeats, guestSetup, SEAT_DELAY } from '@/modules/studio/lib/benchSeats';

/** The first player's game: the fixtures' level, her four weapons and her drones. */
const HOST: GameSetup = gameSetup({
  content: TEST_CONTENT,
  level: 'test-level',
  tuning: defaultTuning(TEST_CONTENT),
  seed: 3,
  mode: 'patrolling',
  untouchable: true,
  loadout: TEST_HER_FOUR,
});

function flat(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function seatsOf(players: number) {
  return benchSeats({ level: HOST.level, grid: HOST.world.grid, players });
}

describe('benchSeats', () => {
  it('is one seat for a game of one: the level’s spawn, at once', () => {
    const [only, ...others] = seatsOf(1);

    expect(others).toEqual([]);
    expect(only.seat).toBe(0);
    expect(only.spawn).toEqual(HOST.level.spawn);
    expect(only.delay).toBe(0);
    expect(only.offset).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('puts the others round the first, each where she can stand', () => {
    const [first, ...others] = seatsOf(8);

    expect(others).toHaveLength(7);
    for (const seat of others) {
      expect(isWalkable(HOST.world.grid, seat.spawn)).toBe(true);
      expect(Math.hypot(seat.offset.x, seat.offset.z)).toBeCloseTo(5);
      // Where she would be, or the nearest place she can stand.
      expect(flat(seat.spawn, first.spawn)).toBeGreaterThan(1);
      expect(flat(seat.spawn, first.spawn)).toBeLessThan(13);
    }
    // No two in one place.
    for (const [index, seat] of others.entries()) {
      for (const other of others.slice(index + 1)) {
        expect(flat(seat.spawn, other.spawn)).toBeGreaterThan(0.5);
      }
    }
  });

  it('starts each a little after the one before', () => {
    expect(seatsOf(4).map(({ delay }) => delay)).toEqual([
      0,
      SEAT_DELAY,
      SEAT_DELAY * 2,
      SEAT_DELAY * 3,
    ]);
  });

  it('gives each her own way round, over floor she can walk', () => {
    const seats = seatsOf(8);

    for (const { route } of seats) {
      expect(route.length).toBeGreaterThan(8);
      for (const point of route) {
        expect(isWalkable(HOST.world.grid, point)).toBe(true);
      }
    }
    expect(seats[3].route).not.toEqual(seats[0].route);
  });
});

describe('guestSetup', () => {
  const seats = seatsOf(8);

  it('is the first player’s game on a level of her own: her spawn, and one enemy', () => {
    const guest = guestSetup({ host: HOST, seat: seats[2], seed: 11 });

    expect(guest.level.id).not.toBe(HOST.level.id);
    expect(guest.level.spawn).toEqual(seats[2].spawn);
    expect(guest.level.blocks).toBe(HOST.level.blocks);
    expect(guest.level.enemies).toHaveLength(1);
    expect(guest.character).toBe(HOST.character);
    expect(guest.carried.map(({ weapon }) => weapon.id)).toEqual(
      HOST.carried.map(({ weapon }) => weapon.id),
    );
    expect(guest.drones).toEqual(HOST.drones);
    expect(guest.tuning).toBe(HOST.tuning);
    expect(guest.untouchable).toBe(true);
    expect(guest.mode).toBe('patrolling');
    expect(guest.world.seed).toBe(11);
  });

  it('gives each the next of the level’s patrols, moved as far as she is from the first', () => {
    const [second, third, fourth] = [1, 2, 3].map((seat) =>
      guestSetup({ host: HOST, seat: seats[seat], seed: 1 }),
    );
    const [firstPatrol, secondPatrol] = HOST.level.enemies.map(({ patrol }) => patrol[0]);

    for (const [guest, seat, patrol] of [
      [second, seats[1], firstPatrol],
      [third, seats[2], secondPatrol],
      // Round again past the level's last.
      [fourth, seats[3], firstPatrol],
    ] as const) {
      const [start] = guest.level.enemies[0].patrol;

      expect(isWalkable(HOST.world.grid, start)).toBe(true);
      expect(
        flat(start, { x: patrol.x + seat.offset.x, y: 0, z: patrol.z + seat.offset.z }),
      ).toBeLessThan(8.5);
    }
  });

  it('spawns one type of enemy, each seat the next of those that spawn', () => {
    const rosters = [1, 2, 3, 4].map(
      (seat) => guestSetup({ host: HOST, seat: seats[seat], seed: 1 }).world.roster,
    );

    for (const roster of rosters) {
      expect(roster).toHaveLength(1);
    }
    expect(new Set(rosters.map(([kind]) => kind.id)).size).toBeGreaterThan(1);
    expect(HOST.world.roster.map(({ id }) => id)).toContain(rosters[0][0].id);
  });

  it('is a game that plays: her own state, stepped by the bot', () => {
    const seat = seats[5];
    const setup = guestSetup({ host: HOST, seat, seed: 5 });
    const script = {
      plan: benchPlan(0.1),
      route: seat.route,
      lens: TEST_CAMERA,
      delay: seat.delay,
    };
    const laser = createBoxLaserPort();
    let state = createGameState(setup);
    let memory = startBot(TEST_CAMERA, state.player.facing);

    expect(state.player.position).toEqual(seat.spawn);
    expect(state.enemies).toHaveLength(1);
    expect(state.drones).toHaveLength(HOST.drones.length);

    for (let step = 0; step < script.plan.steps; step++) {
      const turn = botStep(memory, { step, state, setup, script });
      const input = botInput({
        before: memory,
        decision: turn.decision,
        feet: state.player.position,
        lens: TEST_CAMERA,
        side: inHand(setup.carried, state.armed).hold.side,
      });
      memory = turn.memory;
      state = stepGame(state, { input, dt: STEP, setup, ports: { laser } }).state;
    }

    expect(flat(state.player.position, seat.spawn)).toBeGreaterThan(1);
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
  });
});
