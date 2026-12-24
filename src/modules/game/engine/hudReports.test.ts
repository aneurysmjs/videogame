import { describe, expect, it, vi } from 'vitest';
import { createHudReports, type HudMoment } from '@/modules/game/engine/hudReports';
import type { Content, WeaponDefinition } from '@/modules/game/lib/content';
import {
  TEST_CHARGE,
  TEST_CHARGED_RIFLE,
  TEST_CONTENT,
  TEST_GUN,
  TEST_HANDLING,
  TEST_HANDLING_GUN,
  TEST_LAUNCHER,
  TEST_TUNING,
} from '@/modules/game/lib/fixtures';
import { createGameState, gameSetup, type GameState } from '@/modules/game/lib/game';
import { spreadPixels } from '@/modules/game/lib/handling';
import { INITIAL_WEAPON_HUD, type WeaponHud } from '@/modules/game/lib/hud';
import type { Tuning } from '@/modules/game/lib/tuning';
import { READY_WEAPON } from '@/modules/game/lib/weaponState';

/** The view angles are turned into pixels of. */
type View = Pick<HudMoment, 'fieldOfView' | 'height'>;

/** 60° top to bottom, 720 px tall. */
const VIEW: View = { fieldOfView: 60, height: 720 };

/** Pixels from the middle of `view` to the edge of a cone of `degrees`, to the half pixel. */
const pixels = (degrees: number, view: View = VIEW) =>
  Math.round(2 * spreadPixels({ cone: degrees, ...view })) / 2;

/** The fixtures with `weapon` on her key 1 and her gun on 2, and no drones. */
function herWith(weapon: WeaponDefinition): Content {
  const weapons = [weapon.id, TEST_GUN.id];

  return {
    ...TEST_CONTENT,
    weapons: [...TEST_CONTENT.weapons, weapon],
    characters: TEST_CONTENT.characters.map((each) => ({
      ...each,
      arsenal: weapons,
      loadout: { weapons, drones: [] },
    })),
  };
}

/** A game on the fixtures' level as it starts, and what its HUD is told. */
function started(content: Content = TEST_CONTENT, tuning: Tuning = TEST_TUNING) {
  const setup = gameSetup({ content, level: 'test-level', tuning, seed: 1 });
  const state = createGameState(setup);
  const events = {
    onWeapon: vi.fn<(weapon: WeaponHud) => void>(),
    onSpread: vi.fn<(pixels: number) => void>(),
    onCharge: vi.fn<(share: number) => void>(),
    onAimArea: vi.fn<(pixels: number) => void>(),
  };
  const hud = createHudReports(events);
  /** The game as `now` has it, in the view. */
  const moment = (now: GameState = state, view: View = VIEW): HudMoment => ({
    setup,
    state: now,
    ...view,
  });

  return { setup, state, events, hud, moment };
}

