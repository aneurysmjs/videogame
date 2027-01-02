import { beforeAll, describe, expect, it } from 'vitest';
import {
  createPhysicsWorld,
  loadPhysics,
  type PhysicsWorld,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import { CONTENT } from '@/modules/game/infra/content';
import { STEP } from '@/modules/game/lib/clock';
import { type Content, defaultTuning, type Loadout } from '@/modules/game/lib/content';
import {
  TEST_ASSAULT_RIFLE,
  TEST_BACKBLAST_ROCKETS,
  TEST_C4,
  TEST_CHARGED_RIFLE,
  TEST_DRONE,
  TEST_FRAG_GRENADE,
  TEST_GUN,
  TEST_HER_FOUR,
  TEST_HOT_LASER,
  TEST_INTERCEPTOR,
  TEST_LASER,
  TEST_LAUNCHER,
  TEST_LEVEL_DEFINITION,
  TEST_MEDIC,
  TEST_SALVO_LAUNCHER,
  TEST_SAPPER,
  TEST_SAPPER_CONTENT,
} from '@/modules/game/lib/fixtures';
import { chance } from '@/modules/game/lib/hash';
import { WEAPON_KEYS, type WeaponKey } from '@/modules/game/lib/inventory';
import { at, type Vec3 } from '@/modules/game/lib/level';
import { stepMatch } from '@/modules/game/lib/match';
import { NO_LASER_PORT } from '@/modules/game/lib/noLaserPort';
import { overlaps, playerBox } from '@/modules/game/lib/physics';
import { fireRocket, NO_ROCKETS } from '@/modules/game/lib/rockets';
import { playerId } from '@/modules/game/lib/seats';
import type { AimRay, GameInput } from '@/modules/game/lib/step/input';
import type { MatchEvent } from '@/modules/game/lib/step/matchEvents';
import { createMatchSetup, type MatchSetup, seatSetupOf } from '@/modules/game/lib/step/matchSetup';
import { createMatchState, type MatchState } from '@/modules/game/lib/step/matchState';
import { projectilesOf } from '@/modules/game/lib/step/tables';
import { createBoxLaserPort } from '@/modules/game/lib/testLaserPort';
import { add, sub, unit } from '@/modules/game/lib/vec3';
import { VITALS } from '@/modules/game/lib/vitals';

/**
 * A match of several players (`stepMatch`): what one does changes nothing of another's, however
 * many play, in whatever order, and however late one's inputs are.
 */

/** Every kind of weapon the fixtures have, in the hands of four, and a character who plants. */
const SEVERAL: Content = {
  ...TEST_SAPPER_CONTENT,
  drones: [TEST_DRONE, TEST_MEDIC, TEST_INTERCEPTOR],
  weapons: [
    ...TEST_SAPPER_CONTENT.weapons.map((each) =>
      each.id === TEST_LASER.id
        ? TEST_HOT_LASER
        : each.id === TEST_LAUNCHER.id
          ? { ...each, launcher: TEST_BACKBLAST_ROCKETS }
          : each,
    ),
    TEST_ASSAULT_RIFLE,
    TEST_CHARGED_RIFLE,
    // The salvo's own id: `TEST_CONTENT`'s grenade launcher has it too.
    { ...TEST_SALVO_LAUNCHER, id: 'salvo' },
    TEST_FRAG_GRENADE,
  ],
};

const HER = TEST_HER_FOUR.character;

/** Four players, no two alike: whose loadout is whose, whatever seat she is given. */
const LOADOUTS: readonly Loadout[] = [
  { ...TEST_HER_FOUR, drones: [TEST_DRONE.id, TEST_MEDIC.id, TEST_INTERCEPTOR.id] },
  {
    character: HER,
    weapons: [TEST_ASSAULT_RIFLE.id, TEST_CHARGED_RIFLE.id, 'salvo', TEST_FRAG_GRENADE.id],
    drones: [TEST_DRONE.id],
  },
  { character: TEST_SAPPER.id, weapons: [TEST_C4.id, TEST_GUN.id], drones: [] },
  { ...TEST_HER_FOUR, drones: [] },
];

/** `setup` with its seats round the level's spawn, two metres from it: on it, right, left, behind. */
function apart({ shared, seats }: MatchSetup): MatchSetup {
  const beside = [at(0, 0), at(2, 0), at(-2, 0), at(0, 2)];

  return {
    shared,
    seats: seats.map((seat, index) => ({ ...seat, spawn: add(seat.spawn, beside[index]) })),
  };
}

const SETUP = apart(
  createMatchSetup({
    content: SEVERAL,
    level: TEST_LEVEL_DEFINITION.id,
    tuning: defaultTuning(SEVERAL),
    seed: 7,
    loadouts: LOADOUTS,
  }),
);

let rapier: RapierModule;

beforeAll(async () => {
  rapier = await loadPhysics();
});

/** `setup` with its seats in the order `order` names them, each keeping her own spawn. */
function seated({ shared, seats }: MatchSetup, order: readonly number[]): MatchSetup {
  return { shared, seats: order.map((seat) => seats[seat]) };
}

/** The crosshair's line from behind her, through `point`. */
function aimAt(point: Vec3, feet: Vec3, yaw: number): AimRay {
  const origin = {
    x: feet.x + Math.sin(yaw) * 3,
    y: feet.y + 2.2,
    z: feet.z + Math.cos(yaw) * 3,
  };

  return { origin, direction: unit(sub(point, origin)) ?? { x: 0, y: 0, z: -1 }, near: 3 };
}

/** `run` with a physics engine's world for each seat of `setup`, disposed of after it. */
function withWorlds<T>({ shared, seats }: MatchSetup, run: (worlds: PhysicsWorld[]) => T): T {
  const worlds = seats.map(() => createPhysicsWorld(rapier, { level: shared.level }));
  try {
    return run(worlds);
  } finally {
    for (const world of worlds) {
      world.dispose();
    }
  }
}

/** What a wild player sees of herself: her step's number, where she stands, her camera's yaw. */
interface WildView {
  who: number;
  /** The number of this input of hers, from 0. */
  n: number;
  feet: Vec3;
  yaw: number;
}

/** Whether `who` holds the trigger at her input `n`: now and then, for a while, or for long. */
function wildHeld(who: number, n: number): boolean {
  return n >= 0 && chance([who, Math.floor(n / 25), 1]) < 0.65;
}

/**
 * A player who does everything at once, by chance, always the same for the same `who` and `n`: runs,
 * jumps, turns, changes weapons every two seconds or so, and fires them ahead, at her own feet, at
 * the sky and at the middle of the level, where the others are.
 */
function wildInput({ who, n, feet, yaw }: WildView): GameInput {
  const spell = Math.floor(n / 40);
  const roll = (what: number) => chance([who, spell, what]);
  const way = (what: number) => Math.floor(roll(what) * 3) - 1;
  const held = wildHeld(who, n);
  const before = wildHeld(who, n - 1);
  const where = roll(6);
  const ahead = (metres: number, y: number): Vec3 => ({
    x: feet.x - Math.sin(yaw) * metres,
    y,
    z: feet.z - Math.cos(yaw) * metres,
  });
  const target =
    where < 0.3
      ? ahead(2, feet.y)
      : where < 0.6
        ? { x: 0, y: 1, z: 2 }
        : where < 0.7
          ? ahead(5, feet.y + 40)
          : ahead(12, feet.y + 1);

  return {
    intent: {
      forward: way(2),
      strafe: way(3),
      turn: way(4),
      jump: chance([who, n, 5]) < 0.04,
    },
    cameraYaw: yaw,
    trigger: {
      held,
      pressed: held && !before,
      ...(before && !held ? { released: true } : {}),
    },
    pick:
      n % 130 === 0
        ? (WEAPON_KEYS[Math.floor(chance([who, n, 7]) * WEAPON_KEYS.length)] as WeaponKey)
        : null,
    swap: chance([who, n, 8]) < 0.002,
    reload: chance([who, n, 9]) < 0.004,
    detonate: chance([who, n, 10]) < 0.01,
    run: roll(11) < 0.6,
    aim: aimAt(target, feet, yaw),
  };
}

/** How many inputs `who` has for step `n`: one, and now and then none for a spell, or two. */
function unevenCount(who: number, n: number): number {
  const spell = chance([who, Math.floor(n / 12), 20]);

  return spell < 0.15 ? 0 : spell < 0.3 ? 2 : 1;
}

/** A step of a match played: the match before it, and after it, and what it caused. */
interface Played {
  n: number;
  was: MatchState;
  match: MatchState;
  events: readonly MatchEvent[];
}

interface PlayParams {
  setup: MatchSetup;
  /** Who plays each seat: what each does is hers, not her seat's. */
  who: readonly number[];
  steps: number;
  counts?: (who: number, n: number) => number;
  /** What becomes of the match between two steps. */
  between?: (match: MatchState) => MatchState;
  onStep: (played: Played) => void;
}

/** Plays a match of wild players, each seat in a physics engine's world of her own. */
function play({ setup, who, steps, counts = () => 1, between, onStep }: PlayParams): void {
  const yaws = who.map(() => Math.PI);
  const asked = who.map(() => 0);
  let match = createMatchState(setup);
  withWorlds(setup, (worlds) => {
    for (let n = 0; n < steps; n++) {
      const inputs = who.map((each, seat) =>
        Array.from({ length: counts(each, n) }, () =>
          wildInput({
            who: each,
            n: asked[seat]++,
            feet: match.seats[seat].player.position,
            yaw: yaws[seat],
          }),
        ),
      );
      const was = match;
      const stepped = stepMatch(match, {
        inputs,
        dt: STEP,
        setup,
        ports: { laser: NO_LASER_PORT, bodies: worlds },
      });
      stepped.cameraYaws.forEach((yaw, seat) => {
        yaws[seat] = yaw ?? yaws[seat];
      });
      onStep({ n, was, match: stepped.match, events: stepped.events });
      match = between ? between(stepped.match) : stepped.match;
    }
  });
}

/**
 * All of a match that is the player's in `seat`, and what the step caused of hers, written out: as
 * if she sat in seat 0, so that two seats' can be compared.
 */
function hersOf({ match: { seats, shared }, events }: Played, seat: number): string {
  const hers = {
    seat: seats[seat],
    rockets: shared.rockets[seat],
    grenades: shared.grenades[seat],
    planted: shared.planted[seat],
    before: {
      rockets: shared.before.rockets[seat],
      grenades: shared.before.grenades[seat],
      planted: shared.before.planted[seat],
    },
    events: events
      .filter((event) => 'seat' in event && event.seat === seat)
      .map((event) => ({ ...event, seat: 0 })),
  };

  return JSON.stringify(hers, (key, value: unknown) =>
    key === 'by' && value === playerId(seat) ? playerId(0) : value,
  );
}

/** What a wild match must have shown of each player's weapons to count, by who she is. */
function shownBy({ match: { seats, shared }, was }: Played, seat: number): string[] {
  const her = seats[seat];
  const shows: Record<string, boolean> = {
    rocket: shared.rockets[seat].flying.length > 0,
    grenade: shared.grenades[seat].flying.length > 0,
    charge: shared.planted[seat].flying.length > 0,
    setOff: was.shared.planted[seat].flying.length > shared.planted[seat].flying.length,
    salvo: her.salvo.phase === 'firing',
    charging: her.charging !== null,
    beam: her.beam !== null,
    shots: Object.values(her.shots).some(
      ({ projectiles, tracers }) => projectiles.length + tracers.length > 0,
    ),
    down: her.vitals.downFor !== null,
    respawned: was.seats[seat].vitals.downFor !== null && her.vitals.downFor === null,
  };

  return Object.keys(shows).filter((name) => shows[name]);
}

/** The step at which two players' lines first part, or `null`: none. */
function parting(one: readonly string[], other: readonly string[]): number | null {
  const at = one.findIndex((line, n) => line !== other[n]);

  return at < 0 ? null : at;
}

const EVERYONE = [0, 1, 2, 3];
const STEPS = 2400;

describe('a seat in a match of several', () => {
  /** Each player's lines in a match of all four, seated as `order` says, by who she is. */
  const linesOf = (order: readonly number[], counts?: PlayParams['counts']) => {
    const lines = EVERYONE.map((): string[] => []);
    const shown = EVERYONE.map(() => new Set<string>());
    play({
      setup: seated(SETUP, order),
      who: order,
      steps: STEPS,
      counts,
      onStep: (played) =>
        order.forEach((who, seat) => {
          lines[who].push(hersOf(played, seat));
          for (const name of shownBy(played, seat)) {
            shown[who].add(name);
          }
        }),
    });

    return { lines, shown };
  };

  it('is a match of her alone, from the same inputs, to the last digit', () => {
    const { lines, shown } = linesOf(EVERYONE, unevenCount);

    // They fired everything there is, and those with no drones to repair them went down.
    expect([...shown[0]]).toEqual(expect.arrayContaining(['rocket', 'grenade', 'beam', 'shots']));
    expect([...shown[1]]).toEqual(
      expect.arrayContaining(['grenade', 'salvo', 'charging', 'shots', 'down', 'respawned']),
    );
    expect([...shown[3]]).toEqual(
      expect.arrayContaining(['rocket', 'grenade', 'beam', 'down', 'respawned']),
    );
    expect([...shown[2]]).toEqual(expect.arrayContaining(['charge', 'setOff', 'shots']));
    for (const who of EVERYONE) {
      const alone: string[] = [];
      play({
        setup: seated(SETUP, [who]),
        who: [who],
        steps: STEPS,
        counts: unevenCount,
        onStep: (played) => alone.push(hersOf(played, 0)),
      });

      expect(parting(lines[who], alone), `player ${who}`).toBeNull();
    }
  }, 60_000);

  it('is the same whatever seat she has, and whoever has the others', () => {
    const { lines } = linesOf(EVERYONE);
    for (const order of [
      [3, 2, 1, 0],
      [1, 3, 0, 2],
    ]) {
      const other = linesOf(order).lines;
      for (const who of EVERYONE) {
        expect(parting(lines[who], other[who]), `player ${who}, ${order.join()}`).toBeNull();
      }
    }
  }, 60_000);
});

/** What every number, text and list of `value` is, by its path: what JSON would change, named. */
function lostInJson(value: unknown, path = ''): string[] {
  if (typeof value === 'number') {
    return Number.isFinite(value) && !Object.is(value, -0) ? [] : [`${path}: ${String(value)}`];
  }
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return [];
  }
  if (typeof value !== 'object') {
    return [`${path}: ${typeof value}`];
  }

  return Object.entries(value).flatMap(([key, each]) => lostInJson(each, `${path}.${key}`));
}

