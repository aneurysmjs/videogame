---
name: i18n-text
description: >-
  Use when adding or editing any component, page, dialog, or feature that shows
  user-facing text in this app — labels, buttons, headings, tooltips, toasts,
  dropdown options, slider rows (TUNING_FIELDS, HOLD_FIELDS, WEAPON_FIELDS, CAMERA_FIELDS),
  empty-state / status / error messages, aria-labels. The app is
  internationalized (react-i18next, locales `en`, `es`, `ru`); never hardcode
  display strings. This skill adds the text to ALL THREE locale files and
  renders it via `t()` so the UI stays translatable. Trigger it whenever you
  write or change a visible string in a .tsx component or a table of rows.
---

# Add translatable text (i18n)

The app is internationalized with **react-i18next**. The default locale is **`en`**; the
supported ones are **`en`**, **`es`** and **`ru`**. Every user-facing string comes from the locale
files through `t()`: never hardcode display text in a component.

## Where things live

- `src/locales/en.json`, `es.json`, `ru.json`: **flat keys**, sorted
  (`"menu.sign_out": "Sign out"`). English is the reference. Every page loads them: the text a
  player can see.
- `src/lib/i18n.ts`: one i18next instance per language (`getI18n(locale)`), the files bundled;
  `MessageKey` (a key of `en.json`), for text kept as data.
- `src/lib/locale.ts`: `SUPPORTED_LOCALES`, `LOCALE_NAMES` (each language in its own words),
  and the player's choice, **in localStorage** (`preferred-locale`), parsed like the theme. No
  choice: the browser's languages (`navigator.languages`), else English. There is no server, so
  no cookie.
- `src/hooks/useStoredLocale.ts` → the root's `<I18nextProvider i18n={getI18n(locale)}>` and
  `<html lang>`. The language is picked in the account menu (`AccountMenu`, signed in only).
- `src/i18next.d.ts`: **keys are typed.** `t('a.key.not.in.en.json')` fails `pnpm typecheck`.
- **The studio's own text** (`src/modules/studio/locales/{en,es,ru}.json`, namespace `studio`):
  everything only an admin sees (the editor, the workbench, the physics debug view, the stats,
  the slider rows and their units). It ships only in the studio's chunks, never in a player's
  page. **Text only an admin sees goes there**; text a player can see goes in `src/locales/`,
  and so does a key both use.
  - In a component: `const { t } = useStudioTranslation();` (`studio/hooks/`, which adds the
    text to every instance as it loads, through `addMessages`). Its `t` reads the studio's keys,
    and the shared ones for a key the studio's files lack (`common.none`).
  - Outside a component (a test, a check over a table): `studioT(locale)`. `<Trans>`: add
    `ns={STUDIO_NAMESPACE}`. Keys as data: `StudioMessageKey`.

## Steps for each new or changed visible string

