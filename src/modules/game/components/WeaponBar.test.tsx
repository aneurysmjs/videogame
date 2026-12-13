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

    act(() => weapon.set({ armed: 2, ready: 1 }));
    expect(launcher).toHaveAttribute('aria-current', 'true');
    expect(gun).not.toHaveAttribute('aria-current');
  });

  it('shows how far her launcher has reloaded', () => {
    const weapon = createLatest<WeaponHud>({ armed: 2, ready: 0.25 });
    render(<WeaponBar slots={SLOTS} weapon={weapon} />);

    const reload = () =>
      screen.getByRole<HTMLProgressElement>('progressbar', { name: 'Reloading' });

    expect(reload().value).toBe(0.25);
    act(() => weapon.set({ armed: 2, ready: 1 }));
    expect(reload().value).toBe(1);
  });

  it('shows nothing with only one weapon: there is nothing to switch to', () => {
    const { container } = render(
      <WeaponBar slots={SLOTS.slice(0, 1)} weapon={createLatest(INITIAL_WEAPON_HUD)} />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