describe('a match sent as JSON', () => {
  it('comes back as it was, and plays on the same, after every step', () => {
    const kept: string[] = [];
    const lost = new Set<string>();
    const game = { setup: SETUP, who: EVERYONE, steps: 1200, counts: unevenCount };
    play({
      ...game,
      onStep: ({ match }) => {
        kept.push(JSON.stringify(match));
        lostInJson(match).forEach((each) => lost.add(each));
      },
    });
    const sent: string[] = [];
    play({
      ...game,
      between: (match) => JSON.parse(JSON.stringify(match)) as MatchState,
      onStep: ({ match }) => sent.push(JSON.stringify(match)),
    });

    expect([...lost]).toEqual([]);
    expect(parting(kept, sent)).toBeNull();
  }, 60_000);

  it('would be told of a number JSON has no way to write', () => {
    expect(
      lostInJson({ a: -0, b: NaN, c: [Infinity], d: undefined, e: { f: 1, g: null } }),
    ).toEqual(['.a: 0', '.b: NaN', '.c.0: Infinity', '.d: undefined']);
  });
});

describe('minutes of players firing everything they carry', () => {
  /** Each shipped character's weapons, `each` at a time, until every one of them is carried. */
  const shipped = CONTENT.characters.flatMap(({ id, arsenal, loadout }) =>
    Array.from({ length: Math.ceil(arsenal.length / 4) }, (_, n): Loadout => ({
      character: id,
      weapons: arsenal.slice(4 * n, 4 * n + 4),
      drones: loadout.drones,
    })),
  );
  const games: readonly (readonly [string, Content, readonly Loadout[]])[] = [
    [TEST_LEVEL_DEFINITION.id, SEVERAL, LOADOUTS],
    ...CONTENT.levels.map(
      ({ id }) => [id, CONTENT, EVERYONE.map((n) => shipped[n % shipped.length])] as const,
    ),
  ];

  it.each(games)(
    'never leave one in a block, or a broken number, on "%s"',
    (level, content, loadouts) => {
      const setup = createMatchSetup({
        content,
        level,
        tuning: defaultTuning(content),
        seed: 3,
        loadouts,
      });
      const { blocks, halfExtent } = setup.shared.level;
      const wrong: string[] = [];
      let blasts = 0;
      // Two minutes of four players at once.
      play({
        setup,
        who: [10, 11, 12, 13],
        steps: 7200,
        counts: unevenCount,
        onStep: ({ n, match, events }) => {
          blasts += events.filter(({ kind }) => kind === 'exploded').length;
          match.seats.forEach(({ player: { position } }, seat) => {
            const box = playerBox(position);
            const out = Math.max(Math.abs(position.x), Math.abs(position.z)) > halfExtent;
            if (out || position.y < 0 || blocks.some((block) => overlaps(box, block))) {
              wrong.push(`step ${n}, seat ${seat}: at ${JSON.stringify(position)}`);
            }
          });
          // Every number of the match, every step.
          wrong.push(...lostInJson(match).map((each) => `step ${n}: ${each}`));
        },
      });

      expect(wrong.slice(0, 5)).toEqual([]);
      expect(blasts).toBeGreaterThan(50);
    },
    60_000,
  );
});

