import { afterEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod';
import { type SavedPicks, savedPicksSchema } from '@/modules/loadout/infra/loadout.schema';
import {
  parsePicks,
  PICKS_STORAGE_KEY,
  readLastCharacter,
  readPick,
  saveLastCharacter,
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
    savePick({
      character: 'player',
      weapons: ['laser', 'compact-gun'],
      drones: ['sentinel', 'sentinel'],
    });

    expect(kept()).toEqual({
      version: 1,
      picks: { player: { weapons: ['laser', 'compact-gun'], drones: ['sentinel', 'sentinel'] } },
    });
    expect(savedPicksSchema.safeParse(kept()).success).toBe(true);
    expect(readPick('player')).toEqual({
      weapons: ['laser', 'compact-gun'],
      drones: ['sentinel', 'sentinel'],
    });
  });

  it('keeps the other characters’ picks that parse, and drops one that does not', () => {
    keep({ version: 1, picks: { other: { weapons: ['rifle'] }, broken: { weapons: 3 } } });

    savePick({ character: 'player', weapons: [], drones: [] });

    expect(kept()).toEqual({
      version: 1,
      picks: { other: { weapons: ['rifle'] }, player: { weapons: [], drones: [] } },
    });
  });

  it('writes over a version this code does not know', () => {
    keep({ version: 7, picks: { other: { weapons: ['rifle'] } } });

    savePick({ character: 'player', weapons: ['laser'], drones: [] });

    expect(kept()).toEqual({ version: 1, picks: { player: { weapons: ['laser'], drones: [] } } });
  });

  it('keeps nothing, and throws nothing, without storage', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });

    expect(() => savePick({ character: 'player', weapons: ['laser'], drones: [] })).not.toThrow();
    expect(localStorage.getItem(PICKS_STORAGE_KEY)).toBeNull();
  });
});

describe('the character picked last', () => {
  it('is none with nothing kept, and in a value of the shape before it (no character)', () => {
    expect(readLastCharacter()).toBeNull();

    keep({ version: 1, picks: { player: { weapons: ['laser'] } } });

    expect(readLastCharacter()).toBeNull();
    expect(readPick('player')).toEqual({ weapons: ['laser'] });
  });

  it('is kept as it is picked, beside the picks, which it leaves alone', () => {
    keep({ version: 1, picks: { player: { weapons: ['laser'] }, moltar: { weapons: ['rifle'] } } });

    saveLastCharacter('moltar');

    expect(readLastCharacter()).toBe('moltar');
    expect(kept()).toEqual({
      version: 1,
      character: 'moltar',
      picks: { player: { weapons: ['laser'] }, moltar: { weapons: ['rifle'] } },
    });
    expect(savedPicksSchema.safeParse(kept()).success).toBe(true);
  });

  it('stays as a pick is saved: saving a pick drops neither field', () => {
    saveLastCharacter('moltar');

    savePick({ character: 'moltar', weapons: ['laser'], drones: [] });
    savePick({ character: 'player', weapons: ['rifle'], drones: [] });

    expect(kept()).toEqual({
      version: 1,
      character: 'moltar',
      picks: {
        moltar: { weapons: ['laser'], drones: [] },
        player: { weapons: ['rifle'], drones: [] },
      },
    });
  });

  it('is none for a bad value, which loses itself alone: the picks still read', () => {
    for (const character of ['', 'x'.repeat(65), 7, null, ['moltar']]) {
      keep({ version: 1, character, picks: { player: { weapons: ['laser'] } } });

      expect(readLastCharacter()).toBeNull();
      expect(readPick('player')).toEqual({ weapons: ['laser'] });
    }

    savePick({ character: 'player', weapons: ['rifle'], drones: [] });

    expect(kept()).toEqual({ version: 1, picks: { player: { weapons: ['rifle'], drones: [] } } });
  });

  it('is none in a version this code does not know, which saving it writes over', () => {
    keep({ version: 2, character: 'moltar', picks: { moltar: { weapons: ['rifle'] } } });

    expect(readLastCharacter()).toBeNull();

    saveLastCharacter('player');

    expect(kept()).toEqual({ version: 1, character: 'player', picks: {} });
  });

  it('is none, and throws nothing, without storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });

    expect(() => saveLastCharacter('moltar')).not.toThrow();
    expect(readLastCharacter()).toBeNull();
  });
});

describe('her drones in a pick', () => {
  it('are left out of a pick kept before drones were picked, which reads as it was', () => {
    keep({ version: 1, picks: { player: { weapons: ['laser'] } } });

    expect(readPick('player')).toEqual({ weapons: ['laser'] });
  });

  it('read as kept: a type more than once, up to 16, more than any character flies now', () => {
    const sixteen = Array.from({ length: 16 }, () => 'sentinel');
    keep({ version: 1, picks: { player: { weapons: ['laser'], drones: sixteen } } });

    expect(readPick('player')).toEqual({ weapons: ['laser'], drones: sixteen });
  });

  it('read as none picked when they do not parse, her weapons still read', () => {
    for (const drones of [Array.from({ length: 17 }, () => 'sentinel'), [''], 'sentinel', [7]]) {
      keep({ version: 1, picks: { player: { weapons: ['laser'], drones } } });

      expect(readPick('player')).toEqual({ weapons: ['laser'] });
    }
  });
});

describe('a pick with her drones, read by the code deployed before them', () => {
  /** The pick's schema that code reads with (main at a70495c), copied rather than imported. */
  const DEPLOYED_PICK = z.object({ weapons: z.array(z.string().min(1).max(64)).max(16) });

  it('reads as the same version, her weapons as they were: the pick ignores the field', () => {
    savePick({
      character: 'player',
      weapons: ['laser', 'rifle'],
      drones: ['sentinel', 'sentinel'],
    });
    const { version, picks } = kept() as SavedPicks;

    expect(version).toBe(1);
    expect(DEPLOYED_PICK.parse(picks.player)).toEqual({ weapons: ['laser', 'rifle'] });
  });
});

describe('a value with the character picked last, read by the code deployed before it', () => {
  /**
   * The schemas that code reads with (main at dc22ba7, before phase 5 of the character system),
   * copied rather than imported, so a change here cannot change them.
   */
  const DEPLOYED_ENVELOPE = z.object({
    version: z.literal(1),
    picks: z.record(z.string(), z.unknown()),
  });
  const DEPLOYED_PICK = z.object({ weapons: z.array(z.string().min(1).max(64)).max(16) });

  it('reads as the same version, every pick as it was: its envelope ignores the field', () => {
    savePick({ character: 'player', weapons: ['laser'], drones: ['sentinel', 'sentinel'] });
    saveLastCharacter('moltar');
    savePick({
      character: 'moltar',
      weapons: ['rifle', 'launcher'],
      drones: ['sentinel', 'sentinel'],
    });

    const envelope = DEPLOYED_ENVELOPE.parse(kept());

    expect(DEPLOYED_PICK.parse(envelope.picks.player)).toEqual({ weapons: ['laser'] });
    expect(DEPLOYED_PICK.parse(envelope.picks.moltar)).toEqual({ weapons: ['rifle', 'launcher'] });
  });
});
