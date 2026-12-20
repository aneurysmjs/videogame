import { describe, expect, it } from 'vitest';
import {
  putInSlot,
  removeFromSlot,
  type SlotRules,
  slotProblems,
  swapSlots,
} from '@/modules/game/lib/slots';

/** Two keys: one or two items, each once, the first on key 1 (her weapons, as she is capped). */
const KEYS: SlotRules = { min: 1, max: 2, distinct: true, ordered: true };

/** Three bays: none to three, one item in as many as are filled, no bay before another. */
const BAYS: SlotRules = { min: 0, max: 3, distinct: false, ordered: false };

/** What they are filled from: ids, and nothing else of the items. */
const OFFERED = ['saw', 'hook', 'flare', 'net'];

describe('slotProblems', () => {
  it('finds nothing wrong with a whole pick', () => {
    expect(slotProblems(['saw'], { rules: KEYS, offered: OFFERED })).toEqual([]);
    expect(slotProblems(['hook', 'saw'], { rules: KEYS, offered: OFFERED })).toEqual([]);
    expect(slotProblems([], { rules: BAYS, offered: OFFERED })).toEqual([]);
    expect(slotProblems(['net', 'net', 'net'], { rules: BAYS, offered: OFFERED })).toEqual([]);
  });

  it('wants as many items as the rules say: no fewer than min, no more than max', () => {
    expect(slotProblems([], { rules: KEYS, offered: OFFERED })).toEqual([
      { check: 'tooFew', item: null },
    ]);
    expect(slotProblems(['saw', 'hook', 'flare'], { rules: KEYS, offered: OFFERED })).toEqual([
      { check: 'tooMany', item: null },
    ]);
    expect(slotProblems(['saw', 'saw', 'saw', 'saw'], { rules: BAYS, offered: OFFERED })).toEqual([
      { check: 'tooMany', item: null },
    ]);
  });

  it('wants every item to be one offered, each named once', () => {
    expect(
      slotProblems(['drill', 'drill', 'saw', 'probe'], { rules: BAYS, offered: OFFERED }),
    ).toEqual([
      { check: 'tooMany', item: null },
      { check: 'notOffered', item: 'drill' },
      { check: 'notOffered', item: 'probe' },
    ]);
  });

  it('wants each item in one slot where the rules want it once, and lets it repeat where not', () => {
    expect(slotProblems(['saw', 'saw'], { rules: KEYS, offered: OFFERED })).toEqual([
      { check: 'repeated', item: 'saw' },
    ]);
    expect(slotProblems(['saw', 'saw'], { rules: BAYS, offered: OFFERED })).toEqual([]);
  });
});

