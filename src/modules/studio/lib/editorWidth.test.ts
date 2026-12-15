import { describe, expect, it } from 'vitest';
import { clampEditorWidth, EDITOR_WIDTH } from '@/modules/studio/lib/editorWidth';

describe('clampEditorWidth', () => {
  const room = 1600;

  it('keeps a width within its limits, in whole pixels', () => {
    expect(clampEditorWidth({ width: 400.4, room })).toBe(400);
    expect(clampEditorWidth({ width: 100, room })).toBe(EDITOR_WIDTH.min);
    expect(clampEditorWidth({ width: 5000, room })).toBe(EDITOR_WIDTH.max);
  });

  it('leaves the game its room in a narrower window', () => {
    expect(clampEditorWidth({ width: 700, room: 900 })).toBe(900 - EDITOR_WIDTH.gameRoom);
  });

  it('never goes below its minimum, even in a window too narrow for both', () => {
    expect(clampEditorWidth({ width: 400, room: 400 })).toBe(EDITOR_WIDTH.min);
  });

  it('gives the initial width for something that is not a width', () => {
    expect(clampEditorWidth({ width: Number.NaN, room })).toBe(EDITOR_WIDTH.initial);
    expect(clampEditorWidth({ width: Infinity, room })).toBe(EDITOR_WIDTH.initial);
  });
});
