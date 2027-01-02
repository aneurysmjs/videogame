import { describe, expect, it } from 'vitest';
import {
  NOTHING_PLAYED,
  PLAYED_AHEAD,
  playAhead,
  type PlayedAhead,
  tellPlayed,
} from '@/modules/game/lib/onlineClient/playedAhead';
import type { MadeSound, MatchEvent } from '@/modules/game/lib/step/matchEvents';

const HERE = { x: 1, y: 0, z: 2 };
const sound = (name: MadeSound['name'], seat: number | null = 0, at = HERE): MadeSound => ({
  kind: 'sound',
  name,
  at,
  seat,
  loudness: 1,
});
const FIRED: MatchEvent = { kind: 'playerFired', recoil: null, seat: 0 };
const hum = (on: boolean, seat = 0): MatchEvent => ({
  kind: 'loop',
  name: 'laserHum',
  tone: on ? { volume: 1, rate: 1 } : null,
  seat,
});

/** What she has played after each of `steps`: an input, and what it caused. */
const after = (...steps: [seq: number, ...MatchEvent[]][]): PlayedAhead =>
  steps.reduce(
    (played, [seq, ...events]) => playAhead(played, { seq, events }).played,
    NOTHING_PLAYED,
  );

describe('tellPlayed', () => {
  it('drops the server’s word of what she played, each once, whatever the order within a tick', () => {
    const played = after([7, sound('playerShot'), FIRED], [8, sound('jump')]);
    const told = tellPlayed(played, {
      seat: 0,
      ack: 8,
      events: [sound('jump'), FIRED, sound('playerShot')],
    });

    expect(told).toEqual({ played: [], events: [] });
  });

  it('leaves to be played what she has not: another event, one more, or another player’s', () => {
    const played = after([7, sound('playerShot')]);
    const events = [
      sound('playerShot'),
      sound('playerShot'),
      sound('reload'),
      sound('playerShot', 1),
    ];

    expect(tellPlayed(played, { seat: 0, ack: 7, events }).events).toEqual(events.slice(1));
  });

  it('takes one a few inputs away for the same, the nearest first, and one further for another', () => {
    const played = after([10, FIRED], [16, FIRED]);

    expect(tellPlayed(played, { seat: 0, ack: 17, events: [FIRED] })).toEqual({
      played: [{ seq: 10, event: FIRED }],
      events: [],
    });
    const late = 16 + PLAYED_AHEAD.inputs;
    expect(tellPlayed(played, { seat: 0, ack: late, events: [FIRED] }).events).toEqual([]);
    expect(tellPlayed(played, { seat: 0, ack: late + 1, events: [FIRED] })).toEqual({
      played: [],
      events: [FIRED],
    });
  });

  it('tells a charge by where it is: the other player’s is heard', () => {
    const played = after([7, sound('plant', null)]);
    const near = sound('plant', null, { ...HERE, x: HERE.x + 0.1 });
    const other = sound('plant', null, { ...HERE, x: HERE.x + 3 });

    expect(tellPlayed(played, { seat: 0, ack: 7, events: [other, near] }).events).toEqual([other]);
  });

  it('never plays her own loops from the server, and leaves the rest alone', () => {
    const events = [hum(true), hum(true, 1)];

    expect(tellPlayed(NOTHING_PLAYED, { seat: 0, ack: null, events }).events).toEqual([
      hum(true, 1),
    ]);
  });
});

describe('playAhead', () => {
  it('plays all an input caused, and keeps a note of all but the loops', () => {
    const events = [sound('laserOn'), hum(true)];

    expect(playAhead(NOTHING_PLAYED, { seq: 3, events })).toEqual({
      played: [{ seq: 3, event: events[0] }],
      events,
    });
  });

  it('plays a charge arming once, though a state sets it back and it arms again', () => {
    const armed = sound('plantArmed', null);
    const played = after([7, armed]);

    expect(playAhead(played, { seq: 40, events: [armed] }).events).toEqual([]);
    expect(playAhead(played, { seq: 200, events: [armed] }).events).toEqual([armed]);
  });
});
