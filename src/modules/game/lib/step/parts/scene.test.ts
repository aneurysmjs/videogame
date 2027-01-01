import { describe, expect, it } from 'vitest';
import { createPlayerState } from '@/modules/game/lib/physics';
import { playerId } from '@/modules/game/lib/seats';
import { moversOf, rocketTargets } from '@/modules/game/lib/step/parts/scene';

const feet = { x: 2, y: 0, z: -3 };

describe('rocketTargets', () => {
  it('is her by her own id while she is up, and nobody of hers while she is down', () => {
    const player = createPlayerState(feet);

    expect(rocketTargets({ me: playerId(1), alive: true }, player, []).map(({ id }) => id)).toEqual(
      [playerId(1)],
    );
    expect(rocketTargets({ me: playerId(1), alive: false }, player, [])).toEqual([]);
  });
});

describe('moversOf', () => {
  it("puts any player, whatever her seat, in the players' layer", () => {
    const [mover] = moversOf({ me: playerId(1), alive: true }, createPlayerState(feet), []);

    expect(mover).toMatchObject({ id: playerId(1), layer: 'player' });
  });
});
