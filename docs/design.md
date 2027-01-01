# Design

How Atria looks, and what everything added to it follows: a change to the page, a setting or an
included plugin, whoever writes it. Plugins by other authors are free to look as they like, but a widget
that follows this guide looks like part of Atria.

The values live in two files. Use their names, never the numbers:

- [`src/ui/tokens.css`](../src/ui/tokens.css): colors, for the light and the dark theme, and the sky.
- [`src/ui/scale.css`](../src/ui/scale.css): corners, type sizes, motion and the shadow.

Plugins get the same values as `--atria-*` variables, see [the plugin API](plugin-api.md).

## Principles

1. **The background comes first.** Atria is a page people look at many times a day. Widgets and
   controls sit lightly on the sky, a color or a photo, and never compete with it.
2. **Calm and nearly square.** Small corners, flat areas, one accent color and one shadow. Nothing
   decorates: an outline, a line or a color only shows a state or a group.
3. **Readable on anything.** Text on the background takes its color from what is behind it, not from
   the theme. Every text has at least 4.5:1 contrast, and every mark and outline 3:1.
4. **Motion answers the user.** Things move because someone did something, briefly and only once.
   Nothing loops or moves on its own, except the sky turning with the hours, and rain, snow and clouds
   falling in it once the user lets them.
5. **Both directions.** Everything works from left to right and from right to left, in Latin and
   Persian letters, and in the light and the dark theme.

## Color

Colors have roles. Use the role that fits, so the light and the dark theme both work.

**On a surface**, such as the settings panel and the search bar:

| Token            | Role                                           |
| ---------------- | ---------------------------------------------- |
| `--ink`          | Text                                           |
| `--ink-soft`     | Secondary text, placeholders, idle icons       |
| `--surface`      | Panels and the search bar                      |
| `--surface-sunk` | Fields, idle buttons, hover areas on a surface |
| `--line`         | Borders, dividers, the hover of a sunk button  |
| `--accent`       | Selection, focus, the main action              |
| `--on-accent`    | Text on an area filled with the accent         |
| `--danger`       | Errors and actions that delete                 |

**On the background**, such as widgets and the settings button. These follow the brightness of the
background and the overlay, not the theme:

| Token                | Plugin variable     | Role                                   |
| -------------------- | ------------------- | -------------------------------------- |
| `--ground-ink`       | `--atria-ink`       | Text                                   |
| `--ground-ink-soft`  | `--atria-ink-soft`  | Secondary text                         |
| `--ground-surface`   | `--atria-surface`   | A translucent area behind content      |
| `--ground-line`      | `--atria-line`      | Dividers and outlines                  |
| `--ground-accent`    | `--atria-accent`    | Selection, focus and highlights        |
| `--ground-on-accent` | `--atria-on-accent` | Text on an area filled with the accent |

Rules:

- **No color is written out** outside `tokens.css`: no hex value and no named color. A test checks
  that for the page and the included plugins. Shadows are the one exception, see Depth.
- **One accent.** Red is only for `--danger`. There is no second highlight color. The user chooses the
  accent from five in `tokens.css`, each defined for both themes and both grounds, with only the hue
  differing. A test checks every one of them on the panels and on every color of the default sky.
- **One tone.** Panels and widgets are violet. On an image or a color the user can choose another hue
  for them, which `src/core/tone.ts` gives to the same colors at the same lightness, so nothing needs
  a second set of values. The open sky is always violet. A test checks the contrast in every hue.
- **Content colors are the exception.** When the color itself carries information, such as the tile
  of a bookmark, it may be generated, as long as all colors share one lightness and the text on them
  keeps 4.5:1. Write down why in the code.

## Shape

| Token            | Value | Use                                                     |
| ---------------- | ----- | ------------------------------------------------------- |
| `--radius`       | 4px   | Areas, buttons, fields, widgets, tiles                  |
| `--radius-inner` | 3px   | Something inside one, such as a marked day or a segment |
| `--radius-small` | 2px   | Small marks, such as the cells of the position grid     |
| `--radius-round` |       | Only the switch. Nothing else is round or a pill        |

A line that is 1 or 2 pixels thick, such as the bar under a tab, may have 1px corners. Circles are
only for things that are circles, such as the knob of the switch.

## Type

Jost for Latin letters and Vazirmatn for Persian and Arabic, both included in the package. Plugins
get them as the default, as `--atria-font`. Do not load another font.

| Token          | Size | Use                                          |
| -------------- | ---- | -------------------------------------------- |
| `--text-small` | 14px | Hints and secondary lines                    |
|                | 15px | Text in a widget, the default inside plugins |
| `--text-body`  | 16px | Text on the page and in the panel            |
|                | 17px | Tabs and the title of a widget               |
| `--text-large` | 19px | The search bar                               |
| `--text-title` | 22px | Section titles in the panel                  |
|                | 88px | Only the time of the clock                   |

Weights: 300 only for the large time, 400 for text and titles, 500 to set a name or a heading apart,
600 for what is selected or today. Titles are not bold; size sets them apart. Numbers that change in
place, such as times and dates, use `font-variant-numeric: tabular-nums`.

Write sentence case. No text in capitals, no letter spacing.

## Space

The page and the corner places for widgets keep 24px from the edges of the window, and widgets
above and below the search bar keep 28px from it.
Spacing inside comes in steps of 4px: 4 and 8 inside a control, 12 and 16 between related things,
24 and 36 between groups.

