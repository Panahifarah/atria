<div align="center">

<img src="assets/icon.svg" alt="" width="96" height="96">

# Atria

**Your space, redefined.**

A minimal, extensible new tab page: a sky, a search bar, and only what you choose to add.

<a href="https://chromewebstore.google.com/detail/atria/hplogaoampnoipmmpfgkpdbedaakikaf"><img src="docs/badges/chrome.svg" alt="Add to Chrome, from the Chrome Web Store" width="228" height="60"></a>
<a href="https://addons.mozilla.org/firefox/addon/atria/"><img src="docs/badges/firefox.svg" alt="Add to Firefox, from Firefox Add-ons" width="228" height="60"></a>
<a href="https://microsoftedge.microsoft.com/addons/detail/atria/loekclapjolniakmcmkiilbdgeklcdaj"><img src="docs/badges/edge.svg" alt="Add to Edge, from Microsoft Edge Add-ons" width="228" height="60"></a>

[Features](#features) · [Plugins](#plugins) · [Install](#install) · [Develop](#develop) · [Write a plugin](#write-a-plugin) · [Privacy](PRIVACY.md)

<img src="store/screenshot-2-plugins.png" alt="Atria with a clock, bookmarks and a note around the search bar, in an opening to the sky" width="100%">

</div>

An atrium is a room that is open to the sky. The default background is the view up through one, and
its sky changes with the time of day.

## Features

- **Search or go.** Type anywhere on the page. Addresses open directly and everything else is
  searched. Ctrl+Enter opens a new tab.
- **Your background.** The open sky, a color, or up to five of your own images, which can take turns
  each day or in each new tab.
- **Your theme.** Light, dark or the system's. On an image or a color, the panels and widgets can take
  another tone: blue, green, warm, gray or a hue of your own. Text stays readable on whatever background you pick.
- **Your layout.** Put widgets in six places, in any order, or drag them anywhere on the page.
- **Your language.** English, Persian and Iranian Azerbaijani (a first draft), with right-to-left
  layout. You can [add yours](docs/translating.md).
- **Backup.** Save your settings, images, plugins and their data to one file, and restore it in any
  browser that runs Atria.
- **Private.** No account, no server, no tracking. Everything stays in your browser. See the
  [privacy policy](PRIVACY.md).

<table>
  <tr>
    <td width="33%"><img src="store/screenshot-3-arrange.png" alt="Dragging a note across the page while the other widgets show their outlines"></td>
    <td width="33%"><img src="store/screenshot-4-appearance.png" alt="The appearance settings next to a page with a mountain image and the dark theme"></td>
    <td width="33%"><img src="store/screenshot-5-persian.png" alt="The page in Persian, from right to left"></td>
  </tr>
  <tr>
    <td align="center">Drag widgets anywhere</td>
    <td align="center">Choose the look</td>
    <td align="center">Read from right to left</td>
  </tr>
</table>

For a different page at work, use another browser profile: each one has its own Atria, with its own
plugins and layout.

## Plugins

Everything except the search bar is a plugin. These are included, and none is on until you add it. A
new install opens with a short welcome that adds the clock in one click, or nothing.

| Plugin          | What it adds                                                                     |
| :-------------- | :------------------------------------------------------------------------------- |
| **Clock**       | The time and date, also in up to three other places                              |
| **Calendar**    | The Gregorian or Persian calendar, with Iran's official holidays and Hijri dates |
| **Weather**     | Now and the next days, from Open-Meteo, without an account                       |
| **Bookmarks**   | The pages on your bookmarks bar                                                  |
| **Quick Notes** | A place to jot things down                                                       |
| **Tasks**       | A short to-do list                                                               |
| **Focus**       | A timer with short and long breaks                                               |

## Install

| Browser                          | Get it from                                                                                                        | Version      |
| :------------------------------- | :----------------------------------------------------------------------------------------------------------------- | :----------- |
| Chrome, Brave and other Chromium | [Chrome Web Store](https://chromewebstore.google.com/detail/atria/hplogaoampnoipmmpfgkpdbedaakikaf)                | 126 or later |
| Firefox, on a computer           | [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/atria/)                                                 | 154 or later |
| Microsoft Edge                   | [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/atria/loekclapjolniakmcmkiilbdgeklcdaj) | 126 or later |

Chrome, Chromium and Brave show a footer with the extension's name on new tab pages. To hide it,
right-click it and choose **Hide footer on new tab page**.

### Arch Linux

| Browser                    | Stable                                                                                    | Pre-releases                                                                                    |
| :------------------------- | :---------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------- |
| Firefox                    | [`firefox-extension-atria`](https://aur.archlinux.org/packages/firefox-extension-atria)   | [`firefox-extension-atria-rc`](https://aur.archlinux.org/packages/firefox-extension-atria-rc)   |
| Chromium, Chrome and Brave | [`chromium-extension-atria`](https://aur.archlinux.org/packages/chromium-extension-atria) | [`chromium-extension-atria-rc`](https://aur.archlinux.org/packages/chromium-extension-atria-rc) |

An `-rc` package replaces the stable one, keeps your settings, and is never older than it.

### The full edition

Because of the stores' rules, their edition runs only the included plugins and always searches with
your browser's default engine. The edition from GitHub also runs plugins that you add from a folder,
and lets you choose the search engine. Build it with Node.js 24 or later:

```sh
npm ci
npm run build           # Chrome, Edge, Brave and other Chromium browsers: dist/chromium
npm run build:firefox   # Firefox: dist/firefox
```

- **Chromium browsers:** open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**
  and select `dist/chromium`.
- **Firefox:** open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and
  select `dist/firefox/manifest.json`. Firefox removes temporary add-ons when it closes.

## Develop

Run `npm ci` first; Node.js 24 or later is required. [CONTRIBUTING.md](CONTRIBUTING.md) has the rest.

| Command                | What it does                                                  |
| :--------------------- | :------------------------------------------------------------ |
| `npm run dev`          | Rebuilds `dist/chromium` on every change; then reload the tab |
| `npm run check`        | Checks formatting and types, and runs the unit tests          |
| `npm run test:e2e`     | Drives the built extension in Chromium, Chrome or Edge        |
| `npm run test:firefox` | Drives both editions in Firefox                               |
| `npm run build:store`  | Builds the edition for the extension stores                   |
| `npm run screenshots`  | Takes the pictures in `docs` and `store` again                |

<details>
<summary>Browsers for the tests, and coverage</summary>

Browser tests need Chromium, Google Chrome or Microsoft Edge 126 or later, and Firefox 154 or later.
Install Playwright's Chromium with `npx playwright-core install chromium`, or set `CHROMIUM_PATH` to
another Chromium executable (the default is `/usr/bin/chromium`). Set `FIREFOX_PATH` if `firefox` on
your `PATH` is not the right binary.

Both test commands rebuild their `dist/` folders before testing. The suites use port 4399 on
localhost, so do not run them at the same time.

To see what the browser tests reach:

```sh
COVERAGE=coverage/e2e npm run test:e2e && node scripts/browser-coverage.mjs coverage/e2e
```

</details>

<details>
<summary>What is in each folder</summary>

| Folder           | Contents                                                                  |
| :--------------- | :------------------------------------------------------------------------ |
| `src/core`       | Settings, search, background and storage. Knows nothing about plugins.    |
| `src/plugin-api` | The contract with plugins: public types and the internal message protocol |
| `src/plugins`    | Manifest validation, sources, registry, permission broker and runtime     |
| `src/sandbox`    | The page that runs inside each plugin's frame                             |
| `src/ui`         | Preact components and styles                                              |
| `plugins`        | The included plugins, written in plain JavaScript as examples             |

</details>

## Write a plugin

A plugin is a folder with a `plugin.json` and one JavaScript module:

```js
export default {
  activate(atria) {
    atria.ui.registerWidget().textContent = 'Hello';
  },
};
```

| Read                                          | For                                             |
| :-------------------------------------------- | :---------------------------------------------- |
| [Plugin API](docs/plugin-api.md)              | What a plugin can do. Start here                |
| [Manifest reference](docs/plugin-manifest.md) | Every field of `plugin.json`                    |
| [Design](docs/design.md)                      | How to make a widget look like part of the page |
| [Architecture](docs/architecture.md)          | How Atria works, why, and what its limits are   |

## Community

Plans and progress are on the [roadmap](https://github.com/users/Panahifarah/projects/9). Ideas and
bug reports are welcome in the [issues](https://github.com/Panahifarah/atria/issues).

## License

[MIT](LICENSE). The Jost and Vazirmatn typefaces are licensed under the SIL Open Font License 1.1.