describe('createHudReports', () => {
  it('says nothing of a game as it starts but how far its aim area reaches, once', () => {
    const { events, hud, moment } = started();

    hud.report(moment());
    hud.report(moment());

    expect(events.onWeapon).not.toHaveBeenCalled();
    expect(events.onSpread).not.toHaveBeenCalled();
    expect(events.onCharge).not.toHaveBeenCalled();
    expect(events.onAimArea.mock.calls).toEqual([[0]]);
  });

  it('says which weapon is in her hand when it changes, and not again while it stays', () => {
    const { state, events, hud, moment } = started();

    hud.report(moment({ ...state, armed: 2 }));
    hud.report(moment({ ...state, armed: 2 }));
    expect(events.onWeapon.mock.calls).toEqual([[{ ...INITIAL_WEAPON_HUD, armed: 2 }]]);

    hud.report(moment(state));
    expect(events.onWeapon).toHaveBeenLastCalledWith(INITIAL_WEAPON_HUD);
    expect(events.onWeapon).toHaveBeenCalledTimes(2);
  });

  it("shows her launcher's reload against the wait it was told of, a step of it at a time", () => {
    const { state, events, hud, moment } = started();
    /** The game with her launcher `cooldown` seconds from ready. */
    const waiting = (cooldown: number): GameState => ({
      ...state,
      weapons: { ...state.weapons, [TEST_LAUNCHER.id]: { ...READY_WEAPON, cooldown } },
    });

    // It fired, and is ready in 2 s: half of them gone, it reads half reloaded.
    hud.reloading(2);
    hud.report(moment(waiting(1)));
    expect(events.onWeapon).toHaveBeenLastCalledWith({ ...INITIAL_WEAPON_HUD, ready: 0.5 });

    // A frame on it is in the same step of its reload: nothing new to show.
    hud.report(moment(waiting(0.99)));
    expect(events.onWeapon).toHaveBeenCalledTimes(1);

    hud.report(moment(waiting(0.8)));
    expect(events.onWeapon).toHaveBeenLastCalledWith({ ...INITIAL_WEAPON_HUD, ready: 0.6 });
    hud.report(moment(waiting(0)));
    expect(events.onWeapon).toHaveBeenLastCalledWith(INITIAL_WEAPON_HUD);
    expect(events.onWeapon).toHaveBeenCalledTimes(3);
  });

  it('says how full her charge is to the hundredth, and that it is gone', () => {
    const { state, events, hud, moment } = started();
    /** The game with her weapon charged `share` of the way. */
    const charged = (share: number): GameState => ({
      ...state,
      charging: { weapon: TEST_CHARGED_RIFLE.id, share, laser: null, locked: null },
    });

    hud.report(moment(charged(0.504)));
    hud.report(moment(charged(0.5049)));
    hud.report(moment(charged(0.506)));
    hud.report(moment(charged(1)));
    hud.report(moment(state));

    expect(events.onCharge.mock.calls).toEqual([[0.5], [0.51], [1], [0]]);
  });

  it('says how far her spread opens the crosshair, in pixels of the view', () => {
    const { state, events, hud, moment } = started(herWith(TEST_HANDLING_GUN));

    hud.report(moment());
    hud.report(moment());
    expect(pixels(TEST_HANDLING.spread)).toBeGreaterThan(0);
    expect(events.onSpread.mock.calls).toEqual([[pixels(TEST_HANDLING.spread)]]);

    // Her gun, on 2, spreads none.
    hud.report(moment({ ...state, armed: 2 }));
    expect(events.onSpread).toHaveBeenLastCalledWith(0);
  });

  it('says how far her aim area reaches in pixels, and again when the view is another height', () => {
    const { id } = TEST_CHARGED_RIFLE;
    const tuning: Tuning = {
      ...TEST_TUNING,
      charges: { [id]: { duration: TEST_CHARGE.duration, aimArea: 4.5 } },
    };
    const { state, events, hud, moment } = started(herWith(TEST_CHARGED_RIFLE), tuning);
    const taller: View = { fieldOfView: 60, height: 1080 };

    hud.report(moment());
    hud.report(moment());
    expect(events.onAimArea.mock.calls).toEqual([[pixels(4.5)]]);

    // The same cone is more pixels of a taller view.
    hud.report(moment(state, taller));
    expect(events.onAimArea).toHaveBeenLastCalledWith(pixels(4.5, taller));
    expect(pixels(4.5, taller)).toBeGreaterThan(pixels(4.5));

    // Her gun, on 2, has none.
    hud.report(moment({ ...state, armed: 2 }, taller));
    expect(events.onAimArea).toHaveBeenLastCalledWith(0);
    expect(events.onAimArea).toHaveBeenCalledTimes(3);
  });

  it('does without a page that listens to none of it', () => {
    const { state, moment } = started();
    const hud = createHudReports({});

    expect(() => {
      hud.reloading(2);
      hud.report(moment({ ...state, armed: 2 }));
    }).not.toThrow();
  });
});
