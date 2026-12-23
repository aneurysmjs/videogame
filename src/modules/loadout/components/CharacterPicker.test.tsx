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
  portraits?: Readonly<Record<string, string>>;
  onPick?: (id: string) => void;
}

/** The picker as a screen holds it: the character kept outside, changed by what it reports. */
function Picking({
  content = TEST_TWO_CHARACTERS,
  tuning = TEST_TUNING,
  portraits,
  onPick,
}: PickingProps) {
  const [value, setValue] = useState(HER.id);

  return (
    <CharacterPicker
      content={content}
      tuning={tuning}
      portraits={portraits}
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
/** The character picked, shown large: a figure named by his name. */
const showcase = (name: string) => within(screen.getByRole('figure', { name }));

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

  it('shows the one picked large, named by his name, with his numbers; each radio is described by his own', () => {
    render(<Picking />);

    expect(showcase(HER.label).getByText('Health')).toBeVisible();
    expect(showcase(HER.label).getByText(`${TEST_TUNING.characters[HER.id].health}`)).toBeVisible();
    expect(screen.queryByRole('figure', { name: TEST_HIM.label })).not.toBeInTheDocument();
    expect(radio(TEST_HIM.label)).toHaveAccessibleDescription(
      // A no-break space between each number and its unit.
      'Health 125 Run speed 5.4\u00a0m/s Walk speed 2.7\u00a0m/s',
    );
  });

  it('shows the portrait it is given on his card, over his name, and large once he is picked', async () => {
    const user = userEvent.setup();
    render(<Picking portraits={{ [TEST_HIM.id]: '/portraits/him.webp' }} />);

    const portrait = radio(TEST_HIM.label).closest('label')!.querySelector('img');
    expect(portrait).toHaveAttribute('src', '/portraits/him.webp');
    // Decorative, and its size given (his whole body, two to three), so nothing moves as it
    // arrives.
    expect(portrait).toHaveAttribute('alt', '');
    expect(portrait).toHaveAttribute('width', '512');
    expect(portrait).toHaveAttribute('height', '768');
    expect(portrait).not.toHaveAttribute('loading', 'lazy');
    expect(portrait?.compareDocumentPosition(card(TEST_HIM.label).getByText(TEST_HIM.label))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    // The radio is still named by his name alone, and described by his numbers.
    expect(radio(TEST_HIM.label)).toHaveAccessibleName(TEST_HIM.label);
    expect(radio(TEST_HIM.label)).toHaveAccessibleDescription(
      'Health 125 Run speed 5.4\u00a0m/s Walk speed 2.7\u00a0m/s',
    );

    await user.click(radio(TEST_HIM.label));

    const large = screen.getByRole('figure', { name: TEST_HIM.label }).querySelector('img');
    expect(large).toHaveAttribute('src', '/portraits/him.webp');
    expect(large).toHaveAttribute('alt', '');
    expect(showcase(TEST_HIM.label).getByText('5.4 m/s')).toBeVisible();
  });

  it('shows his first letter in its place for a character with no portrait, hidden from assistive tech', () => {
    render(<Picking portraits={{ [TEST_HIM.id]: '/portraits/him.webp' }} />);

    const letter = HER.label[0].toUpperCase();
    expect(radio(HER.label).closest('label')!.querySelector('img')).toBeNull();
    expect(card(HER.label).getByText(letter)).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('figure', { name: HER.label }).querySelector('img')).toBeNull();
    expect(showcase(HER.label).getByText(letter)).toHaveAttribute('aria-hidden', 'true');
    expect(radio(HER.label)).toHaveAccessibleName(HER.label);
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
    // Shown large in her place.
    expect(showcase(TEST_HIM.label).getByText('Health')).toBeVisible();
    expect(screen.queryByRole('figure', { name: HER.label })).not.toBeInTheDocument();
  });

  it('picks a character on a tap on his picture: the whole card is the target', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn<(id: string) => void>();
    render(<Picking onPick={onPick} />);

    // No portraits: his letter is his picture.
    await user.pointer({
      keys: '[TouchA]',
      target: card(TEST_HIM.label).getByText(TEST_HIM.label[0].toUpperCase()),
    });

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

    expect(radio(TEST_HIM.label)).toHaveAccessibleDescription(
      'Health 125 Run speed 4.8\u00a0m/s Walk speed 2.7\u00a0m/s',
    );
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
    expect(radio(TEST_HIM.label)).toHaveAccessibleDescription(
      'Здоровье 125 Скорость бега 5,4\u00a0м/с Скорость ходьбы 2,7\u00a0м/с',
    );
    expect(showcase(HER.label).getByText('Здоровье')).toBeVisible();
  });
});
