import { droneKindsOf } from '@/modules/game/lib/droneKinds';
import { spreadPixels } from '@/modules/game/lib/handling';
import {
  INITIAL_WEAPON_HUD,
  sameSquadAmmo,
  sameWeaponHud,
  type SquadAmmo,
  type WeaponHud,
  weaponHud,
} from '@/modules/game/lib/hud';
import { squadAmmo } from '@/modules/game/lib/intercept';
import { switchShare } from '@/modules/game/lib/inventory';
import { keptFor } from '@/modules/game/lib/kept';
import {
  aimAreaOf,
  chargeOf,
  herHeats,
  herMagazines,
  herPlanted,
  launcherWait,
  spreadOf,
} from '@/modules/game/lib/step/readouts';
import type { GameSetup } from '@/modules/game/lib/step/setup';
import type { GameState } from '@/modules/game/lib/step/state';

/**
 * What the page's HUD is told of her weapons, her aim and her drones' interceptors (`GameEvents`
 * has them, with the rest). Called from the game loop: keep them cheap.
 */
export interface HudEvents {
  /**
   * Which of her weapons is in her hand (1 or 2) and how far her launcher has reloaded, when
   * either changes. A new game starts as `INITIAL_WEAPON_HUD`, and says nothing of it.
   */
  onWeapon?(weapon: WeaponHud): void;
  /**
   * How far from the middle of the view the next shot of the weapon in her hand may land, in
   * pixels (its spread, `spreadOf`: what the crosshair opens to), when that changes by half a
   * pixel. 0 for a weapon that does not spread; a new game starts at 0, and says nothing of it.
   */
  onSpread?(pixels: number): void;
  /**
   * How full the charge of the weapon in her hand is, 0 to 1 (`chargeOf`: what the charge
   * indicator shows), when that changes by a hundredth: 1 in the step it fires, 0 once it has
   * fired, been let go of or dropped. A new game starts at 0, and says nothing of it.
   */
  onCharge?(share: number): void;
  /**
   * How far from the middle of the view the aim area of the weapon in her hand reaches, in pixels
   * of the view as tall as it is drawn (`aimAreaOf`: where a charge locks onto an enemy, the circle
   * round the crosshair), when that changes by half a pixel. 0 for a weapon with none. Said on a
   * new game's first frame.
   */
  onAimArea?(pixels: number): void;
  /**
   * What her drones' interceptors have left, by kind, of all they hold (`squadAmmo`: what the HUD
   * shows of them), when a count changes: a stop, one coming back, a squad or a tuning that is
   * another. `null` for a kind none of her drones has. Said on a new game's first frame.
   */
  onInterceptors?(ammo: SquadAmmo): void;
  /**
   * Whether she looks through a scope now: its lens is half shown or more (`lib/scope.ts`), and
   * the crosshair gives way to the scope's red dot. Said when that changes; a new game starts not
   * looking through one, and says nothing of it.
   */
  onScoped?(scoped: boolean): void;
}

/** The game as a frame finds it, and the view its angles are turned into pixels of. */
export interface HudMoment {
  setup: GameSetup;
  state: GameState;
  /**
   * Degrees the camera sees, top to bottom; through a scope, what the view would see zoomed as its
   * lens is (`zoomedFieldOfView`), so the circle round the crosshair and the spread are as wide in
   * the lens as what they mark.
   */
  fieldOfView: number;
  /** How tall the view is drawn, in CSS pixels. */
  height: number;
  /** She looks through a scope (`onScoped`). */
  scoped: boolean;
}

export interface HudReports {
  /**
   * Her launcher fired, and is ready in `seconds` (the step's `reloading`): what its reload is
   * shown against from now.
   */
  reloading(seconds: number): void;
  /** Tell the page what has changed of what its HUD shows, with the game as it is now. */
  report(moment: HudMoment): void;
}

/**
 * What the HUD shows of her weapons, her spread, her charge, her aim area, her drones'
 * interceptors and whether she looks through a scope, read off the state once a frame and said only when it changes (`lib/hud.ts`: a
 * report a step of a reload, not one a frame). It holds what was last said of each; what each is,
 * is the rules' (`lib/step/readouts.ts`, `lib/intercept.ts`).
 */
export function createHudReports(events: HudEvents): HudReports {
  /** Seconds her launcher waited from its last rocket, and her weapons as last reported. */
  let cooldown = 0;
  let weaponShown: WeaponHud = INITIAL_WEAPON_HUD;
  /** Pixels the crosshair was last told to open to (`onSpread`). */
  let spreadShown = 0;
  /** How full her charge was last said to be (`onCharge`), to the hundredth. */
  let chargeShown = 0;
  /** Pixels the aim area was last said to reach (`onAimArea`); none yet, so said at once. */
  let aimAreaShown = -1;
  /** Her drones' interceptors' ammo as last said (`onInterceptors`); none yet, so said at once. */
  let interceptorsShown: SquadAmmo | null = null;
  /** Whether she was last said to look through a scope (`onScoped`). */
  let scopedShown = false;
  /** The types of drone as the rules take them: made again only when the setup is another. */
  const droneKindsAt = keptFor(droneKindsOf);

  /** Report her weapons when what the HUD shows of them changes. */
  function reportWeapon({ setup, state }: HudMoment) {
    const now = weaponHud({
      armed: state.armed,
      reload: launcherWait(setup, state),
      cooldown,
      magazines: herMagazines(setup, state),
      heats: herHeats(setup, state),
      planted: herPlanted(setup, state),
      switching: switchShare(state),
    });

    if (!sameWeaponHud(now, weaponShown)) {
      weaponShown = now;
      events.onWeapon?.(now);
    }
  }

  /**
   * How far from the middle of the view a cone of `degrees` round the aim reaches, in pixels of the
   * view as tall as it is drawn, to the nearest half pixel: as wide on the screen at any distance.
   */
  function pixelsOf(degrees: number, { fieldOfView, height }: HudMoment): number {
    return Math.round(2 * spreadPixels({ cone: degrees, fieldOfView, height })) / 2;
  }

  /**
   * Report how far the crosshair opens (her weapon's spread) and how far its aim area reaches,
   * each in pixels when that changes.
   */
  function reportAim(moment: HudMoment) {
    const pixels = pixelsOf(spreadOf(moment.setup, moment.state), moment);
    const area = pixelsOf(aimAreaOf(moment.setup, moment.state), moment);

    if (pixels !== spreadShown) {
      spreadShown = pixels;
      events.onSpread?.(pixels);
    }
    if (area !== aimAreaShown) {
      aimAreaShown = area;
      events.onAimArea?.(area);
    }
  }

  /** Report how full her charge is, to the hundredth, when that changes. */
  function reportCharge({ state }: HudMoment) {
    const share = Math.round(chargeOf(state) * 100) / 100;

    if (share !== chargeShown) {
      chargeShown = share;
      events.onCharge?.(share);
    }
  }

  /** Report what her drones' interceptors have left, when a count changes. */
  function reportInterceptors({ setup, state }: HudMoment) {
    const now = squadAmmo(state.drones, droneKindsAt(setup));

    if (interceptorsShown === null || !sameSquadAmmo(now, interceptorsShown)) {
      interceptorsShown = now;
      events.onInterceptors?.(now);
    }
  }

  return {
    reloading(seconds) {
      cooldown = seconds;
    },

    report(moment) {
      reportWeapon(moment);
      reportAim(moment);
      reportCharge(moment);
      reportInterceptors(moment);
      if (moment.scoped !== scopedShown) {
        scopedShown = moment.scoped;
        events.onScoped?.(scopedShown);
      }
    },
  };
}
