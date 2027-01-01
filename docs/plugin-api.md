# Plugin API

This is version 1. The exact types are in
[`src/plugin-api/types.ts`](../src/plugin-api/types.ts).

## Quick start

Create a folder with two files.

`plugin.json`:

```json
{
  "id": "com.example.hello",
  "name": "Hello",
  "version": "0.1.0",
  "apiVersion": 1,
  "entry": "main.js"
}
```

`main.js`:

```js
export default {
  activate(atria) {
    const root = atria.ui.registerWidget();
    root.textContent = 'Hello';
  },
};
```

In Atria, open **Settings**, **Plugins** and choose **Add from a folder**.

While developing, serve the folder instead so that each new tab loads your latest code:

```sh
npm run plugin:serve -- path/to/plugin
```

Then choose **Load a plugin you are developing** and enter `http://localhost:4321/`. If the server is
not running, Atria uses the last version it loaded.

The folders in [`plugins`](../plugins) are complete examples: Clock uses settings, Bookmarks uses
permissions, Quick Notes uses storage, Tasks keeps a list in step between tabs, and Weather uses the
network and keeps the last answer for new tabs.

## Where a plugin runs

Each plugin has its own sandboxed frame, with a normal DOM inside it. It cannot see the page, other
plugins or extension APIs. It also cannot use `fetch`, `localStorage`, cookies, `eval`, pop-ups or
files from a network: images, fonts and media must be `data:` or `blob:` URLs. Use the `atria` object
for everything outside the frame.

The entry is a single ES module and cannot import other files. To use several files or packages,
bundle them, for example with `esbuild main.ts --bundle --format=esm --outfile=main.js`.

## Lifecycle

The entry module exports an object by default.

- **`activate(atria)`** runs in every tab where the plugin is on. It may return a promise. The plugin
  counts as started when it finishes, and Atria stops it if that takes longer than 5 seconds, so do
  not wait for network requests here.
- **`deactivate()`** is optional. It runs when the plugin is turned off, moved, updated or removed,
  and has half a second to finish. It does **not** run when the tab closes, so save as you go.

If `activate` throws, the plugin is stopped and the user sees the message in Settings. A plugin with a
`widget` in its manifest, or one whose widget had already appeared, also leaves a notice in its place
with the message and a button to try again. Write messages that help the user: they are shown as
they are, as plain text.

## `atria`

All functions that return a promise reject with an `Error` that explains the problem.

### `atria.plugin`, `atria.apiVersion`

The plugin's `id`, `name` and `version`, and the API version Atria provides.

### `atria.language`

The user's language as a tag, for example `fa` or `en-GB`, for `Intl`:

```js
const today = new Date().toLocaleDateString(atria.language);
```

