import { describe, expect, it } from 'vitest';
import type { Preferences } from '@/modules/settings/infra/settings.types';
import { choicesToSendUp, isSaved, laterOf } from './preferences';

function saved(at: string | null, theme: Preferences['theme'] = 'dark'): Preferences {
  return { theme, language: 'device', updated_at: at };
}

describe('choicesToSendUp', () => {
  it('sends the choices this browser holds', () => {
    expect(choicesToSendUp({ theme: 'light', language: 'ru' })).toEqual({
      theme: 'light',
      language: 'ru',
    });
  });

  it('leaves out a setting at its default, which is no choice', () => {
    expect(choicesToSendUp({ theme: 'dark', language: 'device' })).toEqual({ theme: 'dark' });
    expect(choicesToSendUp({ theme: 'system', language: 'es' })).toEqual({ language: 'es' });
  });

  it('sends nothing from a browser that holds no choice', () => {
    expect(choicesToSendUp({ theme: 'system', language: 'device' })).toBeNull();
  });
});

describe('isSaved', () => {
  it('tells a saved set from the defaults of an account that saved nothing', () => {
    expect(isSaved(saved('2026-12-16T12:00:00+00:00', 'system'))).toBe(true);
    expect(isSaved(saved(null, 'system'))).toBe(false);
  });
});

describe('laterOf', () => {
  const earlier = saved('2026-12-16T12:00:00+00:00', 'light');
  const later = saved('2026-12-16T12:00:01+00:00', 'dark');

  it('keeps the answer a save made last, whatever order they came in', () => {
    expect(laterOf(earlier, later)).toBe(later);
    expect(laterOf(later, earlier)).toBe(later);
  });

  it('takes the new answer when nothing is kept, or it is as recent', () => {
    expect(laterOf(undefined, earlier)).toBe(earlier);

    const again = saved('2026-12-16T12:00:00+00:00', 'light');

    expect(laterOf(earlier, again)).toBe(again);
  });

  it('takes an answer that says nothing is saved: the account was made again', () => {
    const fresh = saved(null, 'system');

    expect(laterOf(later, fresh)).toBe(fresh);
    expect(laterOf(fresh, earlier)).toBe(earlier);
  });
});
