import { act, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createLatest } from '@/lib/createLatest';
import { WeaponBar } from '@/modules/game/components/WeaponBar';
import { TEST_CONTENT } from '@/modules/game/lib/fixtures';
import { INITIAL_WEAPON_HUD, type WeaponHud, weaponSlots } from '@/modules/game/lib/hud';

const SLOTS = weaponSlots(TEST_CONTENT);

describe('WeaponBar', () => {
  it('shows her weapons on their keys, the one in her hand marked, and follows a switch', () => {
    const weapon = createLatest<WeaponHud>(INITIAL_WEAPON_HUD);
    render(<WeaponBar slots={SLOTS} weapon={weapon} />);
    const [gun, launcher] = within(screen.getByRole('list', { name: 'Weapons' })).getAllByRole(
      'listitem',
    );

    expect(gun).toHaveTextContent(`1${SLOTS[0].label}`);
    expect(gun).toHaveAttribute('aria-current', 'true');
    expect(launcher).not.toHaveAttribute('aria-current');

    act(() => weapon.set({ armed: 2, ready: 1, magazines: {} }));
    expect(launcher).toHaveAttribute('aria-current', 'true');
    expect(gun).not.toHaveAttribute('aria-current');
  });

  it('shows how far her launcher has reloaded', () => {
    const weapon = createLatest<WeaponHud>({ armed: 2, ready: 0.25, magazines: {} });
    render(<WeaponBar slots={SLOTS} weapon={weapon} />);

    const reload = () =>
      screen.getByRole<HTMLProgressElement>('progressbar', { name: 'Reloading' });

    expect(reload().value).toBe(0.25);
    act(() => weapon.set({ armed: 2, ready: 1, magazines: {} }));
    expect(reload().value).toBe(1);
  });

  it('shows the rounds left in her grenade launcher, then its reload once it is empty', () => {
    const weapon = createLatest<WeaponHud>({
      armed: 3,
      ready: 1,
      magazines: { 3: { rounds: 2, of: 3, loading: null } },
    });
    render(<WeaponBar slots={SLOTS} weapon={weapon} />);
    const [gun, , lobber] = within(screen.getByRole('list', { name: 'Weapons' })).getAllByRole(
      'listitem',
    );

    expect(lobber).toHaveTextContent('2/3');
    expect(within(lobber).getByText('Rounds: 2 of 3')).toBeInTheDocument();
    expect(within(lobber).queryByRole('progressbar')).toBeNull();
    // Her gun has no magazine: no count.
    expect(within(gun).queryByText(/Rounds/)).toBeNull();

    act(() =>
      weapon.set({ armed: 3, ready: 1, magazines: { 3: { rounds: 0, of: 3, loading: 0.4 } } }),
    );
    expect(lobber).toHaveTextContent('0/3');
    expect(
      within(lobber).getByRole<HTMLProgressElement>('progressbar', { name: 'Reloading' }).value,
    ).toBe(0.4);

    act(() =>
      weapon.set({ armed: 3, ready: 1, magazines: { 3: { rounds: 3, of: 3, loading: null } } }),
    );
    expect(lobber).toHaveTextContent('3/3');
    expect(within(lobber).queryByRole('progressbar')).toBeNull();
  });

  it('shows nothing with only one weapon: there is nothing to switch to', () => {
    const { container } = render(
      <WeaponBar slots={SLOTS.slice(0, 1)} weapon={createLatest(INITIAL_WEAPON_HUD)} />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
