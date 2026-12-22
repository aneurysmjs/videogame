import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { getI18n } from '@/lib/i18n';
import type { Content } from '@/modules/game/lib/content';
import { TEST_CONTENT, TEST_TUNING } from '@/modules/game/lib/fixtures';
import type { Tuning } from '@/modules/game/lib/tuning';
import { TEST_HIM, TEST_TWO_CHARACTERS } from '@/modules/loadout/lib/testCharacters';
import { CharacterPicker } from './CharacterPicker';

const [HER] = TEST_CONTENT.characters;

interface PickingProps {
  content?: Content;
  tuning?: Pick<Tuning, 'characters'>;
  onPick?: (id: string) => void;
}

/** The picker as a screen holds it: the character kept outside, changed by what it reports. */
function Picking({ content = TEST_TWO_CHARACTERS, tuning = TEST_TUNING, onPick }: PickingProps) {
  const [value, setValue] = useState(HER.id);

  return (
    <CharacterPicker
      content={content}
      tuning={tuning}
      value={value}
      onPick={(id) => {
        onPick?.(id);
        setValue(id);
      }}
    />
  );
}

const radio = (name: string) => screen.getByRole('radio', { name });
const card = (name: string) => within(radio(name).closest('label')!);

describe('the character picker', () => {
  it('is a radio group named Character, a radio per character, the one given checked', () => {
    render(<Picking />);

    const group = screen.getByRole('radiogroup', { name: 'Character' });
    expect(within(group).getAllByRole('radio')).toHaveLength(2);
    expect(radio(HER.label)).toBeChecked();
    expect(radio(TEST_HIM.label)).not.toBeChecked();
  });

  it('is named by the heading over it when given one, in place of its legend', () => {
    render(
      <>
        <h2 id="over-it">Who plays</h2>
        <CharacterPicker
          content={TEST_TWO_CHARACTERS}
          tuning={TEST_TUNING}
          value={HER.id}
          onPick={() => {}}
          labelledBy="over-it"
        />
      </>,
    );

    expect(screen.getByRole('radiogroup', { name: 'Who plays' })).toBeInTheDocument();
    expect(screen.queryByText('Character')).not.toBeInTheDocument();
  });

  it('shows each character’s numbers on his card, which describe his radio', () => {
    render(<Picking />);

    expect(radio(TEST_HIM.label)).toHaveAccessibleDescription(
      // A no-break space between each number and its unit.
      'Health 125 Run speed 5.4\u00a0m/s Walk speed 2.7\u00a0m/s',
    );
    expect(card(HER.label).getByText('Health')).toBeVisible();
    expect(card(HER.label).getByText(`${TEST_TUNING.characters[HER.id].health}`)).toBeVisible();
  });

  it('marks the card picked with a check, not only a colour', () => {
    render(<Picking />);

    expect(radio(HER.label).closest('label')!.querySelector('.lucide-check')).not.toBeNull();
    expect(radio(TEST_HIM.label).closest('label')!.querySelector('.lucide-check')).toBeNull();
  });

  it('picks a character on a click on his name, at once', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn<(id: string) => void>();
    render(<Picking onPick={onPick} />);

    await user.click(card(TEST_HIM.label).getByText(TEST_HIM.label));

    expect(onPick).toHaveBeenCalledExactlyOnceWith(TEST_HIM.id);
    expect(radio(TEST_HIM.label)).toBeChecked();
    expect(radio(HER.label)).not.toBeChecked();
    expect(radio(TEST_HIM.label).closest('label')!.querySelector('.lucide-check')).not.toBeNull();
  });

  it('picks a character on a tap on his numbers: the whole card is the target', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn<(id: string) => void>();
    render(<Picking onPick={onPick} />);

    await user.pointer({ keys: '[TouchA]', target: card(TEST_HIM.label).getByText('5.4 m/s') });

    expect(onPick).toHaveBeenCalledExactlyOnceWith(TEST_HIM.id);
    expect(radio(TEST_HIM.label)).toBeChecked();
  });

  it('is reached by Tab on the one checked, and the arrow keys move between them and pick', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn<(id: string) => void>();
    render(<Picking onPick={onPick} />);

    await user.tab();
    expect(radio(HER.label)).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(radio(TEST_HIM.label)).toHaveFocus();
    expect(radio(TEST_HIM.label)).toBeChecked();
    expect(onPick).toHaveBeenLastCalledWith(TEST_HIM.id);

    await user.keyboard('{ArrowUp}');
    expect(radio(HER.label)).toHaveFocus();
    expect(radio(HER.label)).toBeChecked();
    expect(onPick).toHaveBeenLastCalledWith(HER.id);

    // One stop in the tab order for the group: Tab leaves it.
    await user.tab();
    expect(document.body).toHaveFocus();
  });

  it('shows whatever it is given: her alone, and a character retuned with his new numbers', () => {
    const retuned: Pick<Tuning, 'characters'> = {
      characters: { ...TEST_TUNING.characters, [TEST_HIM.id]: { ...TEST_HIM.tuning, speed: 4.8 } },
    };
    const { unmount } = render(<Picking content={TEST_CONTENT} />);

    expect(screen.getAllByRole('radio')).toHaveLength(1);
    unmount();

    render(<Picking tuning={retuned} />);

    expect(card(TEST_HIM.label).getByText('4.8 m/s')).toBeVisible();
    expect(card(TEST_HIM.label).queryByText('5.4 m/s')).toBeNull();
  });

  it('speaks Spanish and Russian, with their digits; the characters keep their names', () => {
    const { unmount } = render(
      <I18nextProvider i18n={getI18n('es')}>
        <Picking />
      </I18nextProvider>,
    );

    expect(screen.getByRole('radiogroup', { name: 'Personaje' })).toBeInTheDocument();
    expect(radio(TEST_HIM.label)).toHaveAccessibleDescription(
      'Salud 125 Velocidad al correr 5,4\u00a0m/s Velocidad al caminar 2,7\u00a0m/s',
    );
    unmount();

    render(
      <I18nextProvider i18n={getI18n('ru')}>
        <Picking />
      </I18nextProvider>,
    );

    expect(screen.getByRole('radiogroup', { name: 'Персонаж' })).toBeInTheDocument();
    expect(card(TEST_HIM.label).getByText('5,4 м/с')).toBeVisible();
    expect(card(TEST_HIM.label).getByText('2,7 м/с')).toBeVisible();
    expect(card(TEST_HIM.label).getByText('Здоровье')).toBeVisible();
  });
});
