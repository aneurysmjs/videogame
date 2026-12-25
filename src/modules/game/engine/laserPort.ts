import { contactOf, createBeamMeet } from '@/modules/game/engine/beamMeet';
import {
  type FragmentView,
  type Sliceable,
  sliceSolid,
  type SolidPiece,
  type SolidSource,
} from '@/modules/game/engine/fragments';
import type { LaserBeamView } from '@/modules/game/engine/laserBeam';
import { type LaserPort, PIECE_KIND } from '@/modules/game/lib/cuttables';
import { facesCut } from '@/modules/game/lib/laser';
import { ENEMY_CUTTABLE, ROCKET_CUTTABLE } from '@/modules/game/lib/step/cuttables';

/** The views the laser works on: what draws each kind of thing it cuts, and its own beam. */
export interface LaserPortParams {
  enemies: SolidSource;
  rockets: SolidSource;
  /** The pieces of what it has cut up: cut again, and where a new piece is drawn. */
  fragments: FragmentView;
  /** Its beam: a cut made bursts along its edge. */
  beam: Pick<LaserBeamView, 'burst'>;
}

/**
 * The laser's work on the meshes on screen (`LaserPort`, `lib/cuttables.ts`): what the step asks
 * of the engine to cut what is drawn. Each kind of thing the laser cuts is a solid of the view
 * that draws it, put where the step has it; the rules' rays meet those meshes apart from drawing
 * the beam (`createBeamMeet`); and a cut is `sliceSolid`'s, the pieces drawn by the fragments'
 * view. The step hands the solids back and never sees a mesh.
 */
export function createLaserPort({
  enemies,
  rockets,
  fragments,
  beam,
}: LaserPortParams): LaserPort<Sliceable, SolidPiece> {
  /** What draws each kind of thing the laser cuts: its solid, put where the step has it. */
  const sources: Record<string, SolidSource> = {
    [ENEMY_CUTTABLE.kind]: enemies,
    [ROCKET_CUTTABLE.kind]: rockets,
    [PIECE_KIND]: fragments,
  };
  /** Where the rules' rays meet the meshes on screen: apart from drawing the beam. */
  const meeting = createBeamMeet();

  return {
    // Each kind of thing the laser cuts, by the view that draws it.
    solid: (target, at) => sources[target.kind]?.solid(target.id, at) ?? null,
    meet: (ray) => meeting.meet(ray),
    contact: (hit, direction) => contactOf(hit, direction),
    // As far as the beam went: the faces of the plane it did not go across hold together. A cut
    // made bursts along its edge.
    slice: (solid, cut) => {
      const sliced = sliceSolid(
        solid,
        { ...cut, through: (faces) => facesCut(cut, faces) },
        { marks: fragments.marks() },
      );
      if (sliced) {
        beam.burst(sliced);
      }

      return sliced;
    },
    addPiece: (id, piece, at) => fragments.add(id, piece, at),
  };
}