1. **Pick a flat key** under its area's prefix, lowercase, dot-separated, `snake_case` last part
   saying what it is for:
   - In `src/locales/`: `common.*` (generic words: `common.close`, `common.loading`,
     `common.none`), `app.*` (header, 404, theme toggle), `menu.*` (account menu), `auth.*`
     (sign-in), `home.*` (landing), `game.*` (HUD, pause menu, controls, loading, exit screen),
     `board.*` (the leaderboard), `settings.*` (the settings pages)
   - In the studio's files: `editor.*` (the editor's sidebar, sounds, Export / Save to
     project), `workbench.*` (`workbench.assets.*`, `workbench.fit.*`, `workbench.camera.*`,
     `workbench.arena.*`), `game.stats.*` and `game.toolbar.editor` (the admin's game),
     `units.*` and `common.reset_to` / `common.reset_setting` (the sliders), and the slider
     rows: `tuning.<group>.<key>.label` / `.hint` (`TUNING_FIELDS`), `weapon.hold.<key>.label`
     / `.hint` (`HOLD_FIELDS`), `weapon.design.<key>.label` / `.hint` (`WEAPON_FIELDS`),
     `camera.<key>.label` / `.hint` (`CAMERA_FIELDS`)

   Search both sets of files for an existing key before inventing one.

2. **Add it to all three files of its set**, `en.json`, `es.json` and `ru.json`, at its place in
   the sort. A test fails when they do not have the same keys.

3. **Use it:**
   - `import { useTranslation } from 'react-i18next';`, then `const { t } = useTranslation();`
     (in the studio: `useStudioTranslation`, see above)
   - JSX text: `<p>{t('key')}</p>`; attributes: `aria-label={t('key')}` (also `title`, `alt`,
     `placeholder`); expressions: `cond ? t('a') : t('b')`.

4. **Interpolation**: `{{name}}` in the text, `t('key', { name })`. Every language fills in the
   same names (a test checks).

5. **Counted text uses plurals**, never `count === 1 ? … : …`: `t('key', { count })` with one key
   per form each language's rules have (a test checks):
   - `en`: `key_one`, `key_other`
   - `es`: `key_one`, `key_many`, `key_other`
   - `ru`: `key_one`, `key_few`, `key_many`, `key_other` (1, 21 → one; 2–4, 22 → few; 5–20 → many)

   Every form says `{{count}}`, English's `_one` too: Russian's `one` is also 21, 31….

6. **Text kept as data** (a constant outside a component, a table of rows) can't call `t()`: keep
   **keys** there, and translate in render:
   - a map of options: `const MODE_KEYS: Record<EnemyMode, MessageKey> = { … }`, then
     `t(MODE_KEYS[mode])` (`StudioMessageKey` in the studio);
   - a slider row's `label` and `hint` are keys of the studio's text, which `SettingSlider`
     translates (with its unit, from `units.*`). A test holds every row's keys to the studio's
     files.
   - A zod message a form shows is a key: `<FieldError errors={[{ message: t(key) }]} />`.

7. **`t` shadowing**: a `.map((t) => …)` hides the translation `t`: rename the item.

## Do NOT translate

- **Content** is data: a definition's `label` ("Soldier", "Runner"), file, clip and sound names, folder
  paths. They show as the files have them.
- **The checks' reports** (`checkModel`, `contentProblems`, `clipProblems`, the content schemas'
  errors) are also printed by the Node scripts and read by tests: they stay English.
- `console.*` messages, route paths, test ids, `className` / `data-*`, keys of keyboard
  shortcuts (`Esc`, `WASD` as keys), units' symbols in the tables, the product name.
- `LOCALE_NAMES`: each language is named in itself.

## Voice

- Keep the English as it is when moving existing text into `en.json`: the copy is deliberate,
  and the tests assert it.
- **Spanish**: neutral Latin American, `tú`, sentence case.
- **Russian**: imperatives in the polite plural (`Нажмите`, `Перетащите`), sentence case,
  « » for quotes, `…` for an ellipsis. Game words as Russian players know them (`враг`, `дрон`,
  `патруль`, `лазер`); units `м`, `м/с`, `с`.
- Keep each translation about as long as the English: the sidebar and the HUD are narrow.

## Tests

Components render in **`en`** in unit tests (`config/vitest/setup.ts` registers the English
instance), so assert the **English** text: `getByRole('button', { name: 'Sign out' })`. Where a
test takes a label from a row, translate it: `studioT('en')(row.label as StudioMessageKey)`
(`getI18n('en').t(key)` for a shared key). To test another language, render inside
`<I18nextProvider i18n={getI18n('ru')}>`.

## Verify

```
pnpm typecheck   # unknown keys fail here
pnpm lint
pnpm fmt
pnpm test:unit run src/lib/i18n.test.ts   # same keys, plural forms, {{names}} in every file
```

## Minimal example

`en.json`: `"game.score_one": "{{count}} enemy down"`, `"game.score_other": "{{count}} enemies down"`
`es.json`: `"game.score_one": "{{count}} enemigo abatido"`, `_many` and `_other`: `"{{count}} enemigos abatidos"`
`ru.json`: `_one`: `"{{count}} враг повержен"`, `_few`: `"{{count}} врага повержено"`, `_many` / `_other`: `"{{count}} врагов повержено"`

```tsx
import { useTranslation } from 'react-i18next';

export function Score({ down }: ScoreProps) {
  const { t } = useTranslation();
  return <p>{t('game.score', { count: down })}</p>;
}
```
