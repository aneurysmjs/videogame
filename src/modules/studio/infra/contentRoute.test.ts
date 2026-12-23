import { describe, expect, it } from 'vitest';
import { CONTENT_ROUTE, filesWithRoute, PORTRAIT_ROUTE } from '@/modules/studio/infra/contentRoute';

describe('the content route', () => {
  it('finds the built files that hold the route', () => {
    expect(
      filesWithRoute([
        { path: 'a.js', text: 'fetch("/__content", { method: "POST" })' },
        { path: 'b.js', text: 'nothing here' },
      ]),
    ).toEqual(['a.js']);
  });

  it('holds the portrait route under it, so a build holding that is found too', () => {
    expect(PORTRAIT_ROUTE.startsWith(`${CONTENT_ROUTE}/`)).toBe(true);
    expect(
      filesWithRoute([{ path: 'c.js', text: `fetch(\`${PORTRAIT_ROUTE}?character=moltar\`)` }]),
    ).toEqual(['c.js']);
  });
});
