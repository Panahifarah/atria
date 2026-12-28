# Store listing

Texts and files for the Chrome Web Store, Microsoft Edge Add-ons and addons.mozilla.org (AMO). Upload the `-store` packages
of a release, never the other ones: see [edition.d.ts](../src/edition.d.ts) for the difference.

## All stores

**Name:** Atria

**Summary**

> A minimal, extensible new tab page. Your space, redefined.

**Description**

> Atria replaces the new tab page with a calm, open space: a background and a search bar. Everything else is optional.
>
> • Search or go. Type anywhere on the page. Addresses open directly and everything else is searched with your browser's default search engine.
> • Your background. An open sky that changes with the time of day, a color, or your own images, which can take turns.
> • Light, dark or system theme. Text stays readable on whatever background you pick.
> • Only the plugins you want. Clock, Calendar, Weather, Bookmarks, Quick Notes, Tasks and a Focus timer are included, and none is turned on until you add it. The clock can also show the time in other places, and the calendar shows the Gregorian or the Persian calendar, with Iran's official holidays if you want them.
> • Your layout. Put widgets in six places and in any order, or drag them anywhere on the page.
> • Your language. English, Persian and Iranian Azerbaijani, with right-to-left layout.
> • Backup. Save your settings, image, plugins and notes to one file, and restore it whenever you need.
> • Private. No account, no server, no tracking. Your settings, notes and image stay in your browser.
>
> Atria asks for access to your bookmarks only if you add the Bookmarks plugin, and gives it back when you remove the plugin.

**Screenshots:** `screenshot-1-start.png` to `screenshot-6-consent.png`, in that order. The Chrome Web
Store takes five, so leave out the last one there. `npm run screenshots` takes them again.

**Privacy policy:** [PRIVACY.md](../PRIVACY.md)

## Chrome Web Store

Upload `atria-<version>-chromium-store.zip`.

- **Category:** Functionality & UI. **Language:** English. Persian and Iranian Azerbaijani are included in the package.
- **Store icon:** `assets/icons/128.png`
- **Small promo tile:** `promo-small.png`. **Marquee promo tile:** `promo-marquee.png`

**Single purpose**

> Replaces the new tab page with a minimal page that has a search bar, a background the user chooses and optional widgets.

**Permission justification**

| Permission                                                                                          | Justification                                                                                                                                           |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage`                                                                                           | Saves the user's settings, background images, chosen widgets and notes on the device.                                                                   |
| `search`                                                                                            | Sends what the user submits in the search bar to the browser's default search engine with chrome.search.query, so their search setting is respected.    |
| `bookmarks`, optional                                                                               | Shows the bookmarks bar in the Bookmarks widget. Requested only when the user adds that widget, and removed with it. Bookmarks are never changed.       |
| `https://api.open-meteo.com/*`, `https://geocoding-api.open-meteo.com/*`, optional host permissions | The Weather widget looks up the city the user types and its forecast at Open-Meteo. Requested only when the user adds that widget, and removed with it. |

**Remote code:** No, I am not using remote code.

**Data usage:** tick **Location**, because Weather sends the city the user types, and its
coordinates, to Open-Meteo to show its forecast; nothing is sent to the developer or kept outside the
browser. Then tick all three certifications.

**Test instructions**

> No account is needed. Open a new tab. The settings button is at the bottom right. Under Plugins, add Clock, Calendar, Bookmarks, Quick Notes, Tasks, Focus or Weather. Each one is part of sandbox.js and runs in its own sandboxed iframe. Only Weather reaches a site: it asks for the optional host permissions api.open-meteo.com and geocoding-api.open-meteo.com when it is added, and the page's connect-src allows those two hosts and nothing else. It sends the city the user types and its coordinates to Open-Meteo, and nothing to the developer.

## Microsoft Edge Add-ons

Upload `atria-<version>-chromium-store.zip` in Partner Center, the same package as for Chrome.

- **Category:** Productivity. **Markets:** all. **Language:** English. Persian and Iranian Azerbaijani are included in the package.
- **Store logo:** `assets/icons/128.png`. **Small promotional tile:** `promo-small.png`. **Large
  promotional tile:** `promo-marquee.png`. **Screenshots:** all six.
- **Privacy policy:** https://github.com/Panahifarah/atria/blob/main/PRIVACY.md
- **Website and support:** https://github.com/Panahifarah/atria and its issues.

**Notes for certification**

> No account is needed. Open a new tab. The settings button is at the bottom right. Under Plugins, add Clock, Calendar, Bookmarks, Quick Notes, Tasks, Focus or Weather. Each one is part of sandbox.js and runs in its own sandboxed iframe. Only Weather reaches a site: it asks for the optional host permissions api.open-meteo.com and geocoding-api.open-meteo.com when it is added, and the page's connect-src allows those two hosts and nothing else. It sends the city the user types and its coordinates to Open-Meteo, and nothing to the developer.
>
> Build (Linux, Node.js 24, npm 11): `npm ci && npm run build:store`. The result is in dist/chromium-store and matches the package. Source: https://github.com/Panahifarah/atria

The release workflow sends the same notes with later versions, from `scripts/publish-edge.mjs`.

## addons.mozilla.org

Upload `atria-<version>-firefox-store.zip`. Choose **On this site**, and Firefox for desktop only.

- **Category:** Tabs. **License:** MIT.
- **Source code:** yes, it is needed, because the package is minified. Upload `atria-<version>-source.zip`.

**Notes for reviewers**

> No account is needed. Open a new tab. The settings button is at the bottom right. Under Plugins, add Clock, Calendar, Bookmarks, Quick Notes, Tasks, Focus or Weather.
>
> Build (Linux, Node.js 24, npm 11): `npm ci && npm run build:store`. The result is in dist/firefox-store and matches the package.
>
> The included plugins are built into sandbox.js from plugins/<name>/main.js in the source. Each one runs in its own sandboxed iframe whose policy blocks all network access. Only Weather reaches a site, through the page, which checks each request: the page's connect-src allows api.open-meteo.com and geocoding-api.open-meteo.com and nothing else. No code is loaded from outside the package. sandbox.html repeats the policy in a meta element because Firefox does not apply the manifest's sandbox policy when the iframe also has a sandbox attribute.
>
> Searches use browser.search.query with the default engine. Nothing is sent to the developer. data_collection_permissions requires "none" and has locationInfo as optional, because Weather sends the city the user types and its coordinates to Open-Meteo. Adding Weather asks for it together with the two hosts in one permissions.request. If the user declines, Weather is not added. If they take it back in about:addons, Weather stops, and nothing is sent.
