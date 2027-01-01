# Accessibility

Atria is a page people open many times a day, so it should work for everyone who opens it: with a
keyboard, a screen reader, larger text, reduced motion, and in a right-to-left language.

## Our aim

Atria aims to meet [WCAG 2.2](https://www.w3.org/TR/WCAG22/) at level AA. It does not claim full
conformance: the checks below are mostly automated, and they cannot find every barrier.

## What Atria does

- **Keyboard.** Everything that can be done with a pointer can be done with the keyboard, arranging
  widgets included: the arrow keys move a widget. Focus always shows, as an outline in the accent
  color. Closing the settings, a widget's menu or arranging puts the focus back where it was.
- **Screen readers.** Controls have names, switches are switches, and widgets are named after their
  plugin. The page and each widget have a heading, not shown, to move around by. Changes that come
  by themselves, such as the end of a Focus interval, are announced.
- **Contrast.** Every text has at least 4.5:1 contrast, and every mark and outline 3:1. Text on the
  background takes its color from what is behind it: a light or dark color, or how bright your
  image is.
- **Motion.** Things move only when you do something, apart from rain, snow and clouds in the sky when the weather is shown there. When your system asks for reduced motion,
  Atria turns off every transition and animation, inside the included plugins too.
- **Languages.** English and Persian, with a right-to-left layout for Persian.
- **Color.** A choice never shows by color alone where a shape or weight can show it too.
- **High contrast.** With Windows Contrast themes or another forced-colors mode, the chosen option,
  the state of each switch, the chosen color and the edges of fields and buttons are drawn in your
  own colors, in the included widgets too.

The rules are in the [design guide](docs/design.md), which every included plugin follows.

## How it is checked

- Every change runs [axe-core](https://github.com/dequelabs/axe-core) over the whole interface for
  WCAG 2.2 A and AA problems: the page with every included widget, every settings tab and arranging
  widgets, in English and Persian, light and dark.
- The contrast of every color in the themes is tested against what it sits on.
- Browser tests use the page as a person would: by its roles and names, and with the keyboard.
- A browser test checks that every control on the page, in the settings and in the included
  widgets is at least 24 × 24 pixels, or has the room around it that WCAG 2.2 asks for instead.
- A browser test turns on high contrast, with the colors really replaced, and checks that every
  state above still shows.
- Browser tests check, on the page, in the compact views and the widget menu, on every settings
  tab, while arranging widgets and while restoring a backup, in English and Persian, light and
  dark:
  - **Keyboard.** Tab reaches every control, comes back round without getting stuck, and every
    stop shows a focus ring. The settings and arranging keep the focus while they are open, and the
    widget menu goes round with the arrow keys.
  - **Reflow and zoom.** Nothing scrolls sideways or is cut off at 320 pixels wide, nor at 200 %
    zoom.
  - **Text spacing.** With the wider letter, word, line and paragraph spacing of WCAG 2.2, 1.4.12,
    no text is cut off.
  - **Reduced motion.** When the system asks for it, nothing has a transition or an animation, and
    nothing moves after a change.
- Firefox runs the keyboard and reduced-motion checks on the page and in the settings too.

## Supported browsers

Chromium, Google Chrome, Microsoft Edge and Brave 126 or later, and Firefox 154 or later, with the
assistive technology of your system.

## Known limitations

- **The address bar has the focus in a new tab.** Chromium puts the cursor there and extensions
  cannot change that. After a click on the page, typing goes to Atria's search bar.
- **Your own background image.** Atria picks the text color from how bright the image is, but a busy
  image can still make text hard to read. The **Overlay** under Settings → Appearance softens it.
- **Plugins from outside.** Plugins you add from a folder are not checked by Atria, and may not
  follow the design guide.
- **Screen readers.** Atria has not been tested with every screen reader and browser combination.

## Report a barrier

If something in Atria is hard or impossible for you to use,
[open an issue](https://github.com/Panahifarah/atria/issues/new?template=bug_report.yml&labels=accessibility)
and say what you were trying to do, what you use (browser, screen reader, system settings) and what
happened. Persian and English are both fine. Barriers are treated as bugs.
