import type { FollowCamera, Sight } from '@/modules/game/engine/followCamera';
import type { MouseLook } from '@/modules/game/engine/mouseLook';
import type { DrawScopeParams, ScopeColours } from '@/modules/game/engine/scope';
import { inHand } from '@/modules/game/lib/inventory';
import { tiltWithin } from '@/modules/game/lib/mouse';
import { wrapAngle } from '@/modules/game/lib/orbit';
import {
  lensAt,
  moveProgress,
  type OrbitTurn,
  raisedAt,
  type ScopeTuning,
  scopedAimSpeed,
  scopeShare,
  sightPivot,
  turnToward,
  zoomAt,
  zoomedFieldOfView,
} from '@/modules/game/lib/scope';
import { crosshairPoint, scopeOf } from '@/modules/game/lib/step/readouts';
import type { GameSetup } from '@/modules/game/lib/step/setup';
import type { GameState } from '@/modules/game/lib/step/state';

/** The scope she looks through, or last looked through while it goes back down. */
interface Sighted {
  /** Its tuning: each weapon's is an object of its own, so a new one means a new weapon or retune. */
  scope: ScopeTuning;
  /** Metres to her right that weapon is held: her eye at the scope is over it. */
  side: number;
  /** Its colours: its rear, under the eyepiece, is drawn in them. */
  colours: ScopeColours;
}

/**
 * The turn that keeps what the crosshair was on under it while the scope moves: all of it, where
 * the scope was raised as it began to move and where it is going, and how much of it is done.
 */
interface ScopeTurn {
  turn: OrbitTurn;
  from: number;
  to: number;
  done: number;
}

/** What the scope is drawn in before she has looked through one: nothing is, then. */
const NO_COLOURS: ScopeColours = { body: '#000000', accent: '#000000' };

export interface ScopeControlParams {
  mouse: MouseLook;
  follow: FollowCamera;
}

export interface RaiseParams {
  setup: GameSetup;
  state: GameState;
  /** Real seconds since the last frame. */
  real: number;
}

/** Her scope as she raises it and puts it down. */
export interface ScopeControl {
  /**
   * Bring her scope up a frame, or put it down: up while the right button is held with a weapon
   * she can look through in her hands (`scopeOf`), down otherwise.
   */
  raise(params: RaiseParams): void;
  /** How much slower than her weapon's own speed the mouse aims: 1 with none up. */
  aimSpeed(): number;
  /** The angle the view is seen at through it, of the camera's `fieldOfView`. */
  fieldOfView(fieldOfView: number): number;
  /** Whether she sees through its lens by now. */
  through(): boolean;
  /** What it is drawn from (`ScopeView.draw`). */
  drawn(): Pick<DrawScopeParams, 'share' | 'zoom' | 'colours'>;
}

/**
 * Her scope, on real time, as the camera answers. Only seen: the camera comes to her eye, the
 * mouse slows with the zoom, and nothing of the rules hears of it.
 */
export function createScopeControl({ mouse, follow }: ScopeControlParams): ScopeControl {
  /**
   * How far up it is (`lib/scope.ts`), the one she looks through (kept while it goes back down),
   * and where the camera is told it is.
   */
  let up = 0;
  let sighted: Sighted | null = null;
  const sight: Sight = { share: 0, side: 0 };
  /** Whether she looked through it at the last frame, and the turn of the move since. */
  let wasWanted = false;
  let turning: ScopeTurn | null = null;

  /**
   * The turn of the scope's move that has just begun (up to her eye with `raised`, else down):
   * what the crosshair is on now, under it again from where the move ends.
   */
  function turnOfMove({ setup, state }: RaiseParams, side: number, raised: boolean): ScopeTurn {
    const orbit = mouse.orbit();
    const point = crosshairPoint(setup, state, follow.aimRay());
    const pivot = sightPivot({
      feet: state.player.position,
      yaw: orbit.yaw,
      lens: follow.lens(),
      side,
      share: raised ? 1 : 0,
    });

    return {
      turn: turnToward({ point, pivot, orbit }),
      from: raisedAt(up),
      to: raised ? 1 : 0,
      done: 0,
    };
  }

  /** Turn the camera as far as the scope has moved this frame: `null` once the move is over. */
  function turnOn(move: ScopeTurn): ScopeTurn | null {
    const progress = moveProgress(move.from, move.to, raisedAt(up));
    const part = progress - move.done;

    if (part > 0) {
      const orbit = mouse.orbit();
      mouse.setOrbit({
        ...orbit,
        yaw: wrapAngle(orbit.yaw + move.turn.yaw * part),
        pitch: tiltWithin(orbit.pitch + move.turn.pitch * part, follow.lens()),
      });
    }

    return progress >= 1 ? null : { ...move, done: progress };
  }

  return {
    raise(params) {
      const { setup, state, real } = params;
      const scope = scopeOf(setup, state);
      const wanted = scope !== null && mouse.scoping();

      if (wanted && sighted?.scope !== scope) {
        const { hold, weapon } = inHand(setup.carried, state.armed);
        sighted = {
          scope,
          side: hold.side,
          colours: { body: weapon.look.body, accent: weapon.look.accent },
        };
      }
      if (wanted !== wasWanted) {
        wasWanted = wanted;
        turning = sighted ? turnOfMove(params, sighted.side, wanted) : null;
      }
      up = sighted ? scopeShare(up, { wanted, real, time: sighted.scope.time }) : 0;
      if (turning) {
        turning = turnOn(turning);
      }
      sight.share = up;
      sight.side = sighted?.side ?? 0;
      follow.setSight(sight);
    },

    aimSpeed: () => (sighted ? scopedAimSpeed(sighted.scope.zoom, up) : 1),
    fieldOfView: (fieldOfView) =>
      zoomedFieldOfView(fieldOfView, sighted ? zoomAt(sighted.scope.zoom, up) : 1),
    through: () => lensAt(up) >= 0.5,
    drawn: () => ({
      share: up,
      zoom: sighted?.scope.zoom ?? 1,
      colours: sighted?.colours ?? NO_COLOURS,
    }),
  };
}
