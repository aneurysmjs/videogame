import { describe, expect, it } from 'vitest';
import { parseHandle } from '@/modules/auth/lib/handle';

describe('parseHandle', () => {
  it('takes 3 to 20 letters, digits, _ and -, kept as typed', () => {
    expect(parseHandle('Ana_G')).toBe('Ana_G');
    expect(parseHandle('7-up')).toBe('7-up');
    expect(parseHandle('abc')).toBe('abc');
    expect(parseHandle('a'.repeat(20))).toBe('a'.repeat(20));
  });

  it('drops the spaces around it', () => {
    expect(parseHandle('  Ana_G ')).toBe('Ana_G');
  });

  it('refuses what the API would', () => {
    for (const raw of ['', 'ab', 'a'.repeat(21), '_ana', '-ana', 'ana g', 'añа', 'ana!', 'ана']) {
      expect(parseHandle(raw)).toBeNull();
    }
  });
});