describe('putInSlot', () => {
  it('puts an item in an empty slot after the last filled, slots filling with no gaps', () => {
    expect(putInSlot([], { item: 'saw', slot: 0, rules: KEYS })).toEqual(['saw']);
    expect(putInSlot(['saw'], { item: 'hook', slot: 1, rules: KEYS })).toEqual(['saw', 'hook']);
    // The third bay, with one filled: it goes in the second.
    expect(putInSlot(['net'], { item: 'saw', slot: 2, rules: BAYS })).toEqual(['net', 'saw']);
  });

  it('puts an item in place of the one in its slot', () => {
    expect(putInSlot(['saw', 'hook'], { item: 'flare', slot: 0, rules: KEYS })).toEqual([
      'flare',
      'hook',
    ]);
    expect(putInSlot(['saw', 'hook'], { item: 'flare', slot: 1, rules: KEYS })).toEqual([
      'saw',
      'flare',
    ]);
  });

  it('swaps the two when the item is in the other slot already, where each is in one', () => {
    expect(putInSlot(['saw', 'hook'], { item: 'hook', slot: 0, rules: KEYS })).toEqual([
      'hook',
      'saw',
    ]);
    expect(putInSlot(['saw', 'hook'], { item: 'saw', slot: 1, rules: KEYS })).toEqual([
      'hook',
      'saw',
    ]);
  });

  it('moves an item it has last when put in an empty slot, where each is in one', () => {
    const three: SlotRules = { ...KEYS, max: 3 };

    expect(putInSlot(['saw', 'hook'], { item: 'saw', slot: 2, rules: three })).toEqual([
      'hook',
      'saw',
    ]);
  });

  it('puts an item in a second slot where items repeat', () => {
    expect(putInSlot(['net'], { item: 'net', slot: 1, rules: BAYS })).toEqual(['net', 'net']);
    expect(putInSlot(['net', 'saw'], { item: 'net', slot: 1, rules: BAYS })).toEqual([
      'net',
      'net',
    ]);
  });

  it('changes nothing, the same list, when there is nothing to change', () => {
    const pair = ['saw', 'hook'];
    const one = ['saw'];
    const bag = ['saw', 'hook'];
    const each = { ...BAYS, distinct: true };

    // Where it is already; last already, put in an empty slot.
    expect(putInSlot(pair, { item: 'saw', slot: 0, rules: KEYS })).toBe(pair);
    expect(putInSlot(one, { item: 'saw', slot: 1, rules: KEYS })).toBe(one);
    // The same item where items repeat.
    expect(putInSlot(bag, { item: 'hook', slot: 1, rules: BAYS })).toBe(bag);
    // Moving an item where places mean nothing.
    expect(putInSlot(bag, { item: 'hook', slot: 0, rules: each })).toBe(bag);
    // A slot the rules do not have.
    for (const slot of [-1, 2, 0.5, Number.NaN]) {
      expect(putInSlot(pair, { item: 'flare', slot, rules: KEYS })).toBe(pair);
    }
  });

  it('never fills more slots than the rules have, nor puts an item in two where each is in one', () => {
    let picked: readonly string[] = [];
    for (const [item, slot] of [
      ['saw', 0],
      ['hook', 1],
      ['flare', 1],
      ['saw', 1],
      ['net', 0],
      ['hook', 5],
    ] as const) {
      picked = putInSlot(picked, { item, slot, rules: KEYS });

      expect(slotProblems(picked, { rules: KEYS, offered: OFFERED })).toEqual([]);
    }
    expect(picked).toEqual(['net', 'saw']);
  });

  it('leaves the list it is given as it was', () => {
    const pair = Object.freeze(['saw', 'hook']);

    expect(putInSlot(pair, { item: 'hook', slot: 0, rules: KEYS })).toEqual(['hook', 'saw']);
    expect(pair).toEqual(['saw', 'hook']);
  });
});

describe('removeFromSlot', () => {
  it('takes the item out of its slot, those after it each moving up one', () => {
    expect(removeFromSlot(['saw', 'hook'], 0)).toEqual(['hook']);
    expect(removeFromSlot(['saw', 'hook'], 1)).toEqual(['saw']);
    expect(removeFromSlot(['net', 'saw', 'net'], 1)).toEqual(['net', 'net']);
  });

  it('may leave fewer than the rules want: what a pick may be is slotProblems', () => {
    const none = removeFromSlot(['saw'], 0);

    expect(none).toEqual([]);
    expect(slotProblems(none, { rules: KEYS, offered: OFFERED })).toEqual([
      { check: 'tooFew', item: null },
    ]);
  });

  it('changes nothing for an empty slot, the same list', () => {
    const one = ['saw'];

    for (const slot of [1, 3, -1, 0.5]) {
      expect(removeFromSlot(one, slot)).toBe(one);
    }
  });
});

describe('swapSlots', () => {
  it('swaps the first two, her keys 1 and 2, or the two given', () => {
    expect(swapSlots(['saw', 'hook'], { rules: KEYS })).toEqual(['hook', 'saw']);
    expect(
      swapSlots(['saw', 'hook', 'net'], { rules: { ...KEYS, max: 3 }, slots: [0, 2] }),
    ).toEqual(['net', 'hook', 'saw']);
  });

  it('is undone by a second swap', () => {
    const pair = ['saw', 'hook'];

    expect(swapSlots(swapSlots(pair, { rules: KEYS }), { rules: KEYS })).toEqual(pair);
  });

  it('changes nothing, the same list, unless both are filled and places mean something', () => {
    const one = ['saw'];
    const bag = ['saw', 'hook'];

    expect(swapSlots(one, { rules: KEYS })).toBe(one);
    expect(swapSlots(bag, { rules: KEYS, slots: [1, 1] })).toBe(bag);
    expect(swapSlots(bag, { rules: BAYS })).toBe(bag);
  });
});
