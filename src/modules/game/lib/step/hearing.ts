import { hear, hearFrom, type Listener, type NamedSounds, quieter } from '@/modules/game/lib/sound';
import type { GameEvent } from '@/modules/game/lib/step/events';
import type { MatchEvent, SeatEvent } from '@/modules/game/lib/step/matchEvents';

/**
 * A match's events as one player hears and plays them (`hearMatch`), after the step: the step
 * says whose each is and where it happened (`MatchEvent`), and this hears them for one listener.
 * The match's step never imports it, so what it computes is the same for every seat.
 */

export interface HearMatchParams {
  /** Whose ears: her own sounds she hears at them, and her own events are hers to play. */
  seat: number;
  /** Where she hears from, as the step began, and the camera's yaw, once the keys have turned it. */
  listener: Listener;
  /** Each named sound's own volume (`content.sounds.named`). */
  sounds: NamedSounds;
}

/** One of her own events, without the seat it was tagged with: as she plays it. */
function played({ seat: _seat, ...event }: SeatEvent): GameEvent {
  return event as GameEvent;
}

/**
 * What the player in `seat` hears and plays of `events`, in their order:
 *
 * - **a named sound**: her own at her ears (full volume, in the middle), anyone else's and the
 *   world's from where it was made, then at its loudness (`quieter`); one out of earshot is none;
 * - **an enemy's recording**: from where it was made, none out of earshot;
 * - **the world's events** (an enemy's muzzle, the score, a blast): every seat's;
 * - **a player's own events**: hers alone, another seat's are not hers to play.
 *
 * A match of one heard from her seat gives the events a single-player step has always given.
 */
export function hearMatch(
  events: readonly MatchEvent[],
  { seat, listener, sounds }: HearMatchParams,
): GameEvent[] {
  const ears = { listener, sounds };
  const heard: GameEvent[] = [];
  for (const event of events) {
    switch (event.kind) {
      case 'sound': {
        const at = event.seat === seat ? null : event.at;
        const cue = quieter(hear(event.name, at, ears), event.loudness);
        if (cue) {
          heard.push({ kind: 'sound', cue });
        }
        break;
      }
      case 'file': {
        const fileHeard = hearFrom(event.volume, event.at, listener);
        if (fileHeard) {
          heard.push({ kind: 'file', file: event.file, heard: fileHeard });
        }
        break;
      }
      case 'enemyFired':
      case 'enemiesDown':
      case 'exploded':
        heard.push(event);
        break;
      case 'playerHit':
      case 'playerDown':
        // Nothing is played of them yet.
        break;
      default:
        if (event.seat === seat) {
          heard.push(played(event));
        }
    }
  }

  return heard;
}
