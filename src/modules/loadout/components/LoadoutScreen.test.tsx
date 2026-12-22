import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getI18n } from '@/lib/i18n';
import type { Loadout } from '@/modules/game/lib/content';
import {
  TEST_CONTENT,
  TEST_GRENADE_LAUNCHER,
  TEST_GUN,
  TEST_LASER,
  TEST_LAUNCHER,
  TEST_TUNING,
} from '@/modules/game/lib/fixtures';
import { tunedWeapon } from '@/modules/game/lib/weaponRegistry';
import { PICKS_STORAGE_KEY, readPick } from '@/modules/loadout/infra/loadout.storage';
import { LoadoutScreen } from './LoadoutScreen';

const [player] = TEST_CONTENT.characters;

/** The screen, and what its Start was pressed with: a game started with each loadout. */
function showScreen() {
  const onStart = vi.fn<(loadout: Loadout) => void>();
  render(
    <LoadoutScreen
      content={TEST_CONTENT}
      character={player}
      tuning={TEST_TUNING}
      onStart={onStart}
    />,
  );

  return onStart;
}
const start = () => screen.getByRole('button', { name: 'Start' });
const key = (number: number) => screen.getByRole('radio', { name: new RegExp(`^Key ${number} `) });
const weapon = (label: string) =>
  screen.getByRole('button', { name: new RegExp(`^${label}( |$)`) });
const keep = (weapons: string[]) =>
  localStorage.setItem(
    PICKS_STORAGE_KEY,
    JSON.stringify({ version: 1, picks: { [player.id]: { weapons } } }),
  );

afterEach(() => {
  localStorage.clear();
});