/** Nothing asked: she stands and looks at the floor 2 m ahead of her feet. */
function idle(feet: Vec3): GameInput {
  return {
    intent: { forward: 0, strafe: 0, turn: 0, jump: false },
    cameraYaw: 0,
    trigger: { held: false, pressed: false },
    aim: aimAt({ x: feet.x, y: 0, z: feet.z - 2 }, feet, 0),
  };
}

/** `seats` with `change` made to the one in `seat`. */
function withSeat(
  match: MatchState,
  seat: number,
  change: Partial<MatchState['seats'][number]>,
): MatchState {
  return {
    ...match,
    seats: match.seats.map((each, n) => (n === seat ? { ...each, ...change } : each)),
  };
}

describe('a step with two inputs of hers', () => {
  const [, LAUNCHER, , LASER] = WEAPON_KEYS;
  const setup = seated(SETUP, [0, 2]);
  const ports = { laser: NO_LASER_PORT };
  const step = (match: MatchState, inputs: GameInput[][]) =>
    stepMatch(match, { inputs, dt: STEP, setup, ports }).match;
  const start = createMatchState(setup);
  const feet = start.seats[0].player.position;
  const other = idle(start.seats[1].player.position);

  it('runs her part twice and the match once', () => {
    // Her gun over the blocks, so that its shots stay in the air.
    const aim = aimAt({ x: 0, y: 12, z: feet.z - 20 }, feet, 0);
    const fire = { ...idle(feet), trigger: { held: true, pressed: false }, aim };
    const walk = { ...fire, intent: { ...fire.intent, forward: 1 } };
    let match = start;
    for (let n = 0; n < 40; n++) {
      match = step(match, [[fire], [other]]);
    }
    match = withSeat(match, 0, {
      vitals: { ...match.seats[0].vitals, health: 50, sinceHit: 0, hurt: 0.2 },
    });
    const once = step(match, [[walk], [other]]);
    const twice = step(once, [[walk], [other]]);
    const both = step(match, [[walk, walk], [other]]);
    const [her] = both.seats;

    // Hers, as after two steps.
    expect(her.player).toEqual(twice.seats[0].player);
    expect(her.player).not.toEqual(once.seats[0].player);
    expect(her.weapons).toEqual(twice.seats[0].weapons);
    // The match's, as after one: her shots in flight, her health, and the other player.
    const flying = match.seats[0].shots[TEST_GUN.id].projectiles.map(({ id }) => id);
    const old = ({ seats: [{ shots }] }: MatchState) =>
      shots[TEST_GUN.id].projectiles.filter(({ id }) => flying.includes(id));
    expect(old(both).length).toBeGreaterThan(0);
    expect(old(both)).toEqual(old(once));
    expect(her.vitals).toEqual(once.seats[0].vitals);
    expect(both.seats[1]).toEqual(once.seats[1]);
  });

  it('heats her laser twice, and ages a blast and arms a charge once', () => {
    const beam = { ...idle(feet), trigger: { held: true, pressed: true }, pick: LASER };
    let match = start;
    for (let n = 0; n < 5; n++) {
      match = step(match, [[beam], [other]]);
    }
    const planted = { ...idle(start.seats[1].player.position), trigger: beam.trigger };
    const sent = { held: false, pressed: false, released: true };
    match = step(match, [[beam], [planted]]);
    match = step(match, [[beam], [{ ...planted, trigger: sent }]]);
    const blast = { id: 1, at: feet, radius: 1, weapon: 'x', age: 0, among: [] };
    match = {
      ...match,
      shared: { ...match.shared, explosions: { going: [blast], nextId: 2 } },
    };
    const heat = ({ seats: [{ weapons }] }: MatchState) => weapons[TEST_LASER.id].heat;
    const once = step(match, [[beam], [other, other]]);
    const both = step(match, [[beam, beam], [other]]);

    expect(heat(match)).not.toBeNull();
    expect(heat(both)).toEqual(heat(step(once, [[beam], [other]])));
    expect(heat(both)).not.toEqual(heat(once));
    expect(both.shared.explosions.going).toHaveLength(1);
    expect(both.shared.explosions).toEqual(once.shared.explosions);
    expect(both.shared.planted[1].flying).toHaveLength(1);
    expect(once.shared.planted).toEqual(both.shared.planted);
  });

  it('heats a laser that came on with her first input through her second', () => {
    const beam = { ...idle(feet), trigger: { held: true, pressed: true }, pick: LASER };
    const ready = step(start, [[{ ...idle(feet), pick: LASER }], [other]]);
    const heat = ({ seats: [{ weapons }] }: MatchState) => weapons[TEST_LASER.id].heat;
    const once = step(ready, [[beam], [other]]);

    expect(heat(once)).toBeNull();
    expect(heat(step(ready, [[beam, beam], [other]]))).not.toBeNull();
    expect(heat(step(ready, [[beam, beam], [other]]))).toEqual(heat(step(once, [[beam], [other]])));
  });

  it('counts a charge planted with her first input when F comes with her second', () => {
    const at = idle(start.seats[1].player.position);
    const held = step(start, [[idle(feet)], [{ ...at, trigger: { held: true, pressed: true } }]]);
    const plant = { ...at, trigger: { held: false, pressed: false, released: true } };
    const { match, events } = stepMatch(held, {
      inputs: [[idle(feet)], [plant, { ...at, detonate: true }]],
      dt: STEP,
      setup,
      ports,
    });

    // Not armed yet, so F only clicks, and the charge stays.
    expect(match.shared.planted[1].flying).toHaveLength(1);
    expect(events).toContainEqual(expect.objectContaining({ name: 'plantRefused', seat: 1 }));
  });

  it('fires each input of hers once: a press in the second fires then', () => {
    const shot = { ...idle(feet), trigger: { held: true, pressed: true }, pick: LAUNCHER };
    const still = { ...idle(feet), pick: LAUNCHER };
    const match = step(start, [[still], [other]]);
    const both = withWorlds(
      setup,
      (bodies) =>
        stepMatch(match, {
          inputs: [[still, shot], [other]],
          dt: STEP,
          setup,
          ports: { ...ports, bodies },
        }).match,
    );

    expect(both.shared.rockets[0].flying).toHaveLength(1);
    expect(both.shared.rockets[1].flying).toHaveLength(0);
  });
});

