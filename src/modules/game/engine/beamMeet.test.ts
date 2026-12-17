import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { type BeamSolid, contactOf, createBeamMeet } from '@/modules/game/engine/beamMeet';
import type { Vec3 } from '@/modules/game/lib/level';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** A ball of radius 0.5 as something to cut, wherever and however turned. */
function ball(id: number, at: Vec3, turn = 0): BeamSolid {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 24), new THREE.MeshBasicMaterial());
  root.add(mesh);
  root.position.set(at.x, at.y, at.z);
  root.rotation.y = turn;
  root.updateMatrixWorld(true);

  return {
    target: { kind: 'enemy', id },
    solid: { root, parts: [{ mesh, surfaces: [mesh.material as THREE.Material] }] },
  };
}

describe('createBeamMeet', () => {
  const meeting = createBeamMeet();
  const near = ball(1, vec(0, 1, -4));
  const far = ball(2, vec(0, 1, -8));
  const aside = ball(3, vec(3, 1, -4));
  const forward = vec(0, 0, -1);

  it('finds the surface of the first solid on the ray', () => {
    const hit = meeting.meet({
      origin: vec(0, 1, 0),
      direction: forward,
      near: 0,
      far: 20,
      solids: [far, aside, near],
    });

    expect(hit?.target).toEqual({ kind: 'enemy', id: 1 });
    expect(hit?.distance).toBeCloseTo(3.5, 2);
    expect(hit?.point.z).toBeCloseTo(-3.5, 2);
  });

  it('meets the actual surface, not the box round it', () => {
    // Past the ball's side, though still inside its box.
    expect(
      meeting.meet({
        origin: vec(0.45, 1.45, 0),
        direction: forward,
        near: 0,
        far: 20,
        solids: [near],
      }),
    ).toBeNull();
    expect(
      meeting.meet({
        origin: vec(0.3, 1.3, 0),
        direction: forward,
        near: 0,
        far: 20,
        solids: [near],
      })?.target.id,
    ).toBe(1);
  });

  it('looks no nearer and no further than it is told to', () => {
    expect(
      meeting.meet({
        origin: vec(0, 1, 0),
        direction: forward,
        near: 0,
        far: 3,
        solids: [near, far],
      }),
    ).toBeNull();
    expect(
      meeting.meet({
        origin: vec(0, 1, 0),
        direction: forward,
        near: 5,
        far: 20,
        solids: [near, far],
      })?.target.id,
    ).toBe(2);
    expect(
      meeting.meet({ origin: vec(0, 1, 0), direction: forward, near: 0, far: 20, solids: [] }),
    ).toBeNull();
  });
});

describe('contactOf', () => {
  it('gives the hit in the frame of the solid, wherever it stands and however it is turned', () => {
    const meeting = createBeamMeet();
    // A quarter turn: its own +x points along the world's -z.
    const turned = ball(7, vec(2, 1, -4), Math.PI / 2);
    const hit = meeting.meet({
      origin: vec(2, 1, 0),
      direction: vec(0, 0, -1),
      near: 0,
      far: 20,
      solids: [turned],
    })!;
    const contact = contactOf(hit, vec(0, 0, -1));

    expect(contact.target).toEqual({ kind: 'enemy', id: 7 });
    // Hit on the side facing the beam: in its own frame, at -x, with the beam going along +x.
    expect(contact.point.x).toBeCloseTo(-0.5, 2);
    expect(contact.point.y).toBeCloseTo(0, 2);
    expect(contact.point.z).toBeCloseTo(0, 2);
    expect(contact.direction.x).toBeCloseTo(1);
    expect(contact.direction.z).toBeCloseTo(0);
    expect(contact.up).toMatchObject({ y: 1 });
  });
});
