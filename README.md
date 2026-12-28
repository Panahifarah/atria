# Atria

**Your space, redefined.**

Atria is a minimal, extensible browser start page. Out of the box it is a background and a search
bar. Everything else is a plugin that you choose to add.

![Atria with a clock, bookmarks and a note around the search bar, in an opening to the sky](docs/screenshot.png)

An atrium is a room that is open to the sky. The default background is the view up through one, and
its sky changes with the time of day.

## What it does

- **Search or go.** Type anywhere on the page. Addresses open directly and everything else is
  searched, with your browser's default engine or one you choose. Ctrl+Enter opens a new tab.
- **Your background.** The open sky, a color, or up to five of your own images, each with its own size
  and focus. They can take turns: a new one each day or in each new tab.
- **Light, dark or system theme.** Text stays readable on whatever background you pick.
- **Plugins.** Clock, Calendar, Bookmarks, Quick Notes, Tasks, Focus and Weather are included but not
  installed. The calendar shows the Gregorian or the Persian calendar, and can mark Iran's official
  holidays with the Hijri date. The clock can show other places too. Weather uses Open-Meteo and
  needs no account; it is in the Chrome and Edge stores, and not yet on addons.mozilla.org. You can add your own from a folder. A new
  install opens with a short welcome that adds the clock in one click, or nothing.
- **Your layout.** Put widgets in six places and in any order, or drag them anywhere on the page.
  Each widget's own menu opens its options, moves it or removes it. For a different page at work, use
  another browser profile: each one has its own Atria, with its own plugins and layout.
- **Backup.** Save your settings, background images, plugins and their data to one file, and restore it
  in any browser that runs Atria.
- **Your language.** English, Persian and Iranian Azerbaijani (a first draft) so far, with
  right-to-left layout, the included plugins too. You can [add yours](docs/translating.md).
- **Private.** No account, no server, no tracking. Everything stays in your browser. See the
  [privacy policy](PRIVACY.md).

## Install

<a href="https://chromewebstore.google.com/detail/atria/hplogaoampnoipmmpfgkpdbedaakikaf"><img src="docs/badges/chrome-web-store.png" alt="Available in the Chrome Web Store" height="58"></a>
&nbsp;&nbsp;
<a href="https://microsoftedge.microsoft.com/addons/detail/atria/loekclapjolniakmcmkiilbdgeklcdaj"><img src="docs/badges/microsoft-edge.png" alt="Get it from Microsoft Edge" height="58"></a>
&nbsp;&nbsp;
<a href="https://addons.mozilla.org/firefox/addon/atria/"><img src="docs/badges/firefox-add-ons.svg" alt="Get the add-on for Firefox" height="58"></a>

**Chrome, Brave and other Chromium browsers:** install Atria from the
[Chrome Web Store](https://chromewebstore.google.com/detail/atria/hplogaoampnoipmmpfgkpdbedaakikaf).

**Microsoft Edge:** install Atria from [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/atria/loekclapjolniakmcmkiilbdgeklcdaj).

**Firefox 154 or later, on a computer:** install Atria from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/atria/).

**Arch Linux:** install [`firefox-extension-atria`](https://aur.archlinux.org/packages/firefox-extension-atria)
or [`chromium-extension-atria`](https://aur.archlinux.org/packages/chromium-extension-atria) from the AUR.
The second one is for Google Chrome and Brave too. To get each pre-release as soon as it is out,
install [`firefox-extension-atria-rc`](https://aur.archlinux.org/packages/firefox-extension-atria-rc)
or [`chromium-extension-atria-rc`](https://aur.archlinux.org/packages/chromium-extension-atria-rc)
instead: they replace the stable package, keep your settings, and are never older than it.

**The full edition, or a browser without a store:** the edition from GitHub also runs plugins by other
authors and lets you choose the search engine. Build it yourself; this needs Node.js 24 or later.

```sh
npm ci
npm run build           # Chrome, Edge, Brave and other Chromium browsers: dist/chromium
npm run build:firefox   # Firefox: dist/firefox
```

**Chromium 126 or later:** open `chrome://extensions`, turn on Developer mode, choose **Load
unpacked** and select `dist/chromium`.

**Firefox 154 or later:** open `about:debugging#/runtime/this-firefox`, choose **Load Temporary
Add-on** and select `dist/firefox/manifest.json`. Firefox removes temporary add-ons when it closes.

Chrome, Chromium and Brave show a footer with the extension's name on new tab pages. To hide it,
right-click it and choose **Hide footer on new tab page**.

`npm run build:store` builds the edition for the extension stores, the one in the Chrome Web Store,
Microsoft Edge Add-ons and Firefox Add-ons.
Because of their rules, it runs only the included plugins and always searches with your browser's
default engine.

## Develop

Node.js 24 or later is required; run `npm ci` first.

```sh
npm run dev         # rebuild dist/chromium on every change, then reload the tab
npm run check       # formatting, types and unit tests
npm run test:e2e    # drives the built extension in Chromium, Chrome or Edge (CHROMIUM_PATH to choose which)
npm run test:firefox # drives both editions in Firefox (FIREFOX_PATH to choose which)
COVERAGE=coverage/e2e npm run test:e2e && node scripts/browser-coverage.mjs coverage/e2e  # what the browser tests reach
npm run screenshots # takes the pictures in docs and store again
```

Browser tests need Chromium, Google Chrome or Microsoft Edge 126 or later, and Firefox 154 or later. Install Playwright's Chromium with
`npx playwright-core install chromium`, or set `CHROMIUM_PATH` to another Chromium executable (the
default is `/usr/bin/chromium`). Set `FIREFOX_PATH` if `firefox` on your `PATH` is not the right
binary. Both test commands rebuild their `dist/` folders before testing. The suites use port 4399 on
localhost, so do not run them at the same time.

| Folder           | Contents                                                                  |
| ---------------- | ------------------------------------------------------------------------- |
| `src/core`       | Settings, search, background and storage. Knows nothing about plugins.    |
| `src/plugin-api` | The contract with plugins: public types and the internal message protocol |
| `src/plugins`    | Manifest validation, sources, registry, permission broker and runtime     |
| `src/sandbox`    | The page that runs inside each plugin's frame                             |
| `src/ui`         | Preact components and styles                                              |
| `plugins`        | The included plugins, written in plain JavaScript as examples             |

## Write a plugin

A plugin is a folder with a `plugin.json` and one JavaScript module:

```js
export default {
  activate(atria) {
    atria.ui.registerWidget().textContent = 'Hello';
  },
};
```

Start with the [plugin API](docs/plugin-api.md) and the
[manifest reference](docs/plugin-manifest.md). [Architecture](docs/architecture.md) explains how
Atria works, why, and what its limits are. [Design](docs/design.md) describes its look, which a
widget can follow to look like part of the page.

## Roadmap

Plans and progress are on the [Atria roadmap](https://github.com/users/Panahifarah/projects/9) board.
Ideas and bug reports are welcome in the [issues](https://github.com/Panahifarah/atria/issues).

## License

[MIT](LICENSE). The Jost and Vazirmatn typefaces are licensed under the SIL Open Font License 1.1.
