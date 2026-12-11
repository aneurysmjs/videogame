import { describe, expect, it } from 'vitest';
import { SOUND_FILES, soundFilesByName, soundLabel } from '@/modules/game/infra/soundFiles';

describe('soundFilesByName', () => {
  it('names each file by its name alone, in order', () => {
    expect(
      soundFilesByName({
        '../assets/sounds/b.wav': '/b-1.wav',
        '../assets/sounds/a.mp3': '/a-2.mp3',
      }),
    ).toEqual({ 'a.mp3': '/a-2.mp3', 'b.wav': '/b-1.wav' });
  });

  it('finds the recordings in the sounds folder, the enemy voice among them', () => {
    expect(Object.keys(SOUND_FILES)).toContain('enemy-type-2_voice-1.mp3');
    expect(Object.keys(SOUND_FILES)).toContain('enemy-shot.wav');
  });
});

describe('soundLabel', () => {
  it('is the name without its extension', () => {
    expect(soundLabel('enemy-type-2_voice-1.mp3')).toBe('enemy-type-2_voice-1');
  });
});
