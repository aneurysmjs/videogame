import { describe, expect, it } from 'vitest';
import { slotProblems } from '@/modules/game/lib/slots';
import { groupsOf, itemOf } from '@/modules/loadout/lib/catalog';
import { chooseSlot, pressItem, slotsOf, targetSlot } from '@/modules/loadout/lib/picker';
import {
  TEST_BAY_RULES,
  TEST_CATALOG,
  TEST_KEY_RULES,
  TEST_THREE_KEYS,
} from '@/modules/loadout/lib/testCatalog';

const offered = TEST_CATALOG.items.map(({ id }) => id);

describe('a catalog', () => {
  it('shows its items by group, in the order of its groups, leaving out a group with none', () => {
    const groups = groupsOf(TEST_CATALOG);

    expect(TEST_CATALOG.items).toHaveLength(40);
    expect(groups.map(({ category }) => category)).toEqual([
      'scouts',
      'guards',
      'healers',
      'jammers',
    ]);
    expect(groups.map(({ items }) => items.length)).toEqual([10, 10, 10, 10]);
    expect(groups[1].items.slice(0, 3).map(({ label }) => label)).toEqual([
      'Guard 1',
      'Guard 2',
      'Guard 3',
    ]);
  });

  it('finds an item by its id, or none', () => {
    expect(itemOf(TEST_CATALOG, 'jammers-7')?.label).toBe('Jammer 7');
    expect(itemOf(TEST_CATALOG, 'medics-1')).toBeNull();
  });
});

describe('the target slot', () => {
  it('is the first empty one, or, every slot filled, the last', () => {
    expect(targetSlot([], { rules: TEST_KEY_RULES, chosen: null })).toBe(0);
    expect(targetSlot(['scouts-1'], { rules: TEST_KEY_RULES, chosen: null })).toBe(1);
    expect(targetSlot(['scouts-1', 'guards-1'], { rules: TEST_KEY_RULES, chosen: null })).toBe(1);
    expect(targetSlot(['scouts-1', 'scouts-1'], { rules: TEST_BAY_RULES, chosen: null })).toBe(2);
  });

  it('is the one chosen while it is filled', () => {
    const picked = ['scouts-1', 'guards-1'];

    expect(targetSlot(picked, { rules: TEST_KEY_RULES, chosen: 0 })).toBe(0);
    expect(targetSlot(['scouts-1'], { rules: TEST_KEY_RULES, chosen: 1 })).toBe(1);
    expect(targetSlot([], { rules: TEST_KEY_RULES, chosen: 0 })).toBe(0);
    expect(targetSlot(picked, { rules: TEST_KEY_RULES, chosen: 5 })).toBe(1);
  });

  it('is chosen by pressing a filled slot; an empty one chooses none', () => {
    expect(chooseSlot(['scouts-1', 'guards-1'], { slot: 0 })).toBe(0);
    expect(chooseSlot(['scouts-1'], { slot: 1 })).toBeNull();
  });
});

describe('pressing an item, where each is in one slot (her keys)', () => {
  const rules = TEST_KEY_RULES;

  it('fills the slots in order, then puts the next in place of the last', () => {
    const one = pressItem([], { item: 'scouts-3', rules, chosen: null });
    const two = pressItem(one, { item: 'healers-9', rules, chosen: null });
    const three = pressItem(two, { item: 'jammers-2', rules, chosen: null });

    expect(one).toEqual(['scouts-3']);
    expect(two).toEqual(['scouts-3', 'healers-9']);
    expect(three).toEqual(['scouts-3', 'jammers-2']);
    expect(slotProblems(three, { rules, offered })).toEqual([]);
  });

  it('takes an item out when it is pressed again, those after it moving up', () => {
    expect(pressItem(['scouts-3', 'healers-9'], { item: 'scouts-3', rules, chosen: null })).toEqual(
      ['healers-9'],
    );
    expect(pressItem(['scouts-3'], { item: 'scouts-3', rules, chosen: null })).toEqual([]);
  });

  it('puts it in the slot chosen, in place of what is there', () => {
    expect(pressItem(['scouts-3', 'healers-9'], { item: 'guards-1', rules, chosen: 0 })).toEqual([
      'guards-1',
      'healers-9',
    ]);
  });

  it('moves one already in another slot to the slot chosen: the two change places', () => {
    expect(pressItem(['scouts-3', 'healers-9'], { item: 'healers-9', rules, chosen: 0 })).toEqual([
      'healers-9',
      'scouts-3',
    ]);
  });

  it('changes nothing for one pressed into the slot it is in', () => {
    const picked = ['scouts-3', 'healers-9'];

    expect(pressItem(picked, { item: 'scouts-3', rules, chosen: 0 })).toBe(picked);
  });

  it('takes an item out when the slot chosen is no longer filled', () => {
    expect(pressItem(['scouts-3'], { item: 'scouts-3', rules, chosen: 1 })).toEqual([]);
  });

  it('never fills more slots than the rules have, nor puts an item in two', () => {
    let picked: readonly string[] = [];
    for (const { id } of TEST_CATALOG.items) {
      picked = pressItem(picked, { item: id, rules: TEST_THREE_KEYS, chosen: null });
      expect(slotProblems(picked, { rules: TEST_THREE_KEYS, offered })).toEqual([]);
    }

    expect(picked).toEqual(['scouts-1', 'guards-1', 'jammers-10']);
  });
});

describe('pressing an item, where one may be in many slots (a drone’s bays)', () => {
  const rules = TEST_BAY_RULES;

  it('puts in one more each press, then in place of the last', () => {
    let picked: readonly string[] = [];
    for (const item of ['scouts-1', 'scouts-1', 'medics-0', 'scouts-1', 'guards-2']) {
      picked = pressItem(picked, { item, rules, chosen: null });
    }

    expect(picked).toEqual(['scouts-1', 'scouts-1', 'medics-0', 'guards-2']);
    expect(slotsOf(picked, 'scouts-1')).toEqual([0, 1]);
    expect(slotProblems(picked, { rules, offered })).toEqual([
      { check: 'notOffered', item: 'medics-0' },
    ]);
  });

  it('puts it in the bay chosen, in place of what is there', () => {
    expect(pressItem(['scouts-1', 'scouts-1'], { item: 'guards-4', rules, chosen: 0 })).toEqual([
      'guards-4',
      'scouts-1',
    ]);
  });

  it('never takes one out on a press: a bay is emptied on its own', () => {
    expect(pressItem(['scouts-1'], { item: 'scouts-1', rules, chosen: null })).toEqual([
      'scouts-1',
      'scouts-1',
    ]);
  });
});

describe('the slots an item is in', () => {
  it('are none, one or more, from 0', () => {
    expect(slotsOf([], 'scouts-1')).toEqual([]);
    expect(slotsOf(['guards-1', 'scouts-1'], 'scouts-1')).toEqual([1]);
    expect(slotsOf(['scouts-1', 'guards-1', 'scouts-1'], 'scouts-1')).toEqual([0, 2]);
  });
});
