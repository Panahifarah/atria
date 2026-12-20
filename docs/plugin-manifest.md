# Plugin manifest

Every plugin has a `plugin.json` at the top of its folder.

```json
{
  "id": "weather",
  "name": "Weather",
  "version": "1.0.0",
  "apiVersion": 1,
  "description": "The weather where you are.",
  "author": "Ada Example",
  "homepage": "https://example.com/weather",
  "icon": "icon.svg",
  "entry": "main.js",
  "permissions": ["network"],
  "hosts": ["https://api.example.com"],
  "widget": { "placement": "top-right", "width": 240 },
  "settings": [{ "key": "city", "type": "text", "label": "City", "default": "Tehran" }]
}
```

## Fields

| Field         | Required | Rules                                                                                                                                                            |
| ------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | yes      | Lowercase letters, digits, dots and hyphens, up to 64. Identifies the plugin and its data, so never change it. A name like `com.example.weather` avoids clashes. |
| `name`        | yes      | Up to 60 characters                                                                                                                                              |
| `version`     | yes      | `major.minor.patch`, optionally with a suffix such as `-beta.1`                                                                                                  |
| `apiVersion`  | yes      | The plugin API the plugin is written for. Currently `1`. Atria refuses versions it does not know.                                                                |
| `entry`       | yes      | Path of the JavaScript module to run, up to 1 MB                                                                                                                 |
| `description` | no       | Up to 200 characters                                                                                                                                             |
| `author`      | no       | Up to 100 characters                                                                                                                                             |
| `homepage`    | no       | An `https` address                                                                                                                                               |
| `icon`        | no       | An SVG, PNG or WebP file, up to 64 KB                                                                                                                            |
| `permissions` | no       | See below                                                                                                                                                        |
| `hosts`       | no       | Required with the `network` permission                                                                                                                           |
| `widget`      | no       | Where the widget appears at first, and how wide it is                                                                                                            |
| `locales`     | no       | Translations, see below                                                                                                                                          |
| `settings`    | no       | Options that Atria shows in its settings panel                                                                                                                   |

Paths are relative to the folder and cannot leave it. Unknown fields are ignored.

## Permissions

The user sees and accepts these before the plugin is added. If a new version asks for more, it does
not run until the user accepts again.

| Permission  | Allows                                                                    |
| ----------- | ------------------------------------------------------------------------- |
| `network`   | `atria.network.fetch` to the addresses in `hosts`                         |
| `bookmarks` | `atria.bookmarks.list`, the pages on the bookmarks bar                    |
| `links`     | `atria.links.open`, opening a page after the user clicks or presses a key |

Storage, settings, theme and the widget need no permission.

Each entry in `hosts` is an origin without a path: `https://api.example.com`, or
`https://*.example.com` for all subdomains (but not `example.com` itself). Plain `http` is only
possible for `http://localhost` and `http://127.0.0.1`, with an optional port.

## Widget

| Field       | Default        | Values                                                                                 |
| ----------- | -------------- | -------------------------------------------------------------------------------------- |
| `placement` | `above-search` | `above-search`, `below-search`, `top-left`, `top-right`, `bottom-left`, `bottom-right` |
| `width`     | `320`          | 120 to 640 pixels. Less when the window is narrow.                                     |

The user can move the widget to any of these or anywhere else. Its height follows the content, up to 480 pixels.

## Settings

Each setting has a `key`, a `type`, a `label`, a `default` and optionally a `description`. Keys
start with a lowercase letter and contain letters and digits, up to 40.

| Type      | Value   | Extra fields                                              |
| --------- | ------- | --------------------------------------------------------- |
| `boolean` | boolean |                                                           |
| `text`    | string  |                                                           |
| `number`  | number  | `min`, `max`                                              |
| `select`  | string  | `options`, a list of `{ "value": "...", "label": "..." }` |

Atria only passes values that fit the current manifest. If an update makes a stored value invalid,
the plugin gets the default instead.

## Translations

`locales` holds translations by language tag. Everything in it is optional, and what is missing stays as
it is in the manifest. `options` maps the value of a `select` to its label.

```json
"locales": {
  "fa": {
    "name": "آب‌وهوا",
    "description": "آب‌وهوای جایی که هستید.",
    "settings": {
      "city": { "label": "شهر" },
      "unit": { "label": "واحد", "options": { "c": "سلسیوس", "f": "فارنهایت" } }
    }
  }
}
```

Texts have the same limits as the originals, and labels have up to 80 characters. Atria 0.1 ignores
`locales`.
