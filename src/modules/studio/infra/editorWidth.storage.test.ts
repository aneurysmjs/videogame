import { afterEach, describe, expect, it } from 'vitest';
import {
  EDITOR_WIDTH_STORAGE_KEY,
  loadEditorWidth,
  saveEditorWidth,
} from '@/modules/studio/infra/editorWidth.storage';
import { EDITOR_WIDTH } from '@/modules/studio/lib/editorWidth';

describe('editor width storage', () => {
  afterEach(() => localStorage.clear());

  it('starts at the initial width with nothing saved', () => {
    expect(loadEditorWidth(1600)).toBe(EDITOR_WIDTH.initial);
  });

  it('gives back a saved width', () => {
    saveEditorWidth(480);

    expect(loadEditorWidth(1600)).toBe(480);
  });

  it('fits a saved width to a narrower window than it was saved in', () => {
    saveEditorWidth(700);

    expect(loadEditorWidth(900)).toBe(900 - EDITOR_WIDTH.gameRoom);
  });

  it('gives the initial width for something saved that is not a width', () => {
    localStorage.setItem(EDITOR_WIDTH_STORAGE_KEY, 'wide');

    expect(loadEditorWidth(1600)).toBe(EDITOR_WIDTH.initial);
  });
});
