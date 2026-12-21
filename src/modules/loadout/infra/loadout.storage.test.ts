import { afterEach, describe, expect, it, vi } from 'vitest';
import { savedPicksSchema } from '@/modules/loadout/infra/loadout.schema';
import {
  parsePicks,
  PICKS_STORAGE_KEY,
  readPick,
  savePick,
} from '@/modules/loadout/infra/loadout.storage';

const kept = () => JSON.parse(localStorage.getItem(PICKS_STORAGE_KEY) ?? 'null') as unknown;
const keep = (value: unknown) => localStorage.setItem(PICKS_STORAGE_KEY, JSON.stringify(value));

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('the picks kept', () => {
  it('are none for nothing kept, no JSON, or a version this code does not know', () => {
    expect(parsePicks(null)).toEqual({});
    expect(parsePicks('')).toEqual({});
    expect(parsePicks('{nope')).toEqual({});
    expect(parsePicks(JSON.stringify({ version: 2, picks: { a: { weapons: [] } } }))).toEqual({});
    expect(parsePicks(JSON.stringify({ picks: {} }))).toEqual({});
    expect(parsePicks(JSON.stringify(['laser']))).toEqual({});
  });

  it('are each character’s, by her id', () => {
    const picks = { player: { weapons: ['laser'] }, other: { weapons: [] } };

    expect(parsePicks(JSON.stringify({ version: 1, picks }))).toEqual(picks);
  });
});

describe('reading a character’s pick', () => {
  it('is none with nothing kept', () => {
    expect(readPick('player')).toBeNull();
  });

  it('is hers as kept, not checked against the content', () => {
    keep({ version: 1, picks: { player: { weapons: ['laser', 'gone'] } } });

    expect(readPick('player')).toEqual({ weapons: ['laser', 'gone'] });
    expect(readPick('other')).toBeNull();
  });

  it('is none for a pick that does not parse, and another’s still parses', () => {
    keep({ version: 1, picks: { player: { weapons: 'laser' }, other: { weapons: ['laser'] } } });

    expect(readPick('player')).toBeNull();
    expect(readPick('other')).toEqual({ weapons: ['laser'] });
  });

  it('is none for too many weapons or an empty id', () => {
    keep({
      version: 1,
      picks: { many: { weapons: Array.from({ length: 17 }, () => 'x') }, blank: { weapons: [''] } },
    });

    expect(readPick('many')).toBeNull();
    expect(readPick('blank')).toBeNull();
  });

  it('is none without storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    expect(readPick('player')).toBeNull();
  });
});

describe('saving a pick', () => {
  it('keeps it under its character, in the shape written, versioned', () => {
    savePick({ character: 'player', weapons: ['laser', 'compact-gun'] });

    expect(kept()).toEqual({
      version: 1,
      picks: { player: { weapons: ['laser', 'compact-gun'] } },
    });
    expect(savedPicksSchema.safeParse(kept()).success).toBe(true);
    expect(readPick('player')).toEqual({ weapons: ['laser', 'compact-gun'] });
  });

  it('keeps the other characters’ picks that parse, and drops one that does not', () => {
    keep({ version: 1, picks: { other: { weapons: ['rifle'] }, broken: { weapons: 3 } } });

    savePick({ character: 'player', weapons: [] });

    expect(kept()).toEqual({
      version: 1,
      picks: { other: { weapons: ['rifle'] }, player: { weapons: [] } },
    });
  });

  it('writes over a version this code does not know', () => {
    keep({ version: 7, picks: { other: { weapons: ['rifle'] } } });

    savePick({ character: 'player', weapons: ['laser'] });

    expect(kept()).toEqual({ version: 1, picks: { player: { weapons: ['laser'] } } });
  });

  it('keeps nothing, and throws nothing, without storage', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });

    expect(() => savePick({ character: 'player', weapons: ['laser'] })).not.toThrow();
    expect(localStorage.getItem(PICKS_STORAGE_KEY)).toBeNull();
  });
});
