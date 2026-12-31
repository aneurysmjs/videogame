import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ControlsList } from '@/modules/game/components/ControlsList';
import {
  TEST_CHARGED_RIFLE,
  TEST_GUN,
  TEST_LASER,
  TEST_LAUNCHER,
  TEST_SALVO_LAUNCHER,
  TEST_SCOPED_GUN,
  TEST_FRAG_GRENADE,
  TEST_C4,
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
const PLANT = /C4: hold/;
const DETONATE = /set off your planted/;
const THROW = /frag grenade:/;
const LASER = /laser:/;
const CHARGE = /charged shot:/;
const SCOPE = /look through the scope/;

describe('ControlsList', () => {
  it('lists her four keys, Q, and the salvo and the beam on the keys of the weapons that have them', () => {
    render(
      <ControlsList
        slots={slotsOf(TEST_GUN.id, TEST_LAUNCHER.id, TEST_SALVO_LAUNCHER.id, TEST_LASER.id)}
      />,
    );

    expect(keysOf(SWITCH)).toEqual(['1', '2', '3', '4']);
    expect(keysOf(SWAP)).toEqual(['Q']);
    expect(keysOf(SALVO)).toEqual(['3', 'Click']);
    expect(keysOf(LASER)).toEqual(['4', 'Click']);
    expect(keysOf(CHARGE)).toBeNull();
  });

  it('names the key of a grenade she throws, when she carries one', () => {
    const { rerender } = render(<ControlsList slots={slotsOf(TEST_GUN.id, TEST_LASER.id)} />);
    expect(keysOf(THROW)).toBeNull();

    rerender(
      <ControlsList
        slots={weaponSlots(
          { weapons: [TEST_GUN, TEST_FRAG_GRENADE] },
          { weapons: [TEST_GUN.id, TEST_FRAG_GRENADE.id] },
        )}
      />,
    );
    expect(keysOf(THROW)).toEqual(['2', 'Click']);
  });

  it('names the key of a charge she plants and the one that sets it off, when she carries one', () => {
    const { rerender } = render(<ControlsList slots={slotsOf(TEST_GUN.id, TEST_LAUNCHER.id)} />);
    expect(keysOf(PLANT)).toBeNull();
    expect(keysOf(DETONATE)).toBeNull();

    rerender(
      <ControlsList
        slots={weaponSlots(
          { weapons: [TEST_GUN, TEST_C4] },
          { weapons: [TEST_GUN.id, TEST_C4.id] },
        )}
      />,
    );
    expect(keysOf(PLANT)).toEqual(['2', 'Click']);
    expect(keysOf(DETONATE)).toEqual(['F']);
  });

  it('names the key of a weapon fired on a charge, when she carries one', () => {
    render(
      <ControlsList
        slots={weaponSlots(
          { weapons: [TEST_GUN, TEST_CHARGED_RIFLE] },
          {
            weapons: [TEST_GUN.id, TEST_CHARGED_RIFLE.id],
          },
        )}
      />,
    );

    expect(keysOf(CHARGE)).toEqual(['2', 'Click']);
    expect(keysOf(SALVO)).toBeNull();
  });

  it('names the keys of the weapons she looks through, with the right button', () => {
    render(
      <ControlsList
        slots={weaponSlots(
          { weapons: [TEST_SCOPED_GUN, TEST_LAUNCHER] },
          { weapons: [TEST_SCOPED_GUN.id, TEST_LAUNCHER.id] },
        )}
      />,
    );

    expect(keysOf(SCOPE)).toEqual(['1', 'Right click']);
  });

  it('has no scope row without a weapon she looks through', () => {
    render(<ControlsList slots={slotsOf(TEST_GUN.id, TEST_LASER.id)} />);

    expect(keysOf(SCOPE)).toBeNull();
  });

  it('follows a loadout of two: its keys, Q, her laser on 2, and no salvo she does not carry', () => {
    render(<ControlsList slots={slotsOf(TEST_GUN.id, TEST_LASER.id)} />);

    expect(keysOf(SWITCH)).toEqual(['1', '2']);
    expect(keysOf(SWAP)).toEqual(['Q']);
    expect(keysOf(LASER)).toEqual(['2', 'Click']);
    expect(keysOf(SALVO)).toBeNull();
  });

  it('pairs each key with what it does, as the terms of a list and their meanings', () => {
    render(<ControlsList slots={slotsOf(TEST_GUN.id, TEST_LASER.id)} />);

    expect(screen.getAllByRole('term')).toHaveLength(screen.getAllByRole('definition').length);
    expect(screen.getAllByRole('term')[0]).toHaveTextContent('WS');
    expect(screen.getAllByRole('definition')[0]).toHaveTextContent('walk forward / back');
  });

  it('has no Q with one weapon: there is no other', () => {
    render(<ControlsList slots={slotsOf(TEST_SALVO_LAUNCHER.id)} />);

    expect(keysOf(SWITCH)).toEqual(['1']);
    expect(keysOf(SWAP)).toBeNull();
    expect(keysOf(SALVO)).toEqual(['1', 'Click']);
    expect(keysOf(LASER)).toBeNull();
  });
});