describe('the loadout screen', () => {
  it('opens on Start, saying what she carries: Enter starts a game with it', async () => {
    const user = userEvent.setup();
    const onStart = showScreen();

    expect(screen.getByRole('heading', { level: 1, name: 'Loadout' })).toBeInTheDocument();
    expect(start()).toHaveFocus();
    expect(start()).toHaveAccessibleDescription(
      `You carry ${TEST_GUN.label} and ${TEST_LAUNCHER.label}.`,
    );
    expect(start()).not.toHaveAttribute('aria-disabled');

    await user.keyboard('{Enter}');

    expect(onStart).toHaveBeenCalledExactlyOnceWith({
      character: player.id,
      weapons: [TEST_GUN.id, TEST_LAUNCHER.id],
    });
  });

  it('starts a game with the pick as it is changed', async () => {
    const user = userEvent.setup();
    const onStart = showScreen();

    await user.click(weapon(TEST_LASER.label));
    expect(start()).toHaveAccessibleDescription(
      `You carry ${TEST_GUN.label} and ${TEST_LASER.label}.`,
    );
    await user.click(start());

    expect(onStart).toHaveBeenCalledExactlyOnceWith({
      character: player.id,
      weapons: [TEST_GUN.id, TEST_LASER.id],
    });
  });

  it('starts nothing with a pick of none: Start stays in reach, and takes the player to key 1', async () => {
    const user = userEvent.setup();
    const onStart = showScreen();

    await user.click(weapon(TEST_GUN.label));
    await user.click(weapon(TEST_LAUNCHER.label));
    expect(start()).toHaveAttribute('aria-disabled', 'true');
    expect(start()).toHaveAccessibleDescription('Pick a weapon: you need at least one to play.');

    await user.click(start());

    expect(onStart).not.toHaveBeenCalled();
    expect(key(1)).toHaveFocus();
    // In the keys' group, which the status line describes: a screen reader says it on the way in.
    expect(screen.getByRole('group', { name: 'Your keys' })).toHaveAccessibleDescription(
      'Pick a weapon: you need at least one to play.',
    );
  });

  it('says what she picks, up to her cap', () => {
    showScreen();

    expect(screen.getByRole('heading', { level: 2, name: 'Your weapons' })).toBeInTheDocument();
    expect(
      screen.getByText(/^Pick up to 2 weapons to take into the game\. Each goes on the number key/),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(player.carries.weapons);
  });

  it('shows her arsenal in its groups: rifles, launchers, energy', () => {
    showScreen();

    // Her first two are on her keys, and say so: "Compact gun Key 1".
    const named = (name: string) =>
      within(screen.getByRole('region', { name }))
        .getAllByRole('button')
        .map((each) => each.firstChild?.textContent);
    expect(named('Rifles')).toEqual([TEST_GUN.label]);
    expect(named('Launchers')).toEqual([TEST_LAUNCHER.label, TEST_GRENADE_LAUNCHER.label]);
    expect(named('Energy')).toEqual([TEST_LASER.label]);
  });

  it('shows each weapon’s numbers as the tuning has them', () => {
    showScreen();

    const gun = within(weapon(TEST_GUN.label).closest('li')!);
    const { tuning } = tunedWeapon(TEST_GUN, TEST_TUNING);
    expect(gun.getByText('Damage').nextSibling).toHaveTextContent(String(tuning.damage));
    expect(gun.getByText('Damage per second, with reloads')).toBeInTheDocument();
    expect(gun.getByText('Shot speed').nextSibling).toHaveTextContent(`${tuning.speed} m/s`);
    const launcher = within(weapon(TEST_LAUNCHER.label).closest('li')!);
    expect(launcher.getByText('Blast radius').nextSibling).toHaveTextContent('3.5 m');
    expect(launcher.queryByText('Damage')).toBeNull();
  });

  it('opens with her own when nothing is kept: her first two', () => {
    showScreen();

    expect(player.loadout.weapons).toEqual([TEST_GUN.id, TEST_LAUNCHER.id]);
    expect(key(1)).toHaveAccessibleName(`Key 1 ${TEST_GUN.label}`);
    expect(key(2)).toHaveAccessibleName(`Key 2 ${TEST_LAUNCHER.label}`);
    expect(weapon(TEST_LASER.label)).toHaveAttribute('aria-pressed', 'false');
  });

  it('opens with her last pick kept in this browser', () => {
    keep([TEST_LASER.id, TEST_GRENADE_LAUNCHER.id]);
    showScreen();

    expect(key(1)).toHaveAccessibleName(`Key 1 ${TEST_LASER.label}`);
    expect(key(2)).toHaveAccessibleName(`Key 2 ${TEST_GRENADE_LAUNCHER.label}`);
  });

  it('opens with what of her last pick still passes', () => {
    keep(['old-gun', TEST_LASER.id, TEST_LASER.id]);
    showScreen();

    expect(key(1)).toHaveAccessibleName(`Key 1 ${TEST_LASER.label}`);
    expect(key(2)).toHaveAccessibleName('Key 2 Empty');
    expect(screen.getByRole('status')).toHaveTextContent('The next weapon you pick goes on key 2.');
  });

  it('keeps each change: a weapon pressed with both keys filled goes on key 2', async () => {
    const user = userEvent.setup();
    showScreen();

    await user.click(weapon(TEST_LASER.label));

    expect(key(2)).toHaveAccessibleName(`Key 2 ${TEST_LASER.label}`);
    expect(weapon(TEST_LASER.label)).toHaveAccessibleName(`${TEST_LASER.label} Key 2`);
    expect(readPick(player.id)).toEqual({ weapons: [TEST_GUN.id, TEST_LASER.id] });
  });

  it('puts her second weapon on key 1 with its button, and keeps that too', async () => {
    const user = userEvent.setup();
    showScreen();

    await user.click(screen.getByRole('button', { name: `Move ${TEST_LAUNCHER.label} to key 1` }));

    expect(key(1)).toHaveAccessibleName(`Key 1 ${TEST_LAUNCHER.label}`);
    expect(readPick(player.id)).toEqual({ weapons: [TEST_LAUNCHER.id, TEST_GUN.id] });
  });

  it('says a pick of none cannot be played, and keeps it as it is', async () => {
    const user = userEvent.setup();
    showScreen();

    await user.click(weapon(TEST_GUN.label));
    await user.click(weapon(TEST_LAUNCHER.label));

    expect(screen.getByRole('status')).toHaveTextContent(
      'Pick a weapon: you need at least one to play.',
    );
    expect(readPick(player.id)).toEqual({ weapons: [] });
  });

  it('is played by keyboard alone: Tab to a weapon, Enter takes it', async () => {
    const user = userEvent.setup();
    showScreen();

    // From the keys (the radio group is one stop), past their buttons, to the weapons.
    await user.click(key(1));
    await user.tab();
    expect(screen.getByRole('button', { name: `Take ${TEST_GUN.label} off key 1` })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(key(1)).toHaveFocus();
    expect(key(1)).toHaveAccessibleName(`Key 1 ${TEST_LAUNCHER.label}`);

    weapon(TEST_LASER.label).focus();
    await user.keyboard('{Enter}');
    expect(key(2)).toHaveAccessibleName(`Key 2 ${TEST_LASER.label}`);
  });

  it('speaks the player’s language; the weapons keep their names', () => {
    render(
      <I18nextProvider i18n={getI18n('es')}>
        <LoadoutScreen
          content={TEST_CONTENT}
          character={player}
          tuning={TEST_TUNING}
          onStart={() => {}}
        />
      </I18nextProvider>,
    );

    expect(screen.getByRole('heading', { level: 2, name: 'Tus armas' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: `Tecla 1 ${TEST_GUN.label}` })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Lanzadores' })).toBeInTheDocument();
    expect(within(weapon(TEST_LAUNCHER.label).closest('li')!).getByText('3,5 m')).toBeVisible();
  });
});