Buttons and fields in the panel are 40px high, and the settings and search buttons 44px. Small
controls, such as swatches, the position grid and the days of the calendar, stay at least 22px, with
space between them.

## Depth

Atria is flat. What floats above the background, the search bar and the bar while arranging, has
`--shadow-float`, tinted like the ink. The panel and a dragged plugin in the list have their own
shadow because they move over other content. Widgets have no shadow of their own: a translucent
`--atria-surface` and, at most, a line set them apart. A small shadow inside a widget, such as under a
tile, uses the same tint, `rgb(20 14 50 / …)`, never black.

## Motion

| Token               | Value    | Use                                                      |
| ------------------- | -------- | -------------------------------------------------------- |
| `--duration`        | 160ms    | A change of state: hover, a selection, a slide in a list |
| `--duration-appear` | 240ms    | Something that appears, such as a widget or a new image  |
| `--duration-slow`   | 700ms    | Only the sky changing with the theme, hour or weather    |
| `--ease`            | ease-out |                                                          |

The panel slides in with its own curve. Animate opacity, color and `transform`, not sizes. Atria turns
off every transition and animation when the system asks for reduced motion, inside plugins too.

The same few moves cover every widget, so they are used the same way everywhere:

| Change                          | How it moves                                                                                                         | Time                | Example                                              |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------- | ---------------------------------------------------- |
| Something appears               | Fades in, from 6px above in a list                                                                                   | `--duration-appear` | A new task or plugin, the search in Weather          |
| Something goes                  | Fades out, out of the way of what follows                                                                            | `--duration`        | A removed task, a widget turned off                  |
| Things change place in a list   | Each slides from where it was to where it is                                                                         | `--duration`        | A task that is done, the plugins after a removed one |
| Another view of the same thing  | The new one fades in and slides 8px from the side it lies on: later from the end of the line, earlier from its start | `--duration-appear` | The next month in Calendar                           |
| A choice moves within a group   | The mark slides from the old choice to the new one                                                                   | `--duration`        | The modes of Focus, a choice in the settings         |
| A value that changes on request | Fades into the new value                                                                                             | `--duration-appear` | The time in Focus, after another mode or Reset       |

- **Only what the user does moves.** A change that comes by itself, such as the end of an interval,
  the next day or another tab, shows at once.
- **Sides follow the language.** In Persian the end of the line is on the left, so a later month
  comes from the left.
- **Nothing waits for a move.** It plays once, and everything can be used while it plays.
- **In a plugin**, `--duration-appear` is one and a half times `--atria-duration`. With JavaScript,
  check `matchMedia('(prefers-reduced-motion: reduce)')` first, since that stops CSS motion only.
- **Parallax** on the open sky is off until the user turns it on, follows only the mouse, and stays
  still with reduced motion. Weather in the opening
  has a near and a far layer that shift by different amounts.

## Direction and languages

- Use logical properties: `margin-inline-start`, `inset-inline`, `padding-block`. `left` and `right`
  only where a place on the screen is meant, such as the corners for widgets.
- Icons that point somewhere, such as arrows, turn around in right-to-left text.
- Check every change in English and in Persian. Persian is longer in places and has letters that reach
  further above and below the line.
- New texts go into `src/locales`, never into the code.

## Focus and states

Everything that can be used with a pointer can be used with the keyboard. Focus shows as a 2px
outline in the accent color, 2px away from the element. Hover changes the background to the next
step: `--surface-sunk` on a surface, `--atria-surface` on the background. Selected things use the
accent, and a selection never shows by color alone where a shape or weight can show it too. The
search bar shows its focus when it is reached with Tab or "/", and not when the page puts the focus
there or typed letters go into it, where the caret is enough.

In high contrast (`forced-colors: active`) the user's colors replace every background. What shows a
state with a background, such as a choice, a switch or a chosen color, draws it there in system
colors (`Highlight`, `HighlightText`, `CanvasText`), and a field or button without a border of its
own gets a 1px one.

A number is set with a stepper: a button on each side steps it by one and repeats while held, and
the number between them can be typed. At a limit, a button stays where it is and can still have the
focus, but it is drawn in `--ink-soft` and does nothing.

## Widgets

An included plugin follows everything above. In its own frame:

- Leave the background transparent, or use `--atria-surface` for an area with
  `border-radius: var(--atria-radius)`.
- Take every color from the `--atria-*` variables, and check the widget on a light and on a dark
  background.
- Use the font, sizes and weights above. The frame already sets the font and 15px.
- Use `--atria-duration` and `--atria-ease` for transitions, and the moves under Motion.
- Keep the width given in the manifest. The widget grows downwards with its content.

## Changing the design

A change to a token changes all of Atria, so propose it in a
[discussion](https://github.com/Panahifarah/atria/discussions) first. When the look changes, run
`npm run screenshots` and commit the new pictures with the change.

## Checklist for a review

- [ ] Colors, corners and durations come from the tokens or the `--atria-*` variables.
- [ ] It works in light and dark, on the open sky, a light color and a dark photo.
- [ ] It works in English and Persian, and nothing is cut off.
- [ ] Every text has 4.5:1 contrast, and it can be used with the keyboard.
- [ ] Motion uses the moves and times under Motion, only follows what the user does, and stops with
      reduced motion.
