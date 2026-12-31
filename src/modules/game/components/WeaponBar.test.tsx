import { act, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createLatest } from '@/lib/createLatest';
import { WeaponBar } from '@/modules/game/components/WeaponBar';
import { TEST_CONTENT, TEST_HER_FOUR } from '@/modules/game/lib/fixtures';
import { INITIAL_WEAPON_HUD, type WeaponHud, weaponSlots } from '@/modules/game/lib/hud';

/** Her four weapons on keys 1 to 4: the bar's tests read a grenade launcher's and a laser's. */
const SLOTS = weaponSlots(TEST_CONTENT, TEST_HER_FOUR);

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

    act(() =>
      weapon.set({ armed: 2, switching: null, ready: 1, magazines: {}, heats: {}, planted: {} }),
    );
    expect(launcher).toHaveAttribute('aria-current', 'true');
    expect(gun).not.toHaveAttribute('aria-current');
  });

  it('shows how far her launcher has reloaded', () => {
    const weapon = createLatest<WeaponHud>({
      armed: 2,
      switching: null,
      ready: 0.25,
      magazines: {},
      heats: {},
      planted: {},
    });
    render(<WeaponBar slots={SLOTS} weapon={weapon} />);

    const reload = () =>
      screen.getByRole<HTMLProgressElement>('progressbar', { name: 'Reloading' });

    expect(reload().value).toBe(0.25);
    act(() =>
      weapon.set({ armed: 2, switching: null, ready: 1, magazines: {}, heats: {}, planted: {} }),
    );
    expect(reload().value).toBe(1);
  });

  it('shows the rounds left in her grenade launcher, then its reload once it is empty', () => {
    const weapon = createLatest<WeaponHud>({
      armed: 3,
      switching: null,
      ready: 1,
      magazines: { 3: { rounds: 2, of: 3, loading: null } },
      heats: {},
      planted: {},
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
      weapon.set({
        armed: 3,
        switching: null,
        ready: 1,
        magazines: { 3: { rounds: 0, of: 3, loading: 0.4 } },
        heats: {},
        planted: {},
      }),
    );
    expect(lobber).toHaveTextContent('0/3');
    expect(
      within(lobber).getByRole<HTMLProgressElement>('progressbar', { name: 'Reloading' }).value,
    ).toBe(0.4);

    act(() =>
      weapon.set({
        armed: 3,
        switching: null,
        ready: 1,
        magazines: { 3: { rounds: 3, of: 3, loading: null } },
        heats: {},
        planted: {},
      }),
    );
    expect(lobber).toHaveTextContent('3/3');
    expect(within(lobber).queryByRole('progressbar')).toBeNull();
  });

  it('counts the charges she has planted of her cap, beside its rounds, for a weapon that plants', () => {
    const hud = (count: number) => ({
      armed: 2 as const,
      switching: null,
      ready: 1,
      magazines: { 2: { rounds: 1, of: 1, spare: 2, loading: null } },
      heats: {},
      planted: { 2: { count, of: 2 } },
    });
    const weapon = createLatest<WeaponHud>(hud(0));
    render(<WeaponBar slots={SLOTS} weapon={weapon} />);
    const [gun, second] = within(screen.getByRole('list', { name: 'Weapons' })).getAllByRole(
      'listitem',
    );

    expect(within(second).getByText('0 of 2 planted')).toBeInTheDocument();
    expect(second).toHaveTextContent('1/1 +2');
    expect(within(gun).queryByText(/planted/)).toBeNull();

    act(() => weapon.set(hud(1)));
    expect(within(second).getByText('1 of 2 planted')).toBeInTheDocument();
  });

  it('shows the spares after a plus, for a weapon that runs out of them, down to none', () => {
    const holding = (spare: number): WeaponHud => ({
      ...INITIAL_WEAPON_HUD,
      armed: 3,
      magazines: { 3: { rounds: 1, of: 1, spare, loading: null } },
    });
    const weapon = createLatest(holding(3));
    render(<WeaponBar slots={SLOTS} weapon={weapon} />);
    const slot = screen.getAllByRole('listitem')[2];

    expect(slot).toHaveTextContent('1/1 +3');
    expect(within(slot).getByText('Rounds: 1 of 1. Spare: 3')).toBeInTheDocument();

    act(() => weapon.set(holding(0)));
    expect(slot).toHaveTextContent('1/1 +0');
  });

  it('marks the weapon picked faintly while it comes up, with how far the switch has gone', () => {
    const weapon = createLatest<WeaponHud>({ ...INITIAL_WEAPON_HUD, armed: 2, switching: 0.25 });
    render(<WeaponBar slots={SLOTS} weapon={weapon} />);
    const [gun, launcher] = within(screen.getByRole('list', { name: 'Weapons' })).getAllByRole(
      'listitem',
    );
    const switchBar = () =>
      within(launcher).queryByRole<HTMLProgressElement>('progressbar', {
        name: 'Switching',
      });

    // Picked at once: it is the one marked, busy until it is up.
    expect(launcher).toHaveAttribute('aria-current', 'true');
    expect(launcher).toHaveAttribute('aria-busy', 'true');
    expect(gun).not.toHaveAttribute('aria-current');
    expect(switchBar()?.value).toBe(0.25);
    expect(within(gun).queryByRole('progressbar', { name: 'Switching' })).toBeNull();

    act(() => weapon.set({ ...INITIAL_WEAPON_HUD, armed: 2, switching: null }));
    expect(launcher).not.toHaveAttribute('aria-busy');
    expect(switchBar()).toBeNull();
  });

  it('shows nothing with only one weapon: there is nothing to switch to', () => {
    const { container } = render(
      <WeaponBar slots={SLOTS.slice(0, 1)} weapon={createLatest(INITIAL_WEAPON_HUD)} />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});

describe('WeaponBar, her laser', () => {
  it('shows how hot her laser is on 4, and says so in red once it has overheated', () => {
    const weapon = createLatest<WeaponHud>({
      ...INITIAL_WEAPON_HUD,
      armed: 4,
      heats: { 4: { level: 0.5, overheated: false } },
    });
    render(<WeaponBar slots={SLOTS} weapon={weapon} />);
    const laser = within(screen.getByRole('list', { name: 'Weapons' })).getAllByRole('listitem')[3];
    const heat = () =>
      within(laser).getByRole<HTMLProgressElement>('progressbar', { name: 'Heat' });

    expect(heat().value).toBe(0.5);
    expect(within(laser).queryByText('Overheated')).toBeNull();

    act(() =>
      weapon.set({ ...INITIAL_WEAPON_HUD, armed: 4, heats: { 4: { level: 1, overheated: true } } }),
    );
    expect(heat().value).toBe(1);
    expect(within(laser).getByText('Overheated')).toBeInTheDocument();
  });

  it('shows no heat on a weapon without one', () => {
    const weapon = createLatest<WeaponHud>(INITIAL_WEAPON_HUD);
    render(<WeaponBar slots={SLOTS} weapon={weapon} />);

    expect(screen.queryByRole('progressbar', { name: 'Heat' })).toBeNull();
  });
});
