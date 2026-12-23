import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { getI18n, type MessageKey } from '@/lib/i18n';
import type { SlotRules } from '@/modules/game/lib/slots';
import type { Catalog } from '@/modules/loadout/lib/catalog';
import type { PickProblem } from '@/modules/loadout/lib/picker';
import {
  TEST_BAY_RULES,
  TEST_CATALOG,
  TEST_KEY_RULES,
  TEST_STATS,
  type TestCategory,
  TEST_THREE_KEYS,
} from '@/modules/loadout/lib/testCatalog';
import { type PickerText, SlotPicker } from './SlotPicker';

/** The made-up kind's words: a drone's bays, added to the English text for these tests only. */
const WORDS: Record<string, string> = {
  'test.slots': 'Bays',
  'test.slot': 'Bay {{number}}',
  'test.next': 'The next drone goes in bay {{number}}.',
  'test.remove': 'Empty bay {{number}} of {{item}}',
  'test.move': 'Move {{item}} to bay {{number}}',
  'test.problem': 'At most {{count}}: {{items}}',
  'test.scouts': 'Scouts',
  'test.scouts_text': 'They look ahead.',
  'test.guards': 'Guards',
  'test.guards_text': 'They stay near.',
  'test.healers': 'Healers',
  'test.healers_text': 'They mend.',
  'test.jammers': 'Jammers',
  'test.jammers_text': 'They blind.',
  'test.medics': 'Medics',
  'test.medics_text': 'None yet.',
  'test.looks': 'Looks ahead',
  'test.hides': 'Hides from view',
};

const key = (name: string) => name as MessageKey;
const group = (category: TestCategory) => ({
  title: key(`test.${category}`),
  description: key(`test.${category}_text`),
});
const TEXT: PickerText<TestCategory> = {
  slots: key('test.slots'),
  slot: key('test.slot'),
  next: key('test.next'),
  remove: key('test.remove'),
  move: key('test.move'),
  groups: {
    scouts: group('scouts'),
    guards: group('guards'),
    healers: group('healers'),
    jammers: group('jammers'),
    medics: group('medics'),
  },
};

beforeAll(() => {
  getI18n('en').addResourceBundle('en', 'translation', WORDS, true, true);
});

interface PickingProps {
  rules: SlotRules;
  initial?: readonly string[];
  problems?: readonly PickProblem[];
  catalog?: Catalog<TestCategory>;
  text?: PickerText<TestCategory>;
  letterTiles?: boolean;
}

/** The picker as a screen holds it: the pick kept outside, changed by what it reports. */
function Picking({
  rules,
  initial = [],
  problems = [],
  catalog = TEST_CATALOG,
  text = TEXT,
  letterTiles,
}: PickingProps) {
  const [picked, setPicked] = useState(initial);

  return (
    <SlotPicker
      catalog={catalog}
      rules={rules}
      picked={picked}
      onPick={setPicked}
      stats={TEST_STATS}
      text={text}
      problems={problems}
      letterTiles={letterTiles}
    />
  );
}

