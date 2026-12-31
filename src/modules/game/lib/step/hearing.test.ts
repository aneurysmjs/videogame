import { describe, expect, it } from 'vitest';
import { TEST_CONTENT } from '@/modules/game/lib/fixtures';
import { hear, hearFrom, type Listener, quieter, SOUND } from '@/modules/game/lib/sound';
import { hearMatch } from '@/modules/game/lib/step/hearing';
import type { MatchEvent } from '@/modules/game/lib/step/matchEvents';

const sounds = TEST_CONTENT.sounds.named;
const listener: Listener = { position: { x: 0, y: 0, z: 0 }, yaw: 0 };
const ears = { listener, sounds };
/** Where the other player stood: off to one side, well within earshot. */
const there = { x: 6, y: 0, z: 2 };
/** Past earshot. */
const far = { x: SOUND.earshot + 1, y: 0, z: 0 };

describe('hearMatch', () => {
  it('hears her own sound at her ears, and the same sound of another seat from where she was', () => {
    const jumps: MatchEvent[] = [
      { kind: 'sound', name: 'jump', at: there, seat: 0, loudness: 1 },
      { kind: 'sound', name: 'jump', at: there, seat: 1, loudness: 1 },
    ];

    expect(hearMatch(jumps, { seat: 0, listener, sounds })).toEqual([
      { kind: 'sound', cue: hear('jump', null, ears) },
      { kind: 'sound', cue: hear('jump', there, ears) },
    ]);
    expect(hear('jump', there, ears)).not.toEqual(hear('jump', null, ears));
  });

  it("hears the world's sounds from where they were made, at their loudness, and none out of earshot", () => {
    const made: MatchEvent[] = [
      { kind: 'sound', name: 'clank', at: there, seat: null, loudness: 0.25 },
      { kind: 'sound', name: 'explosion', at: far, seat: null, loudness: 1 },
    ];

    expect(hearMatch(made, { seat: 0, listener, sounds })).toEqual([
      { kind: 'sound', cue: quieter(hear('clank', there, ears), 0.25) },
    ]);
  });

  it("hears an enemy's recording from where it was made, and none out of earshot", () => {
    const made: MatchEvent[] = [
      { kind: 'file', file: 'near.wav', volume: 0.5, at: there },
      { kind: 'file', file: 'far.wav', volume: 0.5, at: far },
    ];

    expect(hearMatch(made, { seat: 0, listener, sounds })).toEqual([
      { kind: 'file', file: 'near.wav', heard: hearFrom(0.5, there, listener) },
    ]);
  });

  it("plays her own events without their seat, every seat's world events, and no one else's own", () => {
    const made: MatchEvent[] = [
      { kind: 'health', health: 80, seat: 1 },
      { kind: 'enemyFired', id: 3 },
      { kind: 'health', health: 90, seat: 0 },
      { kind: 'exploded', at: there, radius: 3.5, weapon: 'rocket-launcher' },
      { kind: 'respawned', seat: 1 },
      { kind: 'enemiesDown', total: 2 },
    ];

    expect(hearMatch(made, { seat: 0, listener, sounds })).toEqual([
      { kind: 'enemyFired', id: 3 },
      { kind: 'health', health: 90 },
      { kind: 'exploded', at: there, radius: 3.5, weapon: 'rocket-launcher' },
      { kind: 'enemiesDown', total: 2 },
    ]);
    expect(hearMatch(made, { seat: 1, listener, sounds })).toEqual([
      { kind: 'health', health: 80 },
      { kind: 'enemyFired', id: 3 },
      { kind: 'exploded', at: there, radius: 3.5, weapon: 'rocket-launcher' },
      { kind: 'respawned' },
      { kind: 'enemiesDown', total: 2 },
    ]);
  });
});
