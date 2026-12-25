# Translating Atria

You only need to edit text files. English is the original, and a text that is not translated yet
appears in English, so an incomplete translation is welcome.

## Without installing anything

All you need is a free GitHub account and a browser. GitHub makes the copy and the pull request for
you.

1. Open [`src/locales`](https://github.com/Panahifarah/atria/tree/main/src/locales).
2. To fix or finish a language that is there, open its file, such as `fa.json`, and press the pencil
   button, **Edit this file**. To start a new one, open `en.json`, copy all of it, go back, choose
   **Add file**, **Create new file**, name it after your language, such as `azb.json`, and paste.
3. Change only the text on the right of each line, between the quotes:

   ```json
   "settings": "Settings",
   ```

   becomes, in Persian, `"settings": "تنظیمات",`. Leave the left side, the quotes, the comma at the
   end, and anything in braces such as `{name}`, as they are. Leave a line in English if you are not
   sure; it can be done later.

4. Press **Commit changes…**, then **Propose changes**, then **Create pull request**. Say in a sentence
   what you translated.

The checks on the pull request tell you if a line was broken, and say which. For a new language,
the check "every locale file is listed in index.ts" fails until the language is added to Atria's
list, which takes code: that part is done for you in the same pull request. Anyone who knows the
language can then read it there and suggest a better word.

If even that is too much, open a [translation issue](https://github.com/Panahifarah/atria/issues/new?template=translation.yml)
and write the texts there, or say which text is wrong.

## Add a language

1. Copy `src/locales/en.json` to a file named after the
   [language tag](https://www.w3.org/International/questions/qa-choosing-language-tags): `de.json`, or
   `pt-BR.json` if the region matters.
2. Translate the values. Keep the keys, `%s` and everything in braces, such as `{name}`, but move them
   to where your language needs them. Leave out lines you are not sure about.
3. Add the language to `src/locales/index.ts`:

   ```ts
   import de from './de.json' with { type: 'json' };

   export const LOCALES = { en, de, fa };
   ```

   For a tag with a hyphen, write `'pt-BR': ptBR`.

4. Run `npm ci` once, then `npm run check`. It reports wrong keys and placeholders, and lists what is
   still missing.
5. Run `npm run dev`, load `dist/chromium` as an unpacked extension, and choose your language under
   **Settings**, **Appearance**. Look for texts that are cut off.

The language names itself, and Arabic, Hebrew, Persian, Urdu and other right-to-left languages turn the
interface around without further work.

## Iranian Azerbaijani

Its tag is `azb`. Atria has it in `src/locales/azb.json` and in `"azb"` in each included plugin's
`plugin.json`, and the tests keep it complete, like Persian. The first version is a draft that needs
someone who speaks it to read it: if a word sounds wrong or not how people say it, correct it there.
It is written in Persian letters and reads right to left.

- `"language.name"` is what the language calls itself in the list of languages, `"تۆرکجه"`.
  Browsers do not know its name.
- City names in the Clock and holiday names in the Calendar are spelled as in Persian, the way the
  official calendar names them. Change any that Iranian Azerbaijani writes differently.
- Dates and numbers follow Persian, with Persian digits and the solar calendar's month names, because
  browsers have none for Iranian Azerbaijani yet.
- The browser shows the extension's description in English, because browsers do not offer
  Iranian Azerbaijani for extensions.

## The included plugins

Each one has its own translations, because a plugin cannot use Atria's:

- `plugins/*/plugin.json`, under `locales` and your language: the name, the description, the
  settings, and under `texts` everything the plugin shows itself. The English is at the top of the
  file. A text with forms such as `"one"` and `"other"` depends on a number: give the forms your
  language uses, and always `"other"`.

## Style

- Write the way people speak: short, friendly and without technical words.
- Use the words your language's version of Firefox or Chrome uses for "tab", "bookmark" and "settings".
- Use the same word for the same thing everywhere.

## Fonts

Atria brings letters for Western European languages and for Arabic script. Others use a font of your
system. If that looks wrong, say so in the pull request: the fonts are in `src/ui/font.css`.

## Not translated

Messages for plugin authors, such as a mistake in `plugin.json`, stay in English so that they can be
searched for.
