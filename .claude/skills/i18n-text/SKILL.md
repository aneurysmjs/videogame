---
name: i18n-text
description: >-
  Writes visible text into the app's locale files, in English, Spanish and Russian. Call it once
  the code reads the text with `t('key')`, with every key, its English text, and whether only an
  admin sees it (the studio's files) or a player can (src/locales/). It sees nothing else of the
  conversation. It adds, changes or moves each key in the three files of its set, sorted, and
  runs the locale test.
argument-hint: '[key = "English text" (admin only?); …]'
context: fork
agent: general-purpose
model: haiku
background: false
---

# Write visible text into the locale files

ARGUMENTS gives keys, each with its English text and whether only an admin sees it. Put each in
English, Spanish and Russian, then check them. You see nothing but ARGUMENTS and this file: if a
key comes without its English text, or without saying who sees it, say so and stop.

## The files

- A player can see it, or both a player and an admin use it: `src/locales/{en,es,ru}.json`.
- Only an admin sees it (the editor, the workbench, the studio): `src/modules/studio/locales/`,
  the same three names.
- Flat keys (`area.thing.what`), each in one set only, sorted. **Never read a whole locale file**
  (the studio's Russian one is 48 KB): look keys up with `grep -n`.

## Steps

1. Look each key up in both sets' `en.json` (`grep -n '"game.controls.' src/locales/en.json`).
   One already there is changed, not added again; one in the other set is moved.
2. Write the Spanish and the Russian (Voice, below). A counted text has a key per plural form,
   each saying `{{count}}`: `en` `_one`, `_other`; `es` `_one`, `_many`, `_other`; `ru` `_one`,
   `_few`, `_many`, `_other`. Every `{{name}}` in the English is in each language.
3. Write the changes to a temporary JSON file outside the repo, `{ "en": {…}, "es": {…}, "ru": {…} }`
   (`null` takes a key out), and apply them to the set's folder with this command, which keeps
   the files sorted and laid out as they are:

   ```sh
   node -e '
   const fs = require("fs");
   const [dir, patch] = process.argv.slice(1);
   const changes = JSON.parse(fs.readFileSync(patch, "utf8"));
   for (const lang of ["en", "es", "ru"]) {
     const file = `${dir}/${lang}.json`;
     const text = JSON.parse(fs.readFileSync(file, "utf8"));
     for (const [key, value] of Object.entries(changes[lang] ?? {})) {
       if (value === null) delete text[key];
       else text[key] = value;
     }
     const sorted = Object.fromEntries(Object.keys(text).sort().map((key) => [key, text[key]]));
     fs.writeFileSync(file, JSON.stringify(sorted, null, 2) + "\n");
   }' <the set's folder> <the temporary file>
   ```

   A key moved between sets is a `null` in one folder's patch and the text in the other's.

4. Run `pnpm test:unit run src/lib/i18n.test.ts` and fix what it reports. Nothing else: the
   pre-push hook runs the rest.
5. Answer in a few lines: each key added, changed or moved, with its three texts.

## Voice

- Keep the English as given: the copy is deliberate, and tests assert it.
- **Spanish**: neutral Latin American, `tú`, sentence case.
- **Russian**: imperatives in the polite plural (`Нажмите`, `Перетащите`), sentence case, « » for
  quotes, `…` for an ellipsis. Game words as Russian players know them (`враг`, `дрон`,
  `патруль`, `лазер`); units `м`, `м/с`, `с`.
- About as long as the English: the sidebar and the HUD are narrow.
- Never translate a name: a definition's `label`, a file, clip or sound name, a key on the
  keyboard (`Esc`, `WASD`), a unit's symbol in a table, the product's name.