describe('a player whose inputs are late', () => {
  const setup = seated(SETUP, [0, 2]);
  const ports = { laser: NO_LASER_PORT };
  const LASER = WEAPON_KEYS[3];
  const start = createMatchState(setup);
  const [feet, others] = start.seats.map(({ player }) => player.position);
  const step = (match: MatchState, inputs: GameInput[][]) =>
    stepMatch(match, { inputs, dt: STEP, setup, ports });

  it('stands as she was, while her shots, her drones and the others go on', () => {
    const run = {
      ...idle(feet),
      intent: { forward: 1, strafe: 0, turn: 0, jump: false },
      trigger: { held: true, pressed: true },
    };
    let match = start;
    for (let n = 0; n < 20; n++) {
      match = step(match, [[run], [idle(others)]]).match;
    }
    const walk = { ...idle(others), intent: run.intent };
    const { match: after, cameraYaws } = step(match, [[], [walk]]);
    const [was, now] = [match.seats[0], after.seats[0]];

    expect(now.player).toBe(was.player);
    expect(now.weapons).toBe(was.weapons);
    expect(now.heading).toBe(was.heading);
    expect(cameraYaws[0]).toBeNull();
    expect(now.shots).not.toEqual(was.shots);
    expect(now.drones).not.toEqual(was.drones);
    expect(after.seats[1].player).not.toEqual(match.seats[1].player);
  });

  it('comes back on time at her own seat’s spawn, asking nothing', () => {
    const down = { ...start.seats[1].vitals, health: 0, downFor: 0, shield: 0 };
    const away = { ...start.seats[1].player, position: { x: 3, y: 0, z: 3 } };
    let match = withSeat(start, 1, { vitals: down, player: away });
    const events: MatchEvent[] = [];
    let steps = 0;
    while (match.seats[1].vitals.downFor !== null && steps < 1000) {
      const stepped = step(match, [[idle(feet)], []]);
      ({ match } = stepped);
      events.push(...stepped.events);
      steps++;
    }

    expect(Math.abs(steps * STEP - VITALS.respawnDelay)).toBeLessThan(1.5 * STEP);
    expect(match.seats[1].player.position).toEqual(setup.seats[1].spawn);
    expect(setup.seats[1].spawn).not.toEqual(setup.shared.level.spawn);
    expect(events).toContainEqual({ kind: 'respawned', seat: 1 });
  });

  it('keeps her laser on as it was, no hotter, until she goes down', () => {
    const beam = { ...idle(feet), trigger: { held: true, pressed: true }, pick: LASER };
    let match = start;
    for (let n = 0; n < 10; n++) {
      match = step(match, [[beam], [idle(others)]]).match;
    }
    const waited = step(match, [[], [idle(others)]]);
    const [was] = match.seats;
    const [now] = waited.match.seats;

    expect(was.beam).not.toBeNull();
    expect(now.beam).toEqual(was.beam);
    expect(now.laser).toEqual(was.laser);
    expect(now.weapons).toBe(was.weapons);
    expect(waited.events).toContainEqual(
      expect.objectContaining({ kind: 'loop', name: 'laserHum', seat: 0 }),
    );

    const downed = withSeat(match, 0, { vitals: { ...was.vitals, health: 0, downFor: 0 } });
    const [fallen] = step(downed, [[], [idle(others)]]).match.seats;
    expect(fallen.beam).toBeNull();
    expect(fallen.laser.beam).toBeNull();
  });
});

