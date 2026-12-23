import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ControlsHint } from '@/modules/game/components/ControlsHint';
import {
  TEST_CHARGED_RIFLE,
  TEST_GUN,
  TEST_LASER,
  TEST_LAUNCHER,
  TEST_SALVO_LAUNCHER,
} from '@/modules/game/lib/fixtures';
import { weaponSlots } from '@/modules/game/lib/hud';

/** Her gun, launcher, grenade launcher with a salvo, and laser. */
const WEAPONS = { weapons: [TEST_GUN, TEST_LAUNCHER, TEST_SALVO_LAUNCHER, TEST_LASER] };
const slotsOf = (...weapons: string[]) => weaponSlots(WEAPONS, { weapons });

/** The keys shown before the row that says `text`, or `null` with no such row. */
function keysOf(text: RegExp): string[] | null {
  const row = screen.queryByText(text)?.parentElement;

  return row ? [...row.querySelectorAll('kbd')].map((key) => key.textContent) : null;
}

const SWITCH = /weapon on that key/;
const SWAP = /your other weapon/;
const SALVO = /grenade launcher:/;
const LASER = /laser:/;
const CHARGE = /charged shot:/;

describe('ControlsHint', () => {
  it('lists her four keys, Q, and the salvo and the beam on the keys of the weapons that have them', () => {
    render(
      <ControlsHint
        playing
        slots={slotsOf(TEST_GUN.id, TEST_LAUNCHER.id, TEST_SALVO_LAUNCHER.id, TEST_LASER.id)}
        onPlay={() => {}}
      />,
    );

    expect(keysOf(SWITCH)).toEqual(['1', '2', '3', '4']);
    expect(keysOf(SWAP)).toEqual(['Q']);
    expect(keysOf(SALVO)).toEqual(['3', 'Click']);
    expect(keysOf(LASER)).toEqual(['4', 'Click']);
    expect(keysOf(CHARGE)).toBeNull();
  });

  it('names the key of a weapon fired on a charge, when she carries one', () => {
    render(
      <ControlsHint
        playing
        slots={weaponSlots(
          { weapons: [TEST_GUN, TEST_CHARGED_RIFLE] },
          {
            weapons: [TEST_GUN.id, TEST_CHARGED_RIFLE.id],
          },
        )}
        onPlay={() => {}}
      />,
    );

    expect(keysOf(CHARGE)).toEqual(['2', 'Click']);
    expect(keysOf(SALVO)).toBeNull();
  });

  it('follows a loadout of two: its keys, Q, her laser on 2, and no salvo she does not carry', () => {
    render(<ControlsHint playing slots={slotsOf(TEST_GUN.id, TEST_LASER.id)} onPlay={() => {}} />);

    expect(keysOf(SWITCH)).toEqual(['1', '2']);
    expect(keysOf(SWAP)).toEqual(['Q']);
    expect(keysOf(LASER)).toEqual(['2', 'Click']);
    expect(keysOf(SALVO)).toBeNull();
  });

  it('has no Q with one weapon: there is no other', () => {
    render(<ControlsHint playing slots={slotsOf(TEST_SALVO_LAUNCHER.id)} onPlay={() => {}} />);

    expect(keysOf(SWITCH)).toEqual(['1']);
    expect(keysOf(SWAP)).toBeNull();
    expect(keysOf(SALVO)).toEqual(['1', 'Click']);
    expect(keysOf(LASER)).toBeNull();
  });
});
