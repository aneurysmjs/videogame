import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  createFragmentView,
  type FragmentView,
  type Sliceable,
  type SolidSource,
} from '@/modules/game/engine/fragments';
import type { CutBurst } from '@/modules/game/engine/laserBeam';
import { createLaserPort } from '@/modules/game/engine/laserPort';
import { PIECE_KIND, type Pose } from '@/modules/game/lib/cuttables';
import type { Cut } from '@/modules/game/lib/laser';
import type { Vec3 } from '@/modules/game/lib/level';
import { ENEMY_CUTTABLE, ROCKET_CUTTABLE } from '@/modules/game/lib/step/cuttables';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const HERE: Pose = { position: vec(0, 0, 0), orientation: { x: 0, y: 0, z: 0, w: 1 } };
const ENEMY = { kind: ENEMY_CUTTABLE.kind, id: 4 };

/** A ball of radius 0.5 about the origin, as something to cut. */
function ball(): Sliceable {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.5, 32, 24),
    new THREE.MeshStandardMaterial(),
  );
  root.add(mesh);
  root.updateMatrixWorld(true);

  return { root, parts: [{ mesh, surfaces: [mesh.material as THREE.Material] }] };
}

/** A view that draws one thing, whichever is asked for. */
function sourceOf(solid: Sliceable | null) {
  return { solid: vi.fn<SolidSource['solid']>(() => solid) };
}

/** The laser's port over views that stand in, with the fragments' own marks. */
function port() {
  const view = createFragmentView(new THREE.Scene());
  const enemies = sourceOf(ball());
  const rockets = sourceOf(ball());
  const fragments = {
    ...view,
    solid: vi.fn<FragmentView['solid']>(() => null),
    add: vi.fn<FragmentView['add']>(),
  };
  const beam = { burst: vi.fn<(cut: CutBurst) => void>() };

  return {
    enemies,
    rockets,
    fragments,
    beam,
    laser: createLaserPort({ enemies, rockets, fragments, beam }),
  };
}

/** A stroke right across the ball's middle, level, from its left to its right. */
const ACROSS: Cut = {
  target: ENEMY,
  point: vec(1, 0, 0),
  normal: vec(0, 1, 0),
  direction: vec(0, 0, -1),
  sweep: vec(1, 0, 0),
  from: vec(-1, 0, 0),
};

describe('createLaserPort', () => {
  it('asks the view that draws each kind of thing for its solid, where the step has it', () => {
    const { enemies, rockets, fragments, laser } = port();

    expect(laser.solid(ENEMY, HERE)).toBe(enemies.solid.mock.results[0].value);
    expect(enemies.solid).toHaveBeenCalledWith(4, HERE);

    expect(laser.solid({ kind: ROCKET_CUTTABLE.kind, id: 7 }, HERE)).not.toBeNull();
    expect(rockets.solid).toHaveBeenCalledWith(7, HERE);

    // A piece that is gone, and a kind nothing draws.
    expect(laser.solid({ kind: PIECE_KIND, id: 9 }, HERE)).toBeNull();
    expect(fragments.solid).toHaveBeenCalledWith(9, HERE);
    expect(laser.solid({ kind: 'tree', id: 1 }, HERE)).toBeNull();
  });

  it("meets a solid's surface on the ray, and says where in the solid's own frame", () => {
    const { laser } = port();
    const solid = ball();
    const direction = vec(0, 0, -1);

    const hit = laser.meet({
      origin: vec(0, 0, 4),
      direction,
      near: 0,
      far: 20,
      solids: [{ target: ENEMY, solid }],
    });

    expect(hit?.target).toEqual(ENEMY);
    expect(hit?.distance).toBeCloseTo(3.5, 2);
    const contact = laser.contact(hit!, direction);
    expect(contact.target).toEqual(ENEMY);
    expect(contact.point.z).toBeCloseTo(0.5, 2);

    expect(
      laser.meet({ origin: vec(3, 0, 4), direction, near: 0, far: 20, solids: [] }),
    ).toBeNull();
  });

  it('cuts a solid through, and bursts the beam along the cut', () => {
    const { beam, laser } = port();

    const sliced = laser.slice(ball(), ACROSS);

    expect(sliced?.pieces).toHaveLength(2);
    expect(beam.burst).toHaveBeenCalledTimes(1);
    expect(beam.burst).toHaveBeenCalledWith(sliced);
  });

  it('cuts nothing of a solid the plane only grazes, and bursts nothing', () => {
    const { beam, laser } = port();
    const over: Cut = { ...ACROSS, point: vec(1, 0.499, 0), from: vec(-1, 0.499, 0) };

    expect(laser.slice(ball(), over)).toBeNull();
    expect(beam.burst).not.toHaveBeenCalled();
  });

  it("has the fragments' view draw each piece of a cut", () => {
    const { fragments, laser } = port();
    const [piece] = laser.slice(ball(), ACROSS)!.pieces;
    const at = { position: vec(0, 1, 0), orientation: HERE.orientation } as never;

    laser.addPiece(12, piece, at);

    expect(fragments.add).toHaveBeenCalledWith(12, piece, at);
  });
});