describe('a salvo of a player who went down', () => {
  it('is called off even while her inputs are late', () => {
    const setup = seated(SETUP, [1]);
    const start = createMatchState(setup);
    const feet = start.seats[0].player.position;
    const hold = { ...idle(feet), pick: WEAPON_KEYS[2], trigger: { held: true, pressed: true } };
    withWorlds(setup, (bodies) => {
      const step = (match: MatchState, inputs: GameInput[][]) =>
        stepMatch(match, { inputs, dt: STEP, setup, ports: { laser: NO_LASER_PORT, bodies } })
          .match;
      let match = start;
      for (let n = 0; n < 20; n++) {
        match = step(match, [[{ ...hold, trigger: { held: true, pressed: n === 0 } }]]);
      }
      const [{ vitals, salvo }] = match.seats;
      const down = withSeat(match, 0, { vitals: { ...vitals, health: 0, downFor: 0 } });

      expect(salvo.phase).toBe('charging');
      expect(step(match, [[]]).seats[0].salvo).toBe(salvo);
      expect(step(down, [[]]).seats[0].salvo.phase).toBe('idle');
      expect(step(down, [[]]).seats[0].targeting).toBeNull();
    });
  });
});

describe('what one player fires', () => {
  /** Two players on the one spot, the first of them asked for `input` and the other for nothing. */
  const together = (players: readonly number[]) => {
    const setup = seated(SETUP, players);
    const [{ spawn }] = setup.seats;

    return { ...setup, seats: setup.seats.map((seat) => ({ ...seat, spawn })) };
  };
  const unshielded = (match: MatchState): MatchState => ({
    ...match,
    seats: match.seats.map((each) => ({ ...each, vitals: { ...each.vitals, shield: 0 } })),
  });

  it('hurts and throws her, and not who stands beside her', () => {
    const setup = together([3, 2]);
    let match = unshielded(createMatchState(setup));
    const { health } = match.seats[1].vitals;
    const feet = match.seats[0].player.position;
    const launch = { ...idle(feet), pick: WEAPON_KEYS[1] };
    const events: MatchEvent[] = [];
    withWorlds(setup, (bodies) => {
      for (let n = 0; n < 60; n++) {
        const trigger = { held: n === 2, pressed: n === 2 };
        const stepped = stepMatch(match, {
          inputs: [[{ ...launch, trigger }], [idle(feet)]],
          dt: STEP,
          setup,
          ports: { laser: NO_LASER_PORT, bodies },
        });
        ({ match } = stepped);
        events.push(...stepped.events);
      }
    });

    expect(events.some(({ kind }) => kind === 'exploded')).toBe(true);
    expect(match.seats[0].vitals.health).toBeLessThan(health);
    expect(match.seats[0].player.position).not.toEqual(feet);
    expect(match.seats[1].vitals.health).toBe(health);
    expect(match.seats[1].player.position).toEqual(feet);
  });

  it('is hers alone to cut with her laser', () => {
    const setup = together([3, 0]);
    const start = createMatchState(setup);
    const feet = start.seats[0].player.position;
    const beam = {
      ...idle(feet),
      pick: WEAPON_KEYS[3],
      trigger: { held: true, pressed: true },
      aim: aimAt({ x: 4, y: 1.3, z: feet.z - 4 }, feet, 0),
    };
    const box = { min: { x: -0.07, y: -0.07, z: -0.4 }, max: { x: 0.07, y: 0.07, z: 0.4 } };
    const shown = stepMatch(start, {
      inputs: [[beam], [idle(feet)]],
      dt: STEP,
      setup,
      ports: { laser: NO_LASER_PORT },
    }).match.seats[0].beam;
    const along = shown && unit(sub(shown.end, shown.origin));
    const crossing = add(shown!.origin, along!, 3);
    /** How many cuts her beam makes of a rocket across it, flown by the player in seat `by`. */
    const cutsOf = (by: number) => {
      const rocket = fireRocket(NO_ROCKETS, {
        shot: {
          origin: { ...crossing, z: crossing.z - 1.5 },
          target: { ...crossing, z: crossing.z + 6 },
        },
        rocket: projectilesOf(seatSetupOf(setup, by)).rockets[TEST_LAUNCHER.id],
        by: playerId(by),
      });
      const laser = createBoxLaserPort({ boxes: { rocket: box } });
      let match: MatchState = {
        ...start,
        shared: {
          ...start.shared,
          rockets: start.shared.rockets.map((none, seat) => (seat === by ? rocket : none)),
        },
      };
      withWorlds(setup, (bodies) => {
        for (let n = 0; n < 30; n++) {
          match = stepMatch(match, {
            inputs: [[beam], [idle(feet)]],
            dt: STEP,
            setup,
            ports: { laser, bodies },
          }).match;
        }
      });

      return laser.calls.filter(({ kind }) => kind === 'slice').length;
    };

    expect(cutsOf(0)).toBe(1);
    expect(cutsOf(1)).toBe(0);
  });
});
