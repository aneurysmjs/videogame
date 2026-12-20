import { describe, expect, it } from 'vitest';
import { BACKBLAST } from '@/modules/game/lib/backblast';
import {
  BACKBLAST_LOOK,
  backblastLook,
  type BackblastLookParams,
} from '@/modules/game/lib/backblastLook';
import { dot, length, sub } from '@/modules/game/lib/vec3';

/** A backblast out of a tube 1.5 m up, going back along +z, 4 m and 60° wide, over the floor. */
const BLAST: BackblastLookParams = {
  id: 3,
  age: 0,
  from: { x: 1, y: 1.5, z: 2 },
  way: { x: 0, y: 0, z: 1 },
  reach: 4,
  angle: 60,
  ground: 0,
};

function at(age: number, params: Partial<BackblastLookParams> = {}) {
  return backblastLook({ ...BLAST, age, ...params });
}

/** How far from where it comes out its puffs are drawn, on average. */
function spread(age: number): number {
  const { puffs } = at(age);

  return puffs.reduce((sum, puff) => sum + length(sub(puff.at, BLAST.from)), 0) / puffs.length;
}

describe('backblastLook', () => {
  it('flashes at the back of the tube as it goes off, and only a moment', () => {
    expect(at(0).flash).toMatchObject({ opacity: 1, heat: 1 });
    expect(at(0).flash?.at.z).toBeGreaterThan(BLAST.from.z);
    expect(at(BACKBLAST_LOOK.flash.lasts).flash).toBeNull();
  });

  it('throws its puffs back along the tube, within its cone, as far as it reaches', () => {
    const { puffs } = at(0.3);

    expect(puffs).toHaveLength(BACKBLAST_LOOK.count);
    for (const { at: puff } of puffs) {
      const off = sub(puff, BLAST.from);
      const flat = { ...off, y: 0 };
      expect(dot(flat, BLAST.way)).toBeGreaterThan(0);
      expect(dot(flat, BLAST.way)).toBeGreaterThanOrEqual(length(flat) * Math.cos(Math.PI / 6));
      expect(length(off)).toBeLessThanOrEqual(BLAST.reach * (1 + BACKBLAST_LOOK.rise));
    }
  });

  it('spreads out fast, then lingers, and is fire as it leaves, smoke after', () => {
    expect(spread(0.05)).toBeLessThan(spread(0.3));
    expect(spread(0.3) / spread(0.6)).toBeGreaterThan(0.8);
    expect(Math.max(...at(0.05).puffs.map((puff) => puff.heat))).toBeGreaterThan(0.5);
    expect(at(0.5).puffs.every((puff) => puff.heat === 0)).toBe(true);
  });

  it('thins out, and has faded by the time its backblast is let go', () => {
    const solid = (age: number) => Math.max(...at(age).puffs.map((puff) => puff.opacity));

    expect(solid(0.9)).toBeLessThan(solid(0.2));
    expect(at(BACKBLAST.shown).puffs).toEqual([]);
  });

  it('is the same for the same backblast at the same age, and another for another', () => {
    expect(at(0.4)).toEqual(at(0.4));
    expect(at(0.4, { id: 4 }).puffs).not.toEqual(at(0.4).puffs);
  });

  it('draws nothing into the ground, out of a tube pointed up', () => {
    const { puffs } = at(0.4, { way: { x: 0, y: -1, z: 0 }, from: { x: 0, y: 1, z: 0 } });

    expect(puffs.length).toBeGreaterThan(0);
    expect(puffs.every((puff) => puff.at.y - puff.size / 4 >= -1e-9)).toBe(true);
  });

  it('draws nothing for a backblast that reaches nowhere', () => {
    expect(at(0.1, { reach: 0 })).toEqual({ flash: null, puffs: [] });
  });
});
