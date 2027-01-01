import { NO_BACKBLASTS } from '@/modules/game/lib/backblast';
import { defaultTuning, type Loadout } from '@/modules/game/lib/content';
import { NO_EXPLOSIONS } from '@/modules/game/lib/explosions';
import { TEST_CONTENT } from '@/modules/game/lib/fixtures';
import { NO_GRENADES } from '@/modules/game/lib/grenades';
import { defaultCharacter, defaultLoadout } from '@/modules/game/lib/loadout';
import type { SentSeat, StateMessage } from '@/modules/game/lib/online/protocol';
import type { PlayerState } from '@/modules/game/lib/physics';
import { NO_PLANTED } from '@/modules/game/lib/planted';
import { NO_ROCKETS } from '@/modules/game/lib/rockets';
import { createMatchSetup } from '@/modules/game/lib/step/matchSetup';
import { createMatchState } from '@/modules/game/lib/step/matchState';

/** States a test makes itself, as a server sends them, on the tests' content. */

/** The tests' first character with her own loadout: who a test's seat plays. */
export const TEST_LOADOUT: Loadout = defaultLoadout(defaultCharacter(TEST_CONTENT));

const [{ before: _before, interceptions: _interceptions, ...START }] = createMatchState(
  createMatchSetup({
    content: TEST_CONTENT,
    level: 'test-level',
    tuning: defaultTuning(TEST_CONTENT),
    seed: 1,
    loadouts: [TEST_LOADOUT],
  }),
).seats;

/** A seat as a state has it, as a match starts it, with its player as `player`. */
export function testSeat(player: PlayerState, change: Partial<SentSeat> = {}): SentSeat {
  return { ...START, connected: true, ack: null, player, heading: player.facing, ...change };
}

/** The state of `tick` with `seats`, and nothing fired. */
export function testState(
  tick: number,
  seats: (SentSeat | null)[],
  change: Partial<StateMessage> = {},
): StateMessage {
  return {
    t: 'state',
    tick,
    seats,
    rockets: seats.map(() => NO_ROCKETS),
    grenades: seats.map(() => NO_GRENADES),
    planted: seats.map(() => NO_PLANTED),
    explosions: NO_EXPLOSIONS,
    backblasts: NO_BACKBLASTS,
    events: [],
    ...change,
  };
}
