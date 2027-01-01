import type { LaserPort } from '@/modules/game/lib/cuttables';
import type { CutPiece } from '@/modules/game/lib/fragments';

/**
 * A laser port that cuts nothing (`LaserPort`): for a match no engine draws, as a server's. What the
 * beam cuts is meshes, and there are none: nothing is a solid, so the beam goes to the first block or
 * the floor, and shows there.
 */
export const NO_LASER_PORT: LaserPort<never, CutPiece> = Object.freeze({
  solid: () => null,
  meet: () => null,
  contact(): never {
    throw new Error('Nothing to cut: no beam meets a solid of this port.');
  },
  slice: () => null,
  addPiece: () => undefined,
});
