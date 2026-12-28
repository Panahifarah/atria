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

**Text color follows the background.** Brightness is measured when an image is uploaded and the
overlay strength is applied. For an image, `resolveGround` compares the WCAG contrast of the two
ground inks against the composed brightness and picks the higher one, so any image on which one ink
passes 4.5:1 chooses that ink. Whatever sits on the background, plugins included, uses the result.
With several images, the cached look holds the brightness of each and how they take turns, so
`boot.js` knows the ink of the image a tab is about to show. One image a day changes at local
midnight; one per tab counts tabs in `localStorage` and keeps each tab's number in `sessionStorage`,
so a reload keeps its image.

**On a solid color, the colors are fitted to it.** The color picker allows any color, and on some,
mid-gray among them, neither ground's colors from `tokens.css` reach 4.5:1. There `groundColorsFor`
moves each color that falls short (ink, soft ink, the accent and the text on it) toward black or
white, only as far as it takes, and `applyPaint` sets the result on the root, where plugins read their
`--atria-*` colors too. The ground is the side where black or white can pass, which is also the side
whose ink passes when one does. On a color where everything already passes, nothing is set.
`GROUND_COLORS` in `paint.ts` repeats the ground colors of `tokens.css` for this, and a test keeps the
two the same.

**On an image, the overlay and the surfaces make up for it.** A photo is known only by its average
brightness. `veilFor` shows the overlay that was chosen, or more when ink, soft ink or the accent
would fall short of 4.5:1 and 3:1 on that brightness, and never less; the slider keeps what was
chosen. Text in widgets cannot count on an average, since a photo can be black or white anywhere, so
on an image `--ground-surface` becomes `IMAGE_SURFACE` (68%) opaque, which keeps their ink and soft
ink at 4.5:1 over any part of it. A widget's own opacity setting still wins.

**The first image stays where 0.3 stored it.** Settings keep it in `imageId` and the fields beside it,
and the others in `background.more`. A backup does the same with `image` and `images`, so an older
version still reads the first image.

**Translations are plain JSON inside the bundle.** Extensions have a system for this, but it only follows
the browser's language, and many people read another one. It is used only for the description that the
browser shows. Missing texts fall back to English, and a test compares keys and placeholders.

**Left and right stay where they are.** The text and the settings panel turn around in right-to-left
languages. Widgets and the settings button do not, because the user placed them on a side of the screen.

**Free positions are shares of the space that is left over.** A widget at 1, 1 touches the bottom right
corner in every window, so it can never end up outside. `free-layout.ts` keeps it clear of the search
bar and of the other widgets, 12 pixels away, when a window or a widget changes size: it moves to the
nearest free place and goes back once there is room, since the stored position does not change. A
widget dropped onto another slides to that place, which is then stored. Only the user can place a
widget freely: plugins still ask for one of the six places, which is also stored for older versions of
Atria.

**Widgets in the six places never cover each other.** `page-layout.ts` measures them from the width
their manifest asks for and the height their plugin asks for, not from where they are, so its answer
does not change with the layout it picks. When the corners do not fit beside the search bar, the page
has one column, as on a small window. Its first screen is that of a wide page, with the search bar in
the middle, and the widgets of the corners follow below it. When the two corners on one side do not fit above each other,
the shorter one stays whole and the other scrolls; a single widget scrolls inside its own frame. While
arranging, the page keeps the places the widgets are being moved between.

## Storage

| Where                  | Key                   | Contents                                                 |
| ---------------------- | --------------------- | -------------------------------------------------------- |
| `chrome.storage.local` | `settings`            | Core settings                                            |
|                        | `plugins`             | List of installed plugins, manifests and permissions     |
|                        | `plugin-code:<id>`    | Code of plugins that did not come with Atria             |
|                        | `plugin-config:<id>`  | Values of the plugin's settings                          |
|                        | `plugin-data:<id>`    | What the plugin stored                                   |
|                        | `plugin-network:<id>` | Sites its requests went to: counts per day, last 7 days  |
| IndexedDB `atria`      | `images`              | The background images, at most 3840 pixels wide          |
| `localStorage`         | `atria:paint`         | The cached look                                          |
|                        | `atria:language`      | The chosen language, needed before the settings are read |

A new install is recognized by having nothing stored at all. The first tab then stores the settings
with `welcome` set, and every tab shows the welcome until it is closed or a plugin is added. A
restored backup always has it off.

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
   when a plugin needs them. They are given back when no plugin uses them. In Firefox, the same question
   covers the personal data a plugin says it sends. The user can take that back in Firefox's settings,
   so it is checked before a plugin starts and before each request.
5. **Consent.** Permissions are shown before a plugin is added. A version that wants more does not run
   until the user agrees.

`e2e/fixtures/hostile` tries eleven ways out plus navigating its frame, and the browser test requires
all of them to fail and no request to arrive.

Each frame sits in a `.widget` element of the page with the widget's menu button, so a plugin can
neither see the menu nor press it. The page cannot see the pointer over a sandboxed frame or always
the focus in it, so `sandbox.ts` reports both before the plugin's code runs, from trusted events only.
At worst a plugin could keep its own menu button from showing; it can still be reached with Tab.

## Known limitations

- **Plugins are not reviewed or signed.** The sandbox limits what a plugin can reach, not whether it is
  honest. One with `network` can send anything it knows to the hosts it listed. Its options show which
  sites it contacted, so this can at least be checked.
- **Exotic channels.** WebRTC and DNS prefetching are not fully covered by CSP and were not tested.
- **Redirects.** An allowed host can redirect a request elsewhere. The plugin never sees that response,
  but the request was made.
- **Resources.** A plugin can use a lot of CPU or memory. Atria stops plugins that fail to start, not
  ones that become slow later.
- **Permission breadth.** Browser host permissions ignore ports, so a plugin for `localhost:8000` makes
  the browser allow all of `localhost`. The broker still enforces the port.
- **Focus.** Chromium puts the cursor in the address bar of a new tab and extensions cannot change
  that. After a click on the page, typing goes to Atria's search bar.
- **Size.** Extension storage holds about 10 MB for everything, plugin code included. Settings →
  Backup shows what takes how much and warns from 80% on. Firefox does not say how much it allows.
- **One widget per plugin.** Moving it into, out of or between the six fixed places restarts the plugin.
  Copies of a plugin were considered and left out for now; a plugin can show several items instead,
  see [#77](https://github.com/Panahifarah/atria/issues/77).
- **Free widgets can still meet** where the page has no free place left for one of them. Then it only
  keeps clear of the search bar, as before.
- **Firefox is tested less.** Its browser test covers the plugins, the sandbox and restoring a backup. The
  rest runs in Chromium only. Firefox's own permission question is answered in the test for Weather;
  Chromium's cannot be.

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
