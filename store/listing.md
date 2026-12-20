# Store listing

Texts and files for the Chrome Web Store and addons.mozilla.org (AMO). Upload the `-store` packages
of a release, never the other ones: see [edition.d.ts](../src/edition.d.ts) for the difference.

## Both stores

**Name:** Atria

**Summary**

> A minimal, extensible new tab page. Your space, redefined.

**Description**

> Atria replaces the new tab page with a calm, open space: a background and a search bar. Everything else is optional.
>
> • Search or go. Type anywhere on the page. Addresses open directly and everything else is searched with your browser's default search engine.
> • Your background. An open sky that changes with the time of day, a color, or your own image.
> • Light, dark or system theme. Text stays readable on whatever background you pick.
> • Only the plugins you want. Clock, Calendar, Bookmarks and Quick Notes are included, and none is turned on until you add it. The calendar shows the Gregorian or the Persian calendar.
> • Your layout. Put widgets in six places and in any order, or drag them anywhere on the page.
> • Your language. English and Persian, with right-to-left layout.
> • Backup. Save your settings, image, plugins and notes to one file, and restore it whenever you need.
> • Private. No account, no server, no tracking. Your settings, notes and image stay in your browser.
>
> Atria asks for access to your bookmarks only if you add the Bookmarks plugin, and gives it back when you remove the plugin.

**Screenshots:** `screenshot-1-start.png` to `screenshot-6-consent.png`, in that order. The Chrome Web
Store takes five, so leave out the last one there. `npm run screenshots` takes them again.

**Privacy policy:** [PRIVACY.md](../PRIVACY.md)

## Chrome Web Store

Upload `atria-<version>-chromium-store.zip`.

- **Category:** Functionality & UI. **Language:** English. Persian is included in the package.
- **Store icon:** `assets/icons/128.png`
- **Small promo tile:** `promo-small.png`. **Marquee promo tile:** `promo-marquee.png`

**Single purpose**

> Replaces the new tab page with a minimal page that has a search bar, a background the user chooses and optional widgets.

**Permission justification**

| Permission            | Justification                                                                                                                                        |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage`             | Saves the user's settings, background image, chosen widgets and notes on the device.                                                                 |
| `search`              | Sends what the user submits in the search bar to the browser's default search engine with chrome.search.query, so their search setting is respected. |
| `bookmarks`, optional | Shows the bookmarks bar in the Bookmarks widget. Requested only when the user adds that widget, and removed with it. Bookmarks are never changed.    |

**Remote code:** No, I am not using remote code.

**Data usage:** tick none of the data types, because nothing is sent to the developer or kept outside
the browser. Then tick all three certifications.

**Test instructions**

> No account is needed. Open a new tab. The settings button is at the bottom right. Under Plugins, add Clock, Calendar, Bookmarks or Quick Notes. Each one is part of sandbox.js and runs in its own sandboxed iframe without network access.

## addons.mozilla.org

Upload `atria-<version>-firefox-store.zip`. Choose **On this site**, and Firefox for desktop only.

- **Category:** Tabs. **License:** MIT.
- **Source code:** yes, it is needed, because the package is minified. Upload `atria-<version>-source.zip`.

**Notes for reviewers**

> No account is needed. Open a new tab. The settings button is at the bottom right. Under Plugins, add Clock, Calendar, Bookmarks or Quick Notes.
>
> Build (Linux, Node.js 24, npm 11): `npm ci && npm run build:store`. The result is in dist/firefox-store and matches the package.
>
> The included plugins are built into sandbox.js from plugins/<name>/main.js in the source. Each one runs in its own sandboxed iframe whose policy blocks all network access. No code is loaded from outside the package. sandbox.html repeats the policy in a meta element because Firefox does not apply the manifest's sandbox policy when the iframe also has a sandbox attribute.
>
> Searches use browser.search.query with the default engine. Nothing is collected, so data_collection_permissions is "none".
