import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { KeyboardInput } from '@/modules/game/engine/input';
import { createMouseLook } from '@/modules/game/engine/mouseLook';
import {
  createRemoteSource,
  type RemoteSourceEvents,
  type RemoteSourceStart,
} from '@/modules/game/engine/remoteSource';
import { STEP } from '@/modules/game/lib/clock';
import { levelOf, type Loadout } from '@/modules/game/lib/content';
import { TEST_CONTENT } from '@/modules/game/lib/fixtures';
import type { FrameTimes } from '@/modules/game/lib/matchFrame';
import type { StateMessage } from '@/modules/game/lib/online/protocol';
import {
  createRoom,
  dropSeat,
  leaveSeat,
  queueSeatInput,
  type Room,
  roomSetupOf,
  rosterOf,
  stepRoom,
  takeSeat,
  welcomeOf,
} from '@/modules/game/lib/online/room';
import { spawnsOf } from '@/modules/game/lib/online/spawns';
import { inputFor } from '@/modules/game/lib/onlineClient/inputs';
import { TEST_LOADOUT } from '@/modules/game/lib/onlineClient/testStates';

const LEVEL = levelOf(TEST_CONTENT, 'test-level');
const SETUP = roomSetupOf(TEST_CONTENT, 'test-level');
const SPAWNS = spawnsOf(LEVEL, 2);
const TIMES: FrameTimes = { alpha: 1, elapsed: STEP, real: STEP, owed: 0, step: 1 };

/** What a test has her press: nothing but forward, at a run, unless it says otherwise. */
interface Pressed {
  jump?: boolean;
  fire?: boolean;
}

/** Her keys: running forward, and `marks` presses of the mark key waiting. */
const keys = (marks: number, pressed: Pressed): KeyboardInput => ({
  read: () => ({ forward: 1, strafe: 0, turn: 0, jump: pressed.jump ?? false }),
  running: () => true,
  readWeaponKey: () => null,
  readSwapKey: () => false,
  readReloadKey: () => false,
  readDetonateKey: () => false,
  readMarkKey: () => marks,
  dispose: () => undefined,
});

/** A source on the server's own room, with no network between them: she is in `seat`. */
function online({ seat = 0, marks = 0, events = {} as RemoteSourceEvents } = {}) {
  let room: Room = createRoom({ code: 'TESTAA', setup: SETUP, seats: 2 });
  const pressed: Pressed = {};
  const join = (account: string, loadout: Loadout = TEST_LOADOUT) => {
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
    content: TEST_CONTENT,
    level: 'test-level',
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
      readTrigger: () => ({ held: pressed.fire ?? false, pressed: pressed.fire ?? false }),
    },
    happened,
    fired,
    quiet,
    follow: {
      aimRay: () => ({ origin: { x: 0, y: 2, z: 0 }, direction: { x: 0, y: -1, z: 0 }, near: 0 }),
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
    join,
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
    /** One step of the page, one of the server, its state taken, and the frame drawn. */
    play(steps: number) {
      let frame = source.frame({ ...TIMES, real: 0, elapsed: 0 });
      for (let n = 0; n < steps; n++) {
        source.step();
        const stepped = stepRoom(room, { setup: SETUP });
        ({ room } = stepped);
        source.state(JSON.parse(stepped.state) as StateMessage);
        frame = source.frame(TIMES);
      }
      return frame;
    },
    hers: () => room.match.seats[seat].player,
  };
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
    welcome();
    const frame = play(30);

    expect(onInput).toHaveBeenCalledTimes(30);
    const drawn = frame.seats[0]?.state.player;
    expect(drawn?.position).toEqual(hers().position);
    const { x, z } = SPAWNS[0];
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
    const { welcome, play, move } = online({ events: { onCorrection } });
    welcome();
    play(10);
    move(SPAWNS[0].x + 20);

    expect(play(1).seats[0]).toMatchObject({ respawned: true, arrived: false });
    expect(onCorrection).toHaveBeenCalledWith(expect.objectContaining({ snapped: true }));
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

  it('plays each shot once, a few ticks behind, hers and the other player’s by their seats', () => {
    const { source, welcome, play, pressed, join, fired, onInput } = online();
    join('ben');
    welcome();
    play(30);
    pressed.fire = true;
    play(1);
    pressed.fire = false;
    expect(onInput.mock.lastCall?.[0].trigger).toMatchObject({ held: true, pressed: true });
    expect(fired.mock.calls.flatMap(([shots]) => shots)).toEqual([]);

    play(30);
    source.frame({ ...TIMES, real: 0 });
    const shots = fired.mock.calls.flatMap(([all]) => all);
    expect(shots).toHaveLength(1);
    expect(shots[0].seat).toBe(0);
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

  it('says once that the states stopped, so that nothing loops on', () => {
    const { source, welcome, play, quiet } = online();
    welcome();
    play(30);
    expect(quiet).not.toHaveBeenCalled();
    for (let n = 0; n < 60; n++) {
      source.frame(TIMES);
    }

    expect(quiet).toHaveBeenCalledOnce();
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
