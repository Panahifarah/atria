# Architecture

```
 New tab page (extension origin)                        Plugin frame (opaque origin), one each
┌──────────────────────────────────────────────┐       ┌─────────────────────────────┐
│ ui ──► core: settings, search, background    │       │ sandbox.ts provides `atria` │
│  │                                           │       │        ▲                    │
│  └──► plugins: registry ──► runtime ─────────┼─frame─┤        ▼                    │
│                               │              │       │ the plugin's main.js        │
│                             broker ◄─────────┼─port──┤                             │
│                               │              │       └─────────────────────────────┘
└───────────────────────────────┼──────────────┘
                 browser APIs, network, storage
```

`core` does not import `plugins`, and nothing in `src` names a particular plugin. With none installed
there are no frames and the page is complete.

## Decisions

**Preact, esbuild and Node's test runner.** Preact is the only runtime dependency. There is no router,
state library or CSS framework, because the app has one page and little state.

**No background worker.** The page does everything itself, so nothing runs while no tab is open.

**Every plugin is sandboxed, including ours.** Manifest V3 forbids running added code in extension
pages. Sandboxed pages may run it because they have an opaque origin and no extension APIs. Running the
included plugins the same way keeps the API honest: they have no shortcut that other authors lack.

**The browser's default engine is the default.** It goes through `chrome.search`, which respects what
the user already chose.

**Ambiguous input is searched.** `node.js` is a search and `example.com` is an address. A wrong search
is easier to recover from than an error page.

**The look is cached in `localStorage`.** Extension storage is asynchronous and would let a light page
flash before a dark theme loads. `boot.js` applies the cached look before the first paint.

**Text color follows the background.** Brightness is measured when an image is uploaded. Whatever sits
on the background, plugins included, uses the result together with the overlay strength.

**Translations are plain JSON inside the bundle.** Extensions have a system for this, but it only follows
the browser's language, and many people read another one. It is used only for the description that the
browser shows. Missing texts fall back to English, and a test compares keys and placeholders.

**Left and right stay where they are.** The text and the settings panel turn around in right-to-left
languages. Widgets and the settings button do not, because the user placed them on a side of the screen.

**Free positions are shares of the space that is left over.** A widget at 1, 1 touches the bottom right
corner in every window, so it can never end up outside. `free-layout.ts` moves it off the search bar
when a window or the widget changes size. Only the user can place a widget freely: plugins still ask for
one of the six places, which is also stored for older versions of Atria.

## Storage

| Where                  | Key                  | Contents                                                 |
| ---------------------- | -------------------- | -------------------------------------------------------- |
| `chrome.storage.local` | `settings`           | Core settings                                            |
|                        | `plugins`            | List of installed plugins, manifests and permissions     |
|                        | `plugin-code:<id>`   | Code of plugins that did not come with Atria             |
|                        | `plugin-config:<id>` | Values of the plugin's settings                          |
|                        | `plugin-data:<id>`   | What the plugin stored                                   |
| IndexedDB `atria`      | `images`             | The background image, at most 3840 pixels wide           |
| `localStorage`         | `atria:paint`        | The cached look                                          |
|                        | `atria:language`     | The chosen language, needed before the settings are read |

Updating a plugin replaces its code and manifest only. Settings are checked when read, and a damaged
field falls back to its default without affecting the rest. Writes that depend on the current value
hold a Web Lock, so several open tabs do not overwrite each other.

## Backup

`src/backup.ts` writes one JSON file with all of the above except `localStorage`. The code of plugins
that did not come with Atria is included, because they could not be restored without it. Permissions
are not: the file is untrusted, so restored plugins that need any wait until the user agrees again.

A file is checked completely before anything changes. Restoring stops all plugins first, so that a late
save cannot land on restored data, and puts the old setup back if the new one does not fit. The store
edition leaves out plugins from other places and names them.

## Security

Plugins are treated as hostile. The layers are:

1. **Opaque origin.** The manifest's `sandbox` key and the iframe's `sandbox` attribute each remove
   access to extension APIs, the page, other plugins, pop-ups and top-level navigation.
2. **Content Security Policy.** Inside the frame `connect-src` is `'none'` and images may only be
   `data:` or `blob:`, so data cannot leave by request. The page's own `frame-src 'self'` stops a frame
   from navigating elsewhere. The frame's policy is in the manifest _and_ in `sandbox.html`: Firefox 162
   ignored the manifest's copy when the iframe had a `sandbox` attribute.
3. **Broker.** The only exit is a message port to `broker.ts`, which checks the method, the permission
   the user granted and the arguments of each request.
4. **Browser permissions.** Bookmarks and hosts are optional permissions that the browser asks about
   when a plugin needs them. They are given back when no plugin uses them.
5. **Consent.** Permissions are shown before a plugin is added. A version that wants more does not run
   until the user agrees.

`e2e/fixtures/hostile` tries eleven ways out plus navigating its frame, and the browser test requires
all of them to fail and no request to arrive.

## Known limitations

- **Plugins are not reviewed or signed.** The sandbox limits what a plugin can reach, not whether it is
  honest. One with `network` can send anything it knows to the hosts it listed.
- **Exotic channels.** WebRTC and DNS prefetching are not fully covered by CSP and were not tested.
- **Redirects.** An allowed host can redirect a request elsewhere. The plugin never sees that response,
  but the request was made.
- **Resources.** A plugin can use a lot of CPU or memory. Atria stops plugins that fail to start, not
  ones that become slow later.
- **Permission breadth.** Browser host permissions ignore ports, so a plugin for `localhost:8000` makes
  the browser allow all of `localhost`. The broker still enforces the port.
- **Focus.** Chromium puts the cursor in the address bar of a new tab and extensions cannot change
  that. After a click on the page, typing goes to Atria's search bar.
- **Size.** Extension storage holds about 10 MB for everything, plugin code included.
- **One widget per plugin.** Moving it into, out of or between the six fixed places restarts the plugin.
- **Free widgets can overlap** each other. Only the search bar is kept clear.
- **Firefox is tested less.** Its browser test covers the plugins, the sandbox and restoring a backup. The
  rest runs in Chromium only, and neither can click the browser's own permission prompts.

## Towards a registry

A source in `sources.ts` only has to read files by path. Validation, review, permissions, storage and
running are the same for all sources. A registry therefore needs:

1. An index of plugins with versions, package addresses and checksums.
2. A source of type `registry` that downloads a package and verifies its checksum.
3. An update check that compares versions and calls `install`, which already keeps settings and data.
4. A page to browse the index.

Store policy needs attention first. Chrome's rules restrict remotely hosted code but exempt sandboxed
pages, provided that reviewers can still tell what the extension does. Confirm this with the store
before building on it.
