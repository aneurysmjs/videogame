import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
// Registers the default language's instance (English), so a component rendered in a test with no
// provider shows its English text, as tests expect.
import '@/lib/i18n';

// Node 25+ ships its own Web Storage on `globalThis`, and without `--localstorage-file` it is
// `undefined` — shadowing jsdom's, so every `localStorage.getItem` in a test throws. Put jsdom's back.
declare const jsdom: { window: Window } | undefined;

for (const name of ['localStorage', 'sessionStorage'] as const) {
  if (typeof jsdom !== 'undefined' && globalThis[name] == null) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: jsdom.window[name],
    });
  }
}

// runs a clean after each test case (e.g. clearing jsdom)
afterEach(() => {
  cleanup();
});