It can be a language that Atria itself does not have. For a language that browsers have no dates and
numbers for, it is the one Atria follows instead: `fa-IR` for Iranian Azerbaijani. So choose texts
with [`atria.text`](#atriatextkey-values) rather than by this tag. The plugin restarts when it changes. The frame's
`dir` is already set, so use logical CSS such as `margin-inline-start`. Atria 0.1 does not have this
property, which is why the example uses `?.`. Names and settings are translated in the
[manifest](plugin-manifest.md#translations).

### `atria.text(key, values)`

One of the plugin's own texts, from [`texts` in the manifest](plugin-manifest.md#texts), in Atria's
language, or in English where there is no translation yet:

```js
title.textContent = atria.text('title');
status.textContent = atria.text('open', { count: 3 }); // "3 open tasks", or "۳ کار باز"
```

`values` fill in `{placeholders}`, with numbers written as `atria.language` writes them, and `count`
chooses the plural form. A key the manifest does not have comes back as it is. English shown in a
right-to-left language is set apart with invisible marks, so its full stop stays at its end. Atria
before 0.6 does not have it.

### `atria.ui.registerWidget()`

Shows the plugin on the page and returns the element to render into. A plugin has one widget. Without
this call it runs invisibly. Atria follows the height of the element.

### `atria.widget.size` and `atria.widget.compact`

`atria.widget.size` is the name of the size the user chose for the widget, from `widget.sizes` in
the [manifest](plugin-manifest.md#sizes), or `null` if the widget offers none. A `size` event
follows each change, and the plugin keeps running.

`atria.widget.compact` is `true` when the user turned on the widget's compact view (for widgets that
declare `"compact": true` in `widget`). Atria also sets `data-compact="true"` or `"false"` on the
frame's `:root` element and sends a `compact` event on every toggle, without restarting the plugin.
Atria before 0.4 does not have `size`, and before 0.4.2 does not have `compact` or `data-compact`, so
read them as `atria.widget?.size` and `atria.widget?.compact === true`.

### `atria.settings.get()`

The current values of the settings in the manifest, with defaults filled in.

### `atria.theme.get()`

`{ scheme, colors }`. `scheme` is `light` or `dark` and describes the **background behind the
widget**, which can differ from the user's theme. The same colors are available in CSS and update on
their own:

| Variable            | Use                                              |
| ------------------- | ------------------------------------------------ |
| `--atria-ink`       | Text. Already the default.                       |
| `--atria-ink-soft`  | Secondary text                                   |
| `--atria-surface`   | A translucent area behind content                |
| `--atria-line`      | Dividers                                         |
| `--atria-accent`    | Focus and highlights                             |
| `--atria-on-accent` | Text and marks on an area filled with the accent |
| `--atria-font`      | Atria's font. Already the default.               |

Atria's shapes and motion are variables too, so a widget looks like part of the page. They do not
change while the plugin runs:

| Variable               | Use                                                   |
| ---------------------- | ----------------------------------------------------- |
| `--atria-radius`       | Corners of an area, a button or a field               |
| `--atria-radius-inner` | Corners of something inside one, such as a marked day |
| `--atria-duration`     | How long a change of state takes                      |
| `--atria-ease`         | The curve of that change                              |

Atria before 0.4 does not set `--atria-on-accent` and these four. A plugin for older versions as well
gives a fallback, such as `var(--atria-radius, 4px)`. [docs/design.md](design.md) describes the whole
look and what a widget should follow.

### `atria.storage`

`get(key)`, `set(key, value)`, `remove(key)` and `keys()`. Each plugin has its own storage for JSON
values, up to 1 MB in total, measured as the length of all of it as JSON. The plugin's options show
how much it uses and warn from 80% on. It survives updates and is deleted when the plugin is removed. `get`
resolves to `undefined` for a missing key. Keys are up to 128 letters, digits, dots, colons, hyphens
or underscores and start with a letter or digit.

### `atria.network.fetch(url, { method, headers, body })`

Needs `network`. Resolves to `{ ok, status, headers, body }`, where `body` is text of up to 5 MB.
Requests carry no cookies and only reach the `hosts` in the manifest. The plugin's options show people
which sites it contacted in the last 7 days and how often, refused requests included.

```js
const { ok, body } = await atria.network.fetch('https://api.example.com/today');
if (ok) render(JSON.parse(body));
```

### `atria.bookmarks.list()`

Needs `bookmarks`. Resolves to `[{ title, url }]` from the bookmarks bar, without folders.

### `atria.links.open(url, { newTab })`

Needs `links`. Opens an `http` or `https` page. It only works in response to a click or key press.
Normal links do nothing, because a plugin cannot navigate.

### `atria.sky.set(condition, options)`

Draws the weather in the open sky, the default background: `'clear'`, `'partly'`, `'cloudy'`,
`'fog'`, `'rain'`, `'snow'` or `'storm'`, or `null` to take it away. It needs no permission. `'clear'`
leaves the sky as it is. Rain, snow and storms also take `options.intensity`: `'drizzle'`,
`'light'`, `'moderate'` or `'heavy'`. Without one, a storm is heavy and the others are moderate.

Rain, snow and clouds are still unless `options.moving` is `true` and the user turned on Animate the
sky in Appearance. They are always still with reduced motion. The sky lasts only while the plugin
runs, and does not show on a color or an image. When several plugins set one, the latest change
wins. Older versions of Atria do not have `atria.sky`, so call it as `atria.sky?.set(…)`.

### `atria.on(event, listener)`

Returns a function that removes the listener.

| Event      | Data             | When                                                                    |
| ---------- | ---------------- | ----------------------------------------------------------------------- |
| `settings` | All values       | The user changed a setting                                              |
| `theme`    | The theme        | The theme or background changed                                         |
| `storage`  | `{ key, value }` | A stored value changed in any tab, including by this plugin in this one |
| `size`     | The size's name  | The user chose another size for the widget                              |
| `compact`  | `boolean`        | The user toggled the widget's compact view                              |

## Compatibility

Within an API version, Atria only adds things. A change that could break a plugin gets a new
`apiVersion`, and a plugin that asks for a version Atria does not have is refused with a clear message.
