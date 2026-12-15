import { describe, expect, it } from 'vitest';
import { filesWithRoute } from '@/modules/studio/infra/contentRoute';

describe('the content route', () => {
  it('finds the built files that hold the route', () => {
    expect(
      filesWithRoute([
        { path: 'a.js', text: 'fetch("/__content", { method: "POST" })' },
        { path: 'b.js', text: 'nothing here' },
      ]),
    ).toEqual(['a.js']);
  });
});
