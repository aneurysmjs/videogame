import 'i18next';
import type en from '@/locales/en.json';
// Only its type: erased, so nothing of the studio ships with this.
// oxlint-disable-next-line no-restricted-imports
import type studio from '@/modules/studio/locales/en.json';

// Keys are checked: `t('a.key.not.in.en.json')` fails `pnpm typecheck`. English is the reference;
// a test keeps the other files to the same keys. `studio` is the studio's own text, added to the
// instances as the studio loads (`useStudioTranslation`), so it is never in a player's page; its
// `t` reads the files' own keys too (`fallbackNS`), which the files' `t` never reads of it.
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    fallbackNS: 'translation';
    resources: { translation: typeof en; studio: typeof studio };
    keySeparator: false;
    nsSeparator: false;
  }
}
