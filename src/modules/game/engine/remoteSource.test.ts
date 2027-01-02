import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { KeyboardInput } from '@/modules/game/engine/input';
import { createMouseLook } from '@/modules/game/engine/mouseLook';
import {
  createRemoteSource,
  type RemoteSourceEvents,
  type RemoteSourceStart,
} from '@/modules/game/engine/remoteSource';
import { CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import { NO_BACKBLASTS } from '@/modules/game/lib/backblast';
import { STEP } from '@/modules/game/lib/clock';
import { type Content, levelOf, type Loadout } from '@/modules/game/lib/content';
import { TEST_CONTENT } from '@/modules/game/lib/fixtures';
import type { Vec3 } from '@/modules/game/lib/level';
import type { FrameTimes } from '@/modules/game/lib/matchFrame';
import type { StateMessage } from '@/modules/game/lib/online/protocol';
import {
  createRoom,
  dropSeat,
  leaveSeat,
  queueSeatInput,
  type Room,
  rosterOf,
  stepRoom,
  takeSeat,
  welcomeOf,
} from '@/modules/game/lib/online/room';
import { roomSetupOf } from '@/modules/game/lib/online/roomSetup';
import { inputFor, NOTHING_PRESSED } from '@/modules/game/lib/onlineClient/inputs';
import { PREDICTION } from '@/modules/game/lib/onlineClient/prediction';
import { TEST_LOADOUT } from '@/modules/game/lib/onlineClient/testStates';
import type { MatchEvent } from '@/modules/game/lib/step/matchEvents';
import type { SeatState } from '@/modules/game/lib/step/matchState';
import type { GameState } from '@/modules/game/lib/step/state';
import { READY_WEAPON } from '@/modules/game/lib/weaponState';

const LEVEL = levelOf(TEST_CONTENT, 'test-level');
const TIMES: FrameTimes = { alpha: 1, elapsed: STEP, real: STEP, owed: 0, step: 1 };

/** What a test has her press: nothing but forward, at a run, unless it says otherwise. */
interface Pressed {
  jump?: boolean;
  /** The trigger, held; `pressed` in the steps it is pressed in, every one it is held unless told. */
  fire?: boolean;
  pressed?: boolean;
  released?: boolean;
  swap?: boolean;
  /** She stands rather than run. */
  still?: boolean;
  detonate?: boolean;
}

/** What a match is played on: the tests' content, unless it says otherwise. */
interface Played {
  content: Content;
  level: string;
  loadout: Loadout;
  /** Where she aims, from over her: straight down unless given. */
  aim?: Vec3;
}

const ON_TESTS: Played = { content: TEST_CONTENT, level: 'test-level', loadout: TEST_LOADOUT };

/** Her keys: running forward, and `marks` presses of the mark key waiting. */
const keys = (marks: number, pressed: Pressed): KeyboardInput => ({
  read: () => ({ forward: pressed.still ? 0 : 1, strafe: 0, turn: 0, jump: pressed.jump ?? false }),
  running: () => true,
  readWeaponKey: () => null,
  readSwapKey: () => pressed.swap ?? false,
  readReloadKey: () => false,
  readDetonateKey: () => pressed.detonate ?? false,
  readMarkKey: () => marks,
  dispose: () => undefined,
});

/** Her aim: straight down, unless told. */
const DOWN = { x: 0, y: -1, z: 0 };

/**
 * A source on the server's own room, with no network between them but the `lag` steps each state
 * is held: she is in `seat`.
 */
function online({
  seat = 0,
  marks = 0,
  lag = 0,
  events = {} as RemoteSourceEvents,
  on = ON_TESTS as Played,
} = {}) {
  const SETUP = roomSetupOf(on.content, on.level);
  const held: StateMessage[] = [];
  let room: Room = createRoom({ code: 'TESTAA', setup: SETUP, seats: 2 });
  const pressed: Pressed = {};
  const told: MatchEvent[] = [];
  const join = (account: string, loadout: Loadout = on.loadout) => {
    const taken = takeSeat(room, { account, name: account, loadout, setup: SETUP });
    if (!taken) {
      throw new Error('The room is full.');
    }
    ({ room } = taken);
  };
  ['ana', 'ben'].slice(0, seat + 1).forEach((account) => join(account));

  let seq = 0;
  const onInput = vi.fn<NonNullable<RemoteSourceEvents['onInput']>>((controls) => {
    const input = inputFor(++seq, controls);
    room = queueSeatInput(room, { seat, input });
    return input;
  });
  const source = createRemoteSource({
    content: on.content,
    level: on.level,
    events: { onInput, ...events },
  });
  const mouse = createMouseLook(document.createElement('div'), {
    camera: TEST_CONTENT.camera.settings,
  });
  const happened = vi.fn<NonNullable<RemoteSourceStart['happened']>>();
  const fired = vi.fn<NonNullable<RemoteSourceStart['fired']>>();
  const quiet = vi.fn<NonNullable<RemoteSourceStart['quiet']>>();
  source.start({
    keyboard: keys(marks, pressed),
    mouse: {
      ...mouse,
      readTrigger: () => ({
        held: pressed.fire ?? false,
        pressed: pressed.pressed ?? pressed.fire ?? false,
        released: pressed.released ?? false,
      }),
    },
    happened,
    fired,
    quiet,
    follow: {
      aimRay: () => {
        const { x, z } = seq === 0 ? { x: 0, z: 0 } : room.match.seats[seat].player.position;
        return { origin: { x, y: 2, z }, direction: on.aim ?? DOWN, near: 0 };
      },
    },
  });
  onTestFinished(() => {
    source.dispose();
    mouse.dispose();
  });

  return {
    source,
    onInput,
    pressed,
    fired,
    quiet,
    /** The names of the sounds played so far. */
    heard: () =>
      happened.mock.calls.flatMap(([all]) =>
        all.flatMap((event) => (event.kind === 'sound' ? [event.cue.name] : [])),
      ),
    /** All that was played so far, in order. */
    played: () => happened.mock.calls.flatMap(([all]) => all),
    join,
    /** The player in `who` presses the trigger once. */
    fireOther: (who: number) => {
      const input = inputFor(1, {
        ...NOTHING_PRESSED,
        seen: null,
        yaw: 0,
        menu: false,
        aim: { origin: { x: 0, y: 2, z: 0 }, direction: DOWN, near: 0 },
        trigger: { held: true, pressed: true, released: false },
      });
      room = queueSeatInput(room, { seat: who, input });
    },
    /** The server tells who sits where. */
    tell: () => source.roster(rosterOf(room).seats),
    welcome: (returning = false) => {
      seq = 0;
      source.welcome(welcomeOf(room, { seat, returning, refused: false, resume: 'token' }));
    },
    leave: (who: number) => {
      room = leaveSeat(room, { seat: who, setup: SETUP });
    },
    drop: (who: number) => {
      room = dropSeat(room, who);
    },
    /** Put her somewhere else on the server. */
    move: (x: number) => {
      const seats = room.match.seats.map((one, index) =>
        index === seat
          ? { ...one, player: { ...one.player, position: { ...one.player.position, x } } }
          : one,
      );
      room = { ...room, match: { ...room.match, seats } };
    },
    /** Change her as the server has her. */
    change: (change: (her: SeatState) => Partial<SeatState>) => {
      const seats = room.match.seats.map((one, index) =>
        index === seat ? { ...one, ...change(one) } : one,
      );
      room = { ...room, match: { ...room.match, seats } };
    },
    /** What the server's steps caused so far. */
    told,
    /** Steps of the page alone, each drawn: no state comes. */
    alone(steps: number) {
      let frame = source.frame({ ...TIMES, real: 0, elapsed: 0 });
      for (let n = 0; n < steps; n++) {
        source.step();
        frame = source.frame(TIMES);
      }
      return frame;
    },
    /** One step of the page, one of the server, its state taken, and the frame drawn. */
    play(steps: number) {
      let frame = source.frame({ ...TIMES, real: 0, elapsed: 0 });
      for (let n = 0; n < steps; n++) {
        source.step();
        const stepped = stepRoom(room, { setup: SETUP });
        ({ room } = stepped);
        const state = JSON.parse(stepped.state) as StateMessage;
        told.push(...state.events);
        held.push(state);
        if (held.length > lag) {
          held.splice(0, held.length - lag).forEach(source.state);
        }
        frame = source.frame(TIMES);
      }
      return frame;
    },
    hers: () => room.match.seats[seat].player,
    mouse,
  };
}

/** She carries the shipped laser, in her hand. */
const LASER: Played = {
  content: CONTENT,
  level: GAME_LEVEL,
  loadout: {
    character: CONTENT.characters[0].id,
    weapons: ['laser', 'c4'],
    drones: CONTENT.characters[0].loadout.drones,
  },
};

/** She carries the shipped C4, in her hand, and aims at the floor a step before her. */
const CHARGES: Played = {
  ...LASER,
  loadout: { ...LASER.loadout, weapons: ['c4', 'laser'] },
  aim: { x: 0, y: -0.8, z: 0.6 },
};

const GUN: Played = {
  ...LASER,
  loadout: { ...LASER.loadout, weapons: ['compact-gun', 'laser'] },
};

/** Her gun with no round left, and its reload a long way from done. */
const EMPTY_GUN = { ...READY_WEAPON, magazine: { rounds: 0, loading: 0 } };

/** How many shots have left her guns, as a game drawn has it. */
function shotsOf(state: GameState | undefined): number {
  return Object.values(state?.shots ?? {}).reduce((sum, { nextId }) => sum + nextId - 1, 0);
}

describe('createRemoteSource', () => {
  it('has nobody in the match before the first state', () => {
    const { source, welcome } = online();
    expect(source.frame(TIMES).seats).toEqual([null]);

    welcome();
    expect(source.frame(TIMES).seats).toEqual([null, null]);
    expect(source.bufferDepth()).toBeNull();
  });

  it('never slows nor pauses: the match is the server’s', () => {
    expect(online().source.pace()).toEqual({ scale: 1, paused: false });
  });

  it('draws her where her prediction has her, with the server and nothing to set right', () => {
    const { source, welcome, play, hers, onInput } = online();
    const { x, z } = hers().position;
    welcome();
    const frame = play(30);

    expect(onInput).toHaveBeenCalledTimes(30);
    const drawn = frame.seats[0]?.state.player;
    expect(drawn?.position).toEqual(hers().position);
    expect(Math.hypot((drawn?.position.x ?? x) - x, (drawn?.position.z ?? z) - z)).toBeGreaterThan(
      1,
    );
    const { rules, network } = source.predictionStats().corrections;
    expect([rules.count, network.count]).toEqual([0, 0]);
  });

  it('reads her seat from the welcome', () => {
    const { welcome, play } = online({ seat: 1 });
    welcome();
    const frame = play(30);

    expect(frame.you).toBe(1);
    expect(frame.seats.map((seat) => seat?.yours)).toEqual([false, true]);
  });

  it('cuts the camera to her in the first frame with her in it, and after a welcome, not between', () => {
    const { source, welcome, play } = online();
    welcome();
    source.frame(TIMES);
    expect(play(1).seats[0]).toMatchObject({ respawned: true, arrived: true });
    expect(play(1).seats[0]).toMatchObject({ respawned: false, arrived: false });

    welcome(true);
    expect(play(1).seats[0]).toMatchObject({ respawned: true });
  });

  it('cuts to her, and tells of it, when the server has her somewhere else', () => {
    const onCorrection = vi.fn<NonNullable<RemoteSourceEvents['onCorrection']>>();
    const { welcome, play, move, hers } = online({ events: { onCorrection } });
    welcome();
    play(10);
    move(hers().position.x > 0 ? -10 : 10);

    expect(play(1).seats[0]).toMatchObject({ respawned: true, arrived: false });
    expect(onCorrection).toHaveBeenCalledWith(expect.objectContaining({ snapped: true }));
  });

  it('turns the camera to the level’s middle as she starts and as she comes back', () => {
    const { mouse, welcome, play, hers, change } = online();
    /** How far off the camera's yaw is from the one that looks from her to the middle. */
    const off = () => {
      const { x, z } = hers().position;
      const ahead = { x: -Math.sin(mouse.orbit().yaw), z: -Math.cos(mouse.orbit().yaw) };
      return Math.acos(-(ahead.x * x + ahead.z * z) / Math.hypot(x, z));
    };
    welcome();
    const { pitch } = mouse.orbit();
    play(1);
    expect(off()).toBeCloseTo(0, 1);
    expect(mouse.orbit().pitch).toBe(pitch);

    mouse.setOrbit({ ...mouse.orbit(), yaw: 1.234 });
    play(5);
    expect(mouse.orbit().yaw).toBe(1.234);

    change(({ vitals }) => ({ vitals: { ...vitals, health: 0, downFor: 2.9 } }));
    play(2);
    expect(mouse.orbit().yaw).toBe(1.234);
    expect(play(6).seats[0]?.state.vitals.downFor).toBeNull();
    expect(off()).toBeLessThan(0.1);
  });

  it('leaves the camera as it is when she returns to the seat she has', () => {
    const { mouse, welcome, play } = online();
    welcome();
    play(5);
    mouse.setOrbit({ ...mouse.orbit(), yaw: 1.234 });
    welcome(true);
    play(5);

    expect(mouse.orbit().yaw).toBe(1.234);
  });

  it('says with each input which moment the frame before it drew', () => {
    const { welcome, play, source, onInput } = online();
    const seen = () => onInput.mock.calls.map(([controls]) => controls.seen);
    welcome();
    play(10);

    // None before the first state; then the clock's, a few ticks behind the newest.
    expect(seen()[0]).toBeNull();
    expect(
      seen()
        .slice(1)
        .every((each) => each !== null),
    ).toBe(true);
    expect(seen().at(-1)).toBeGreaterThan(seen()[1] ?? Infinity);
    expect(seen().at(-1)).toBeLessThan(10);
    expect(source.bufferDepth()).not.toBeNull();

    welcome(true);
    source.step();
    expect(seen().at(-1)).toBeNull();
  });

  it('has another player as she joins, drops, leaves and comes back', () => {
    const { source, welcome, play, join, drop, leave } = online();
    welcome();
    expect(play(30).seats[1]).toBeNull();

    join('ben');
    expect(play(30).seats[1]).toMatchObject({ yours: false, arrived: false });
    expect(source.connected(1)).toBe(true);

    drop(1);
    expect(play(30).seats[1]).not.toBeNull();
    expect(source.connected(1)).toBe(false);

    leave(1);
    expect(play(30).seats[1]).toBeNull();

    join('ben');
    let back = play(1).seats[1];
    for (let n = 0; n < 60 && !back; n++) {
      [, back] = play(1).seats;
    }
    expect(back).toMatchObject({ arrived: true });
  });

  it('sends a still input each step while her keys do not play, and one as the tab hides', () => {
    const { source, welcome, play, onInput } = online();
    welcome();
    source.setActive(false);
    play(2);
    expect(onInput.mock.calls.map(([{ intent, menu }]) => [intent.forward, menu])).toEqual([
      [0, true],
      [0, true],
    ]);

    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onInput).toHaveBeenCalledTimes(3);
    expect(onInput.mock.lastCall?.[0]).toMatchObject({
      menu: false,
      trigger: { held: false, pressed: false },
      aim: { direction: { x: 0, y: -1, z: 0 } },
    });

    source.dispose();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onInput).toHaveBeenCalledTimes(3);
  });

  it('listens to the page only once started: an engine that fails to start leaves nothing', () => {
    const listens = vi.spyOn(document, 'addEventListener');
    onTestFinished(() => listens.mockRestore());

    createRemoteSource({ content: TEST_CONTENT, level: 'test-level', events: {} });
    expect(listens).not.toHaveBeenCalled();

    online();
    expect(listens).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
  });

  it('tells the page of each frame as it begins, and of each mark', () => {
    const onFrame = vi.fn<NonNullable<RemoteSourceEvents['onFrame']>>();
    const onMark = vi.fn<NonNullable<RemoteSourceEvents['onMark']>>();
    const { source, welcome, play } = online({ marks: 2, events: { onFrame, onMark } });
    source.begins?.(16);
    expect(onFrame).toHaveBeenLastCalledWith({ at: 16, ahead: null });

    welcome();
    play(1);
    expect(onMark).toHaveBeenCalledTimes(2);
    source.begins?.(33);
    expect(onFrame).toHaveBeenLastCalledWith({ at: 33, ahead: 0 });
  });

  it('hears her jump once, as she is predicted to, and never the server’s word of it', () => {
    const { welcome, play, pressed, heard } = online();
    welcome();
    play(30);
    pressed.jump = true;
    play(1);
    expect(heard()).toEqual(['jump']);

    pressed.jump = false;
    play(30);
    expect(heard().filter((name) => name === 'jump')).toHaveLength(1);
  });

  it('fires at once, whatever the round trip, and never plays the server’s word of it', () => {
    const { welcome, play, pressed, fired, heard, played } = online({ lag: 12 });
    welcome();
    const before = play(40).seats[0]?.state;
    fired.mockClear();
    pressed.fire = true;
    const shown = play(1).seats[0]?.state;
    pressed.fire = false;

    expect(shotsOf(shown) - shotsOf(before)).toBe(1);
    expect(fired.mock.calls.flatMap(([shots]) => shots).map(({ seat }) => seat)).toEqual([0]);
    expect(heard().filter((name) => name === 'playerShot')).toHaveLength(1);

    const sofar = played().filter(({ kind }) => kind !== 'loop').length;
    play(60);
    expect(played().filter(({ kind }) => kind !== 'loop')).toHaveLength(sofar);
    expect(fired.mock.calls.flatMap(([shots]) => shots)).toHaveLength(1);
  });

  it('plays the other player’s shot once, a few ticks behind, by their seat', () => {
    const { welcome, play, join, fired, fireOther } = online();
    join('ben');
    welcome();
    play(30);
    fireOther(1);
    play(1);
    expect(fired).not.toHaveBeenCalledWith([expect.anything()]);

    play(30);
    const shots = fired.mock.calls.flatMap(([all]) => all);
    expect(shots.map(({ seat }) => seat)).toEqual([1]);
  });

  it('gives the round back when the server has her shot not fired', () => {
    const { welcome, play, pressed, change, fired } = online({ lag: 6, on: GUN });
    const rounds = (frame: ReturnType<typeof play>) =>
      frame.seats[0]?.state.weapons['compact-gun']?.magazine?.rounds;
    welcome();
    play(40);
    // On the server alone her magazine has run out.
    change(({ weapons }) => ({ weapons: { ...weapons, 'compact-gun': EMPTY_GUN } }));
    pressed.fire = true;
    const [full] = [rounds(play(1))];
    pressed.fire = false;
    expect(full).toBeGreaterThan(0);
    expect(fired.mock.calls.flatMap(([all]) => all)).toHaveLength(1);

    const back = play(8);
    expect(rounds(back)).toBe(0);
    expect(back.seats[0]?.state.shots['compact-gun']?.tracers ?? []).toEqual([]);
    expect(fired.mock.calls.flatMap(([all]) => all)).toHaveLength(1);
  });

  it('plays late a shot of hers that her page did not fire', () => {
    const { welcome, play, pressed, change, fired, source } = online({ lag: 6, on: GUN });
    welcome();
    change(({ weapons }) => ({ weapons: { ...weapons, 'compact-gun': EMPTY_GUN } }));
    play(40);
    // On the server alone her magazine is full again.
    change(({ weapons }) => ({ weapons: { ...weapons, 'compact-gun': READY_WEAPON } }));
    pressed.fire = true;
    play(1);
    pressed.fire = false;
    expect(fired.mock.calls.flatMap(([all]) => all)).toEqual([]);

    play(40);
    expect(fired.mock.calls.flatMap(([all]) => all).map(({ seat }) => seat)).toEqual([0]);
    const { rules, network } = source.predictionStats().weapon;
    expect(rules + network).toBe(1);
  });

  it('draws and hears each thing of hers once in a whole match, her charges too', () => {
    const { welcome, play, pressed, heard, told, source } = online({ lag: 11, on: CHARGES });
    pressed.still = true;
    welcome();
    play(40);
    for (let n = 0; n < 900; n++) {
      pressed.pressed = n % 150 === 0;
      pressed.fire = n % 150 < 70;
      pressed.released = n % 150 === 70;
      pressed.detonate = n % 400 === 399;
      pressed.swap = n % 300 === 299;
      play(1);
    }
    Object.assign(pressed, { fire: false, pressed: false, released: false, detonate: false });
    pressed.swap = false;
    play(60);
    source.frame({ ...TIMES, real: 0 });

    const count = (names: readonly string[]) =>
      Object.fromEntries(
        [...new Set(names)].sort().map((name) => [name, names.filter((n) => n === name).length]),
      );
    const server = count(told.flatMap((event) => (event.kind === 'sound' ? [event.name] : [])));
    expect(count(heard())).toEqual(server);
    expect(Object.keys(server)).toEqual(
      expect.arrayContaining([
        'detonate',
        'explosion',
        'laserOff',
        'laserOn',
        'plant',
        'plantArmed',
      ]),
    );
    const weapon = source.predictionStats().weapon;
    expect([weapon.rules, weapon.network]).toEqual([0, 0]);
  });

  it('keeps a charge on its wall until the server’s blast, and off her count at once', () => {
    const { welcome, play, pressed } = online({ lag: 11, on: CHARGES });
    const has = (frame: ReturnType<typeof play>) => ({
      drawn: frame.shared.planted[0].flying.length,
      counted: frame.seats[0]?.state.planted.flying.length,
      blasts: frame.shared.explosions.going.length,
    });
    pressed.still = true;
    welcome();
    play(40);
    Object.assign(pressed, { fire: true, pressed: true });
    play(1);
    Object.assign(pressed, { fire: false, pressed: false, released: true });
    play(1);
    pressed.released = false;
    expect(has(play(150))).toEqual({ drawn: 1, counted: 1, blasts: 0 });

    pressed.detonate = true;
    expect(has(play(1))).toEqual({ drawn: 1, counted: 0, blasts: 0 });
    pressed.detonate = false;
    for (let n = 0, now = has(play(1)); now.drawn > 0; now = has(play(1)), n++) {
      expect(now).toEqual({ drawn: 1, counted: 0, blasts: 0 });
      expect(n).toBeLessThan(40);
    }
    expect(has(play(1))).toEqual({ drawn: 0, counted: 0, blasts: 1 });
  });

  it('does not play what it missed: a welcome, or a long wait, starts from now', () => {
    const { source, welcome, play, pressed, fired } = online();
    welcome();
    play(30);
    pressed.fire = true;
    play(1);
    pressed.fire = false;
    // Her tab is hidden: the states come, and no frame is drawn for two seconds.
    source.frame({ ...TIMES, real: 2 });
    fired.mockClear();
    welcome(true);
    play(30);

    expect(fired.mock.calls.flatMap(([shots]) => shots)).toEqual([]);
  });

  it('stops her weapon with her when no state comes: no beam nor tracer left, and nothing loops on', () => {
    const { welcome, play, alone, quiet, pressed, played } = online({ on: LASER });
    const looping = () =>
      played()
        .filter((event) => event.kind === 'loop' && event.name === 'laserHum')
        .at(-1);
    welcome();
    // Her first input goes before the first state: nothing steps her yet.
    play(30);
    quiet.mockClear();
    pressed.fire = true;
    expect(play(30).seats[0]?.state.beam).not.toBeNull();
    expect(looping()).toMatchObject({ tone: expect.anything() });

    expect(alone(PREDICTION.ahead).seats[0]?.state.beam).not.toBeNull();
    expect(quiet).not.toHaveBeenCalled();
    const stopped = alone(30).seats[0];
    expect(stopped?.state).toMatchObject({ beam: null, charging: null, shots: {} });
    expect(stopped).toMatchObject({ alpha: 1, owed: 0 });
    expect(quiet).toHaveBeenCalledOnce();

    // The server holds her where it is, then takes them all.
    expect(play(120).seats[0]?.state.beam).not.toBeNull();
    expect(quiet).toHaveBeenCalledOnce();
  });

  it('stops it too when there is no connection to send on', () => {
    const onInput = vi.fn<NonNullable<RemoteSourceEvents['onInput']>>(() => null);
    const { welcome, play, quiet } = online({ events: { onInput } });
    welcome();
    play(5);

    expect(quiet).toHaveBeenCalledOnce();
  });

  it('draws her at the clock’s own moment, and her drones at the states’', () => {
    const { source, welcome, play } = online({ lag: 6 });
    welcome();
    play(40);
    const frame = source.frame({ ...TIMES, alpha: 0.3, owed: 0.005, real: STEP / 2 });

    expect(frame.seats[0]).toMatchObject({
      alpha: 0.3,
      owed: 0.005,
      dronesAt: { alpha: frame.alpha, owed: frame.owed },
    });
    expect(frame.shared.backblasts).toEqual(NO_BACKBLASTS);
  });

  it('draws whoever is next in a seat with what they play, and nobody in it meanwhile', () => {
    const { source, welcome, play, join, leave, tell } = online();
    join('ben');
    welcome();
    play(30);
    const carried = () =>
      source.frame({ ...TIMES, real: 0 }).seats[1]?.setup.carried.map(({ weapon }) => weapon.id);
    expect(carried()).toEqual(TEST_LOADOUT.weapons);

    leave(1);
    tell();
    // At once, though states with ben in them are still waiting to be drawn.
    expect(carried()).toBeUndefined();

    const other: Loadout = { ...TEST_LOADOUT, weapons: TEST_LOADOUT.weapons.slice(1, 2) };
    join('cy', other);
    tell();
    expect(carried()).toBeUndefined();
    play(30);
    expect(carried()).toEqual(other.weapons);
  });
});
