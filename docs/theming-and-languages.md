# Theming and languages

Moved word for word from [CLAUDE.md](../CLAUDE.md), which keeps the rules most tasks need.

**Theming** is kept in localStorage (and, signed in with an API, on the player's account: see
"Settings"), with no flash of the wrong theme:

- Theme (`'system' | 'light' | 'dark'`, default `'system'`: follow the device's light or dark
  mode) is stored under `preferred-theme` (`src/lib/theme.ts`); `system` is stored as no key at
  all (`saveTheme` removes it). It is **parsed, not cast** (`parseTheme`): it lands as the class
  on `<html>`, and `hidden` would blank the page.
- **`system` is resolved by the stylesheet**: the `dark` variant in `src/styles.css` holds for
  `.dark`, and for `.system` under `prefers-color-scheme: dark`, and the dark tokens are set in
  `:root`'s `@variant dark` block. Pure CSS, so the shell, built with `system`, is right before
  any script runs.
- A theme chosen needs `THEME_BOOT_SCRIPT`, inline in `<head>` (the root's `head().scripts`): it
  puts the saved theme on `<html>` before the first paint. React then reads it with
  `useStoredTheme` (`useSyncExternalStore`: the default while hydrating, then the saved one), and
  `<html>` has `suppressHydrationWarning` because the script may have changed its class.
- Exposed via `ThemeProvider` / `useTheme` (`src/components/providers/ThemeProvider.tsx`) as
  `{ theme, appearance }`: `appearance` is what the page looks like, the device's mode under
  `system` (`useMediaQuery(DARK_SCHEME_QUERY)`), which the header's toggle and the toaster read.
  It only reads: **the one way to change the theme is `useUpdateTheme`** (the settings module),
  which the header's `ToggleTheme` and the settings page both use. Other tabs follow through the
  `storage` event.
- Any new stored preference follows the same pattern: read and **parse** on load (default when
  missing or invalid, or with no storage), save on change. One that only a module uses lives in
  its `infra/` (e.g. `modules/studio/infra/tuning.storage.ts`).
- **The graphics quality** is one (`modules/game/infra/quality.storage.ts`, `lib/quality.ts`;
  phase 4 of the rendering plan): a tier, `low`, `medium` or `high`, stored under
  `preferred-quality` and parsed (`parseQualityTier`). With nothing kept, or something that is
  no tier, it is the device's own: `low` where the main pointer is a finger, `medium`
  everywhere else (`deviceQualityTier`). **Kept in this browser alone, never on the account**:
  what a device can draw is the device's, not the player's, so the API's settings have no field
  for it and the row shows no save status. The player picks it on the Preferences page
  (`QualitySetting`, beside the theme, read with `useQualityTier`); the editor's Renderer
  section writes the same key. **A game reads it as it is made** (`storedQuality`, in the
  engine's chunk), so a pick is in force for the next game and never tears down one being
  played, in this tab or another. What a tier draws: [docs/game/content.md](game/content.md)'s
  "How much of the picture is drawn is a tier". An admin's render scale is the studio's
  (`game-render-scale`, `modules/studio/infra/renderScale.storage.ts`): a number from 0.5 to 2,
  parsed, and no key at all for the tier's own.

**Languages**: English, Spanish and Russian, with **react-i18next**. The `i18n-text` skill has the
rules for adding text; in short:

- Every word a person reads comes from `src/locales/{en,es,ru}.json` (flat keys, sorted) through
  `t()`, or, if only an admin sees it, from the studio's files (below). **Keys are typed** (`src/i18next.d.ts`, from `en.json`): a key not in English fails
  `pnpm typecheck`. `src/lib/i18n.test.ts` holds Spanish and Russian to English's keys, each
  language's plural forms (`ru`: `_one`, `_few`, `_many`, `_other`) and the same `{{names}}`.
- **One instance per language** (`getI18n(locale)`, `src/lib/i18n.ts`, the files bundled and
  ready at once); the root hands the player's to `I18nextProvider` and sets `<html lang>`.
  Changing language hands down another instance: no global is changed.
- **Text that ships with a chunk of its own** is a namespace in its own files, never in
  `src/locales/`. The studio's is `studio` (`src/modules/studio/locales/{en,es,ru}.json`):
  everything only an admin sees (the editor, the workbench, the physics debug view, what frames
  cost, the slider rows and their units), about 480 keys a language. A key a player's page uses
  too stays in `src/locales/` (`common.none`, `game.pause.title`).
  - `addMessages(namespace, messages)` (`src/lib/i18n.ts`) adds it to every language's
    instance, made already or to come, as its chunk loads. Each instance has a store of its
    own, so it never reaches `RESOURCES`.
  - The studio reads it with `useStudioTranslation()` (in a component), `studioT(locale)`
    (outside one: tests, checks over a table) and `<Trans ns={STUDIO_NAMESPACE}>`. Its `t`
    reads `src/locales/` too for a key the studio's files lack (`fallbackNS`); the files' `t`
    never reads the studio's. Keys are typed in `src/i18next.d.ts` (a type import only,
    erased); keys as data are `StudioMessageKey`.
  - The same test holds it to the same rules, keeps its keys out of `src/locales/`, and pins
    the fallback both ways.
- **The choice is a stored preference**, like the theme (`src/lib/locale.ts`): picked on the
  settings page or in the account menu (both through the settings module's `useUpdateLanguage`),
  kept in localStorage (`preferred-locale`), parsed, followed by other tabs. A player picks a
  language or `device` (`LanguageChoice`), which forgets the choice (`saveLanguage` removes the
  key). With none, the browser's languages (`navigator.languages`: `es-CO` is `es`), else
  English. `useStoredLocale` reads the language to show; the prerendered shell and the first
  render are English.
- **Text kept as data holds keys**: a slider row's `label` and `hint` (`TUNING_FIELDS`,
  `HOLD_FIELDS`, `WEAPON_FIELDS`, `CAMERA_FIELDS`) are keys of the studio's text that
  `SettingSlider` translates, with the unit (`units.*`); a test holds every row to the studio's
  files. Maps of options are `Record<…, MessageKey>` (`StudioMessageKey` in the studio).
- **Not translated**: content (a definition's `label`, file, clip and sound names), and the
  checks' reports (`checkModel`, `contentProblems`, `clipProblems`), which the Node scripts print
  and the tests read.
- Tests render English (`config/vitest/setup.ts` registers that instance) and assert English
  text; another language is tested inside `<I18nextProvider i18n={getI18n('ru')}>`.

## Writing text in the code

Taken from the `i18n-text` skill, which now only writes the locale files: this is what the code
around them follows.

- **Pick a flat key** under its area's prefix, lowercase, dot-separated, `snake_case` last part
  saying what it is for. Search both sets of files for an existing key before inventing one.
  - In `src/locales/`: `common.*` (generic words: `common.close`, `common.loading`,
    `common.none`), `app.*` (header, 404, theme toggle), `menu.*` (account menu), `auth.*`
    (sign-in), `home.*` (landing), `game.*` (HUD, pause menu, controls, loading, exit screen),
    `board.*` (the leaderboard), `settings.*` (the settings pages), `loadout.*` (the loadout
    screen: its words, its groups, its stats and their units, a pick's problems)
  - In the studio's files: `editor.*` (the editor's sidebar, sounds, Export / Save to project),
    `workbench.*` (`workbench.assets.*`, `workbench.fit.*`, `workbench.camera.*`,
    `workbench.arena.*`), `game.stats.*` and `game.toolbar.editor` (the admin's game), `units.*`
    and `common.reset_to` / `common.reset_setting` (the sliders), and the slider rows:
    `tuning.<group>.<key>.label` / `.hint` (`TUNING_FIELDS`), `weapon.hold.<key>.label` / `.hint`
    (`HOLD_FIELDS`), `weapon.design.<key>.label` / `.hint` (`WEAPON_FIELDS`),
    `camera.<key>.label` / `.hint` (`CAMERA_FIELDS`)
- **Use it**: `const { t } = useTranslation();` (in the studio, `useStudioTranslation()`), then
  `<p>{t('key')}</p>`, `aria-label={t('key')}` (also `title`, `alt`, `placeholder`),
  `cond ? t('a') : t('b')`.
- **Interpolation**: `{{name}}` in the text, `t('key', { name })`.
- **Counted text uses plurals**, never `count === 1 ? … : …`: `t('key', { count })`, with one key
  per form each language's rules have.
- **Text kept as data** (a constant outside a component, a table of rows) can't call `t()`: keep
  **keys** there, and translate in render: `Record<EnemyMode, MessageKey>`, then
  `t(MODE_KEYS[mode])` (`StudioMessageKey` in the studio). A slider row's `label` and `hint` are
  keys of the studio's text, which `SettingSlider` translates. A zod message a form shows is a
  key: `<FieldError errors={[{ message: t(key) }]} />`.
- **`t` shadowing**: a `.map((t) => …)` hides the translation `t`: rename the item.
- **Tests** render English: assert the English text. Where a test takes a label from a row,
  translate it: `studioT('en')(row.label as StudioMessageKey)` (`getI18n('en').t(key)` for a
  shared key). Another language: render inside `<I18nextProvider i18n={getI18n('ru')}>`.
- **Then hand the text to the `i18n-text` skill**: each key, its English, and who sees it. It
  writes Spanish and Russian into the three files and runs the locale test; the code's
  `pnpm typecheck` then catches a key the files lack.
