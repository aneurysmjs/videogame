import { describe, expect, it } from 'vitest';
import { INITIAL_HUD, reportHealth } from '@/modules/game/lib/hud';

describe('reportHealth', () => {
  it('counts a drop in health as a hit', () => {
    const hit = reportHealth(INITIAL_HUD, 88);

    expect(hit).toEqual({ health: 88, hits: 1 });
    expect(reportHealth(hit, 76).hits).toBe(2);
  });

  it('does not count healing or coming back as a hit', () => {
    const healed = reportHealth({ health: 40, hits: 3 }, 41);

    expect(healed).toEqual({ health: 41, hits: 3 });
  });

  it('keeps the same state for the same health', () => {
    expect(reportHealth(INITIAL_HUD, INITIAL_HUD.health)).toBe(INITIAL_HUD);
  });
});
