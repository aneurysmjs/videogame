import { describe, expect, it } from 'vitest';
import { PORTRAIT_HEIGHT, PORTRAIT_WIDTH, portraitView } from '@/modules/studio/lib/portrait';

interface Frame {
  top: number;
  bottom: number;
  width: number;
}

/** What the camera sees at the point it looks at: the frame's top, bottom and width. */
function frameOf(height: number): Frame {
  const { eye, target, fov } = portraitView(height);
  const distance = Math.hypot(eye.x - target.x, eye.y - target.y, eye.z - target.z);
  const half = distance * Math.tan(((fov / 2) * Math.PI) / 180);

  return {
    top: target.y + half,
    bottom: target.y - half,
    width: 2 * half * (PORTRAIT_WIDTH / PORTRAIT_HEIGHT),
  };
}

describe('portraitView', () => {
  it('is tall: two wide to three high', () => {
    expect(PORTRAIT_WIDTH / PORTRAIT_HEIGHT).toBeCloseTo(2 / 3);
  });

  // Alice is drawn 1.8 m tall, Moltar 1.6 m.
  it.each([1.8, 1.6])(
    'frames a character %s m tall whole, from under his feet to over his head',
    (height) => {
      const { top, bottom, width } = frameOf(height);

      expect(top).toBeGreaterThan(height);
      expect(top).toBeLessThan(height * 1.1);
      expect(bottom).toBeLessThan(0);
      expect(bottom).toBeGreaterThan(-height * 0.06);
      // Room beside him for his arms and the weapon across his body.
      expect(width).toBeGreaterThan(height * 0.7);
    },
  );

  it.each([1.8, 1.6])(
    'looks at a character %s m tall level, three-quarter from his front, on his weapon’s side',
    (height) => {
      const { eye, target } = portraitView(height);

      expect(eye.y).toBe(target.y);
      // In front (+z), turned to his right (-x), where he holds his weapon.
      expect(eye.z).toBeGreaterThan(0);
      expect((Math.atan2(eye.x, eye.z) * 180) / Math.PI).toBeCloseTo(-30);
    },
  );

  it('frames everyone alike: a shorter character is framed the same, from nearer', () => {
    const alice = portraitView(1.8);
    const moltar = portraitView(1.6);
    const scale = 1.6 / 1.8;

    expect(moltar.fov).toBe(alice.fov);
    expect(moltar.eye.x).toBeCloseTo(alice.eye.x * scale);
    expect(moltar.eye.y).toBeCloseTo(alice.eye.y * scale);
    expect(moltar.eye.z).toBeCloseTo(alice.eye.z * scale);
    expect(moltar.target.y).toBeCloseTo(alice.target.y * scale);
  });
});