const bay = (number: number) => screen.getByRole('radio', { name: new RegExp(`^Bay ${number} `) });
const card = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label}( |$)`) });
const status = () => screen.getByRole('status');

describe('the catalog', () => {
  it('is shown in its groups, each named and said what it is, leaving out an empty one', () => {
    render(<Picking rules={TEST_KEY_RULES} />);

    const groups = screen.getAllByRole('heading', { level: 3 }).map((each) => each.textContent);
    expect(groups).toEqual(['Scouts', 'Guards', 'Healers', 'Jammers']);
    const scouts = screen.getByRole('region', { name: 'Scouts' });
    expect(within(scouts).getByText('They look ahead.')).toBeInTheDocument();
    expect(within(scouts).getAllByRole('button')).toHaveLength(10);
    expect(screen.getAllByRole('button', { pressed: false })).toHaveLength(40);
  });

  it('shows each item’s numbers by the stat table’s rows, leaving out one it has none for', () => {
    render(<Picking rules={TEST_KEY_RULES} />);

    const first = within(card('Scout 1').closest('li')!);
    expect(first.getByText('Shot speed')).toBeInTheDocument();
    expect(first.getByText('11 m/s')).toBeInTheDocument();
    expect(first.getByText('2.5 m')).toBeInTheDocument();
    const second = within(card('Scout 2').closest('li')!);
    expect(second.getByText('20 m/s')).toBeInTheDocument();
    expect(second.queryByText('Range')).toBeNull();
  });
});

describe('picking into slots where each item is in one (her keys)', () => {
  it('fills the first empty slot, then the next, then puts the next in place of the last', async () => {
    const user = userEvent.setup();
    render(<Picking rules={TEST_KEY_RULES} />);

    expect(status()).toHaveTextContent('The next drone goes in bay 1.');
    await user.click(card('Scout 3'));
    expect(bay(1)).toHaveAccessibleName('Bay 1 Scout 3');
    expect(card('Scout 3')).toHaveAttribute('aria-pressed', 'true');
    expect(card('Scout 3')).toHaveAccessibleName('Scout 3 Bay 1');
    expect(status()).toHaveTextContent('The next drone goes in bay 2.');

    await user.click(card('Guard 9'));
    expect(bay(2)).toHaveAccessibleName('Bay 2 Guard 9');
    expect(status()).toHaveTextContent('The next drone goes in bay 2.');

    await user.click(card('Jammer 1'));
    expect(bay(2)).toHaveAccessibleName('Bay 2 Jammer 1');
    expect(card('Guard 9')).toHaveAttribute('aria-pressed', 'false');
  });

  it('takes an item out on a second press, the next moving up', async () => {
    const user = userEvent.setup();
    render(<Picking rules={TEST_KEY_RULES} initial={['scouts-3', 'guards-9']} />);

    await user.click(card('Scout 3'));

    expect(bay(1)).toHaveAccessibleName('Bay 1 Guard 9');
    expect(bay(2)).toHaveAccessibleName('Bay 2 Empty');
    expect(card('Scout 3')).toHaveAttribute('aria-pressed', 'false');
  });

  it('puts an item in the slot chosen, then goes back to the first empty one', async () => {
    const user = userEvent.setup();
    render(<Picking rules={TEST_KEY_RULES} initial={['scouts-3', 'guards-9']} />);

    await user.click(bay(1));
    expect(bay(1)).toBeChecked();
    expect(status()).toHaveTextContent('The next drone goes in bay 1.');
    await user.click(card('Healer 2'));

    expect(bay(1)).toHaveAccessibleName('Bay 1 Healer 2');
    expect(bay(2)).toHaveAccessibleName('Bay 2 Guard 9');
    expect(bay(2)).toBeChecked();
  });

  it('moves an item in another slot to the slot chosen: the two change places', async () => {
    const user = userEvent.setup();
    render(<Picking rules={TEST_KEY_RULES} initial={['scouts-3', 'guards-9']} />);

    await user.click(bay(1));
    await user.click(card('Guard 9'));

    expect(bay(1)).toHaveAccessibleName('Bay 1 Guard 9');
    expect(bay(2)).toHaveAccessibleName('Bay 2 Scout 3');
  });

  it('empties a slot by its button, keeping the focus on the slot', async () => {
    const user = userEvent.setup();
    render(<Picking rules={TEST_KEY_RULES} initial={['scouts-3', 'guards-9']} />);

    await user.click(screen.getByRole('button', { name: 'Empty bay 1 of Scout 3' }));

    expect(bay(1)).toHaveAccessibleName('Bay 1 Guard 9');
    expect(bay(1)).toHaveFocus();
    expect(screen.queryByRole('button', { name: /^Empty bay 2/ })).toBeNull();
  });

  it('moves an item up a slot by its button, where places mean something', async () => {
    const user = userEvent.setup();
    render(<Picking rules={TEST_THREE_KEYS} initial={['scouts-1', 'guards-1', 'healers-1']} />);

    expect(screen.queryByRole('button', { name: /to bay 0/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Move Healer 1 to bay 2' }));

    expect(bay(2)).toHaveAccessibleName('Bay 2 Healer 1');
    expect(bay(3)).toHaveAccessibleName('Bay 3 Guard 1');
  });

  it('never lets an empty slot past the first be chosen', () => {
    render(<Picking rules={TEST_THREE_KEYS} initial={['scouts-1']} />);

    expect(bay(2)).toBeEnabled();
    expect(bay(2)).toBeChecked();
    expect(bay(3)).toBeDisabled();
  });
});

describe('picking by keyboard', () => {
  it('presses a card with Enter or Space', async () => {
    const user = userEvent.setup();
    render(<Picking rules={TEST_KEY_RULES} />);

    card('Healer 4').focus();
    await user.keyboard('{Enter}');
    card('Jammer 5').focus();
    await user.keyboard(' ');

    expect(bay(1)).toHaveAccessibleName('Bay 1 Healer 4');
    expect(bay(2)).toHaveAccessibleName('Bay 2 Jammer 5');
  });

  it('chooses a slot with the arrow keys, and empties one with its × button', async () => {
    const user = userEvent.setup();
    render(<Picking rules={TEST_THREE_KEYS} initial={['scouts-1', 'guards-1', 'healers-1']} />);

    await user.click(bay(1));
    await user.keyboard('{ArrowRight}');
    expect(bay(2)).toBeChecked();
    expect(status()).toHaveTextContent('The next drone goes in bay 2.');

    screen.getByRole('button', { name: 'Empty bay 2 of Guard 1' }).focus();
    await user.keyboard('{Enter}');
    expect(bay(2)).toHaveAccessibleName('Bay 2 Healer 1');
    expect(bay(2)).toHaveFocus();
  });
});

describe('picking into slots where an item may be in many (a drone’s bays)', () => {
  it('puts in one more each press, every bay it is in on its card, and no toggle', async () => {
    const user = userEvent.setup();
    render(<Picking rules={TEST_BAY_RULES} />);

    await user.click(card('Scout 1'));
    await user.click(card('Scout 1'));

    expect(bay(1)).toHaveAccessibleName('Bay 1 Scout 1');
    expect(bay(2)).toHaveAccessibleName('Bay 2 Scout 1');
    expect(card('Scout 1')).toHaveAccessibleName('Scout 1 Bay 1 Bay 2');
    expect(card('Scout 1')).not.toHaveAttribute('aria-pressed');
    expect(screen.getAllByRole('radio')).toHaveLength(TEST_BAY_RULES.max);
  });

  it('has no moves: places mean nothing', () => {
    render(<Picking rules={TEST_BAY_RULES} initial={['scouts-1', 'guards-2']} />);

    expect(screen.queryByRole('button', { name: /^Move / })).toBeNull();
    expect(screen.getByRole('button', { name: 'Empty bay 2 of Guard 2' })).toBeInTheDocument();
  });

  it('needs no words for a move, as it draws none', () => {
    const { move: _, ...noMove } = TEXT;
    render(<Picking rules={TEST_BAY_RULES} initial={['scouts-1', 'guards-2']} text={noMove} />);

    expect(within(bay(2).closest('li')!).getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Empty bay 2 of Guard 2' })).toBeInTheDocument();
  });
});

describe('a card’s letter and lines, for a kind that gives them', () => {
  /** The made-up catalog, its first scout saying what it does in two lines. */
  const WITH_LINES: Catalog<TestCategory> = {
    ...TEST_CATALOG,
    items: TEST_CATALOG.items.map((item) =>
      item.id === 'scouts-1' ? { ...item, lines: [key('test.looks'), key('test.hides')] } : item,
    ),
  };

  it('shows what an item does under its numbers, a line each', () => {
    render(<Picking rules={TEST_BAY_RULES} catalog={WITH_LINES} />);

    const scout = card('Scout 1').closest('li')!;
    const lines = within(scout).getByRole('list');
    expect(
      within(lines)
        .getAllByRole('listitem')
        .map((each) => each.textContent),
    ).toEqual(['Looks ahead', 'Hides from view']);
    // Under its numbers.
    expect(scout.querySelector('dl')?.compareDocumentPosition(lines)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(within(card('Scout 2').closest('li')!).queryByRole('list')).toBeNull();
  });

  it('shows each item’s first letter beside it, hidden from a screen reader, its button named as before', async () => {
    const user = userEvent.setup();
    render(<Picking rules={TEST_BAY_RULES} letterTiles />);

    const scout = card('Scout 1').closest('li')!;
    const tile = within(scout).getByText('S');
    expect(tile).toHaveAttribute('aria-hidden', 'true');
    expect(tile).toHaveClass('aspect-2/3');
    await user.click(card('Scout 1'));
    await user.click(card('Scout 1'));
    expect(card('Scout 1')).toHaveAccessibleName('Scout 1 Bay 1 Bay 2');
  });

  it('shows no letter and no lines for a kind that gives none: the cards as they were', () => {
    render(<Picking rules={TEST_KEY_RULES} />);

    const scout = card('Scout 1').closest('li')!;
    expect(within(scout).queryByText('S')).toBeNull();
    expect(scout.querySelector('[aria-hidden="true"]')).toBeNull();
    expect(within(scout).queryByRole('list')).toBeNull();
    // Its button and its numbers, nothing else.
    expect([...scout.children].map((each) => each.tagName)).toEqual(['BUTTON', 'DL']);
  });
});

describe('the status line', () => {
  it('says what is wrong with the pick in place of where the next goes', () => {
    const problems: PickProblem[] = [
      { message: key('test.problem'), count: 2, items: ['Scout 1', 'Guard 1', 'Healer 1'] },
    ];
    render(<Picking rules={TEST_KEY_RULES} problems={problems} />);

    expect(status()).toHaveTextContent('At most 2: Scout 1, Guard 1, and Healer 1');
    expect(status()).not.toHaveTextContent('The next drone');
    expect(screen.getByRole('group', { name: 'Bays' })).toHaveAccessibleDescription(
      'At most 2: Scout 1, Guard 1, and Healer 1',
    );
  });
});
