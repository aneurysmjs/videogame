import { describe, expect, it } from 'vitest';
import { CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import { STEP } from '@/modules/game/lib/clock';
import type { Box } from '@/modules/game/lib/level';
import {
  advanceClock,
  bufferState,
  EMPTY_BUFFER,
  pruneBuffer,
  sampleSeats,
  seenMoment,
  START_VIEW_CLOCK,
  type StateBuffer,
  type ViewClock,
} from '@/modules/game/lib/online/interpolation';
import type { Look } from '@/modules/game/lib/online/lookBack';
import {
  encodeMessage,
  readClientMessage,
  readServerMessage,
} from '@/modules/game/lib/online/protocol';
import {
  createRoom,
  queueSeatInput,
  type Room,
  SEND_RATE,
  stepRoom,
  takeSeat,
  TICK_RATE,
} from '@/modules/game/lib/online/room';
import { roomSetupOf } from '@/modules/game/lib/online/roomSetup';
import {
  LAG_PROFILES,
  type LagProfile,
  oneWay,
  releaseTime,
  seededRandom,
  startWeather,
  weatherAt,
} from '@/modules/game/lib/onlineClient/lag';
import { playerBox } from '@/modules/game/lib/physics';
import { botLoadouts, randomWalk } from '../../../../../server/bots';

/**
 * The box the server judges a shot by, beside the one on the screen of whoever made it. Ana's page
 * draws Ben as the site does, over the link the relay adds (`lag.ts`), and says with each input
 * which moment it drew; the server, a while later, works out from that where he was.
 */

const SETUP = roomSetupOf(CONTENT, GAME_LEVEL);
const TICK_MS = 1000 / TICK_RATE;
const RATES = { tickRate: TICK_RATE, sendRate: SEND_RATE };

/** A frame of Ana's page with Ben in it. */
interface Drawn {
  /** The box round him as the frame drew him, and round him at the moment as it was sent. */
  drawn: Box;
  sent: Box;
  /** Ticks past the newest state her page had: he was carried on, not slid. */
  past: number;
}

interface Compared extends Drawn {
  look: Look;
  /** The server's box for him, or `null` if it found none. */
  rebuilt: Box | null;
}

/** Ana and Ben about the yard for `seconds`, and each input of hers the server judged. */
function compared(profile: LagProfile, seconds: number): Compared[] {
  const random = seededRandom(5);
  let weather = startWeather({ profile, at: 0, random });
  const last = { up: 0, down: 0 };
  const arrives = (way: 'up' | 'down', at: number): number => {
    weather = weatherAt(weather, { profile, at, random });
    last[way] = releaseTime(last[way], { at, hold: oneWay(weather, { profile, random }) });

    return last[way];
  };
  const [loadout] = botLoadouts(CONTENT);
  let room: Room = createRoom({ code: 'K7QF3M', setup: SETUP, seats: 2 });
  for (const account of ['ana', 'ben']) {
    room = takeSeat(room, { account, name: account, loadout, setup: SETUP })?.room ?? room;
  }
  const [ana, ben] = [randomWalk(1), randomWalk(2)];
  const up: { at: number; text: string }[] = [];
  const down: { at: number; text: string }[] = [];
  const frames = new Map<number, Drawn>();
  const found: Compared[] = [];
  let buffer: StateBuffer = EMPTY_BUFFER;
  let clock: ViewClock = START_VIEW_CLOCK;
  let seen: number | null = null;

  for (let n = 1; n <= seconds * TICK_RATE; n++) {
    const at = n * TICK_MS;
    while (up.length > 0 && up[0].at <= at) {
      const read = readClientMessage(up.shift()?.text ?? '');
      if (read.ok && read.message.t === 'input') {
        room = queueSeatInput(room, { seat: 0, input: read.message });
      }
    }
    room = queueSeatInput(room, { seat: 1, input: ben() });
    const step = stepRoom(room, { setup: SETUP });
    ({ room } = step);
    down.push({ at: arrives('down', at), text: step.state });
    for (const look of step.looks[0]) {
      const frame =
        look.asked === null ? undefined : frames.get(Math.round((room.tick - look.asked) * 100));
      if (frame) {
        found.push({ ...frame, look, rebuilt: look.boxes[0]?.box ?? null });
      }
    }

    // Her page, half a tick later: what has come, then her step, then the frame.
    const now = at + TICK_MS / 2;
    while (down.length > 0 && down[0].at <= now) {
      const read = readServerMessage(down.shift()?.text ?? '');
      if (read.ok && read.message.t === 'state') {
        buffer = bufferState(buffer, read.message);
      }
    }
    const text = encodeMessage({ t: 'input', ...ana(), seen, at: Math.round(now) });
    up.push({ at: arrives('up', now), text });
    clock = advanceClock(clock, { buffer, elapsed: STEP, rates: RATES });
    if (clock.tick !== null) {
      const { tick } = clock;
      seen = seenMoment(buffer, tick);
      const boxAt = (moment: number) => {
        const [, him] = sampleSeats(buffer, { tick: moment, tickRate: TICK_RATE });
        return him && playerBox(him.player.position);
      };
      const [drawn, sent] = [boxAt(tick), boxAt(seen ?? tick)];
      const newest = buffer.states.at(-1)?.tick ?? tick;
      if (seen !== null && drawn && sent) {
        frames.set(Math.round(seen * 100), { drawn, sent, past: tick - newest });
      }
      buffer = pruneBuffer(buffer, tick);
    }
  }

  return found;
}

/** How far apart two boxes of one size are. */
function apart(a: Box, b: Box): number {
  return Math.hypot(a.min.x - b.min.x, a.min.y - b.min.y, a.min.z - b.min.z);
}

/** The furthest the server's box was from the one drawn, in `of`. */
function furthest(of: readonly Compared[]): number {
  return Math.max(...of.map(({ drawn, rebuilt }) => (rebuilt ? apart(drawn, rebuilt) : Infinity)));
}

describe('the other player’s box as the server works it out', () => {
  it('is the one drawn, on a steady link', () => {
    const all = compared({ delay: 93, jitter: 0, rough: null }, 20);

    expect(all.length).toBeGreaterThan(1000);
    expect(all.filter(({ look }) => look.held !== null)).toEqual([]);
    for (const { sent, rebuilt } of all) {
      expect(rebuilt).toEqual(sent);
    }
    // And what was sent is what was drawn, to a hundredth of a tick.
    expect(furthest(all)).toBeLessThan(0.002);
  });

  it('is the one drawn on a phone’s link too, but where the page carried him on', () => {
    const all = compared(LAG_PROFILES.phone, 40);
    const within = all.filter(({ look }) => look.held === null);
    const slid = within.filter(({ past }) => past <= 0);
    const carried = within.filter(({ past }) => past > 0);

    expect(slid.length).toBeGreaterThan(1000);
    expect(furthest(slid)).toBeLessThan(0.002);
    expect(carried.length).toBeGreaterThan(0);
    // He did not go quite as he was carried: by less than half a body's width.
    expect(furthest(carried)).toBeLessThan(0.35);
  });
});
