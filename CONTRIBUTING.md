# Contributing

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md). Anything that shows on the
page also follows the [accessibility](ACCESSIBILITY.md) aims.

You need Node.js 24 or later, Chromium, Google Chrome or Microsoft Edge 126 or later, and Firefox 154
or later. For the browser tests, install Playwright's Chromium with `npx playwright-core install
chromium`, or set `CHROMIUM_PATH` to another compatible executable (the default is
`/usr/bin/chromium`). Set `FIREFOX_PATH` if `firefox` on your `PATH` is not the right binary.

1. Run `npm ci`, then `npm run dev`, and load `dist/chromium` as an unpacked extension.
2. Add a test for a change in behavior: `tests` for logic, `e2e` for anything that needs a browser.
3. Run `npm run check`, `npm run test:e2e` and `npm run test:firefox` before you open a pull request.
   The browser suites rebuild their `dist/` folders and both use port 4399, so run only one at a
   time.

Before you add a feature to the core, ask whether it could be a plugin. If the plugin API cannot
support it yet, improving the API is usually the better change.

- Keep `src/core` free of imports from `src/plugins` and `src/ui`, and do not name a particular plugin
  anywhere in `src`. `tests/architecture.test.ts` checks both.
- Treat everything that arrives from a plugin as untrusted, and check it in `broker.ts`.
- Changes to `src/plugin-api/types.ts` must work with existing plugins. Update `docs/plugin-api.md`.
- Explain new dependencies. There is one at runtime, and that is deliberate.
- Follow [docs/design.md](docs/design.md) for anything that shows: colors, corners and motion come
  from its tokens. That includes the plugins that come with Atria.
- `plugins/starters.json` lists the plugins the welcome on a new install adds in one click. They must
  not ask for permissions; the build and the tests check that.

Please report security problems privately, as [SECURITY.md](SECURITY.md) describes, and not in an
issue.

## Debug mode

Open the page as `newtab.html?debug`, or turn it on for every new tab with
`localStorage.setItem('atria:debug', '1')` in the page's console (`removeItem` turns it off). It
logs to the console, each line starting with `[atria]`: each plugin starting, how long it took and
stopping, what each one asks of the page, its status, its errors, and which storage key changed,
never the value. Off, it logs nothing, and on or off it writes nothing to storage.

Settings → Backup → Show details gives the same state in plain text for a bug report: the version,
browser, language, theme, window, each plugin and the last errors in the tab. A change that adds to
it goes in `src/diagnostics.ts`, which names each field it may read, and its test in
`tests/diagnostics.test.ts` checks that nothing private gets in.

## Translations

No programming needed, see [docs/translating.md](docs/translating.md). New texts in the interface go into
`src/locales/en.json`. Do not fill in other languages by guessing: they show English until someone who
speaks them adds the text.

## Iran's holidays in the Calendar

The Calendar marks Iran's lunar holidays and shows the Hijri date only for the Persian years whose
official calendar it has, because the months follow the moon as it is sighted and no calculation keeps
to them. Each year needs one entry in `HIJRI_YEARS` in `plugins/calendar/main.js`, in a release before
1 Farvardin:

1. Download «تقویم رسمی کشور» for the year from the Calendar Center of the University of Tehran,
   [calendar.ut.ac.ir](https://calendar.ut.ac.ir), usually published in the autumn before. The site
   does not answer scripts, so use a browser. Its «تعطیلات رسمی» list is published beside it.
2. Copy the day on which each Hijri month starts into `starts`, as
   `[Hijri year, Hijri month, Persian month, day]`, and record the PDF's address and its SHA-256.
3. In `tests/calendar.test.ts`, add a test like the one for 1405 that lists the year's holidays as the
   official «تعطیلات رسمی» list does. The holidays come from the month starts, so if the list and the
   test disagree, a month start is wrong.

## Releases

CI runs the same checks on every push and pull request, and keeps the built packages for 14 days.

If the interface looks different now, run `npm run screenshots` and commit the new pictures.

If people would notice the release, tell them once after the update: add `news.<x.y.z>` to
`src/locales/en.json`, one line for each of up to five short items, and its translations to the other
locale files. A release without it shows nothing, and a first install never does. Its GitHub release is
linked as all changes.

`e2e/data-upgrade.e2e.ts` starts this version on top of what earlier releases stored, so an update
never loses anyone's setup. After a release that changes what Atria stores, record it with
`e2e/upgrade-fixture.ts` as its comment describes, and commit the file it writes.

To release, set the new version with `npm version <x.y.z> --no-git-tag-version`, commit it, then push
a tag `v<x.y.z>` on that commit. The release workflow stops if the tag and `package.json` disagree,
runs all checks again and publishes the packages it tested as a pre-release. Versions are plain
`x.y.z` because browsers accept nothing else.

A tag never reaches the extension stores. When a version should, run the release workflow by hand
with its tag and tick stores: it makes that release the latest one and submits it to each store whose
`PUBLISH_` variable below is `true`. Without them, upload the `-store` packages of that release and
follow [store/listing.md](store/listing.md).

The release workflow can submit new versions to addons.mozilla.org by itself. The first version has to
be submitted by hand. After that, store an [API key](https://addons.mozilla.org/developers/addon/api/key/)
as the secrets `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` of the GitHub environment `addons.mozilla.org`, and
set the repository variable `PUBLISH_FIREFOX` to `true`.

The Chrome Web Store works the same way with
[its API](https://developer.chrome.com/docs/webstore/api), after the first version was submitted by
hand with its store listing and privacy tabs filled in. Create a
[service account](https://developer.chrome.com/docs/webstore/service-accounts) in a Google Cloud
project with the Chrome Web Store API turned on, add its email under Account in the Developer
Dashboard, and store its JSON key as the secret `CWS_SERVICE_ACCOUNT` of the GitHub environment
`chromewebstore.google.com`. Its variables `CWS_PUBLISHER_ID` and `CWS_ITEM_ID` name the item: the
publisher id is under Publisher, Settings, and the item id on the item's Package tab. Then set the
repository variable `PUBLISH_CHROME` to `true`. A service account is used because refresh tokens of
an OAuth app in testing expire after seven days.

So does Microsoft Edge Add-ons with
[its API](https://learn.microsoft.com/en-us/microsoft-edge/extensions/update/api/using-addons-api),
after the first version was submitted by hand in Partner Center. Under Microsoft Edge, Publish API,
create API credentials, and store the Client ID and API key as the secrets `EDGE_CLIENT_ID` and
`EDGE_API_KEY` of the GitHub environment `microsoftedge.microsoft.com`. Its variable
`EDGE_PRODUCT_ID` is the product id from the add-on's Extension identity. Then set the repository
variable `PUBLISH_EDGE` to `true`. The key expires: Partner Center shows when, and a new one goes
into the same secret. Both stores take the `chromium-store` package.

The AUR packages follow the releases too. Every pre-release updates `chromium-extension-atria-rc`
and `firefox-extension-atria-rc`. A run with stores updates `chromium-extension-atria` and
`firefox-extension-atria`, and the `-rc` packages if they are older. `scripts/publish-aur.sh` changes
the version, the checksum of the release tarball and `.SRCINFO` in each package's AUR repository,
checks the sources with makepkg, and pushes. To set it up, create an SSH key for this alone, add its
public key to the AUR account under My Account, and store the private key as the secret `AUR_SSH_KEY`
of the GitHub environment `aur.archlinux.org`. Its variable `AUR_KNOWN_HOSTS` holds the AUR's host
keys as `known_hosts` lines, `aur.archlinux.org ssh-ed25519 AAAA...`: compare their fingerprints, from
`ssh-keygen -lf`, with the ones on the AUR's home page. Then set the repository variable `PUBLISH_AUR`
to `true`. The same script runs on the maintainer's machine with the usual SSH key, and with
`DRY_RUN=1` it only shows what it would change:
`TAG=v<x.y.z> CHANNEL=rc DRY_RUN=1 scripts/publish-aur.sh`.
