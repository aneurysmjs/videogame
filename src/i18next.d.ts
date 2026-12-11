import 'i18next';
import type en from '@/locales/en.json';

// Keys are checked: `t('a.key.not.in.en.json')` fails `pnpm typecheck`. English is the reference;
// a test keeps the other files to the same keys.
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof en };
    keySeparator: false;
    nsSeparator: false;
  }
}
