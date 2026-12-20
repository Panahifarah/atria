// @ts-check
/** @import { AtriaPlugin } from '../../src/plugin-api/types.ts' */

const STYLE = `
  #root {
    padding: 12px; border-radius: 12px; background: var(--atria-surface);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--atria-line) 50%, transparent);
  }
  header { display: flex; align-items: center; gap: 4px; padding-inline-start: 6px; }
  h2 { margin: 0; margin-inline-end: auto; font-size: 17px; font-weight: 550; line-height: 1.25; }
  button {
    display: grid; place-items: center; border: none; border-radius: 50%; padding: 0;
    background: none; min-width: 30px; height: 30px; cursor: pointer;
  }
  button:hover { background: var(--atria-surface); }
  .today { padding: 0 9px; border: 1px solid var(--atria-line); border-radius: 16px; font-size: 13px; }
  .arrow::before {
    content: ''; width: 8px; height: 8px; transform: rotate(45deg);
    border-block-start: 1.5px solid; border-inline-end: 1.5px solid;
  }
  .arrow:dir(rtl)::before { transform: rotate(-45deg); }
  .previous { transform: rotate(180deg); }
  table { margin-top: 10px; width: 100%; table-layout: fixed; border-spacing: 0; }
  th { font-size: 12px; font-weight: 500; color: var(--atria-ink-soft); padding: 4px 0 8px; }
  td { padding: 1px 0; text-align: center; font-variant-numeric: tabular-nums; }
  td span { display: inline-grid; place-items: center; width: min(29px, 100%); height: 29px; border-radius: 50%; }
  td [aria-hidden] { opacity: .38; }
  td[title]:hover span { background: var(--atria-surface); }
  td[aria-current] span, td[aria-current]:hover span {
    background: var(--atria-accent); color: light-dark(white, #141028); font-weight: 600;
    outline: 1px solid transparent;
  }
`;

const TEXTS = {
  en: { today: 'Today', previous: 'Previous month', next: 'Next month' },
  fa: { today: 'امروز', previous: 'ماه قبل', next: 'ماه بعد' },
};

/** Use local calendar days, not 24-hour intervals, across changes in daylight saving time. */
function shift(/** @type {Date} */ date, /** @type {number} */ days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);
}

/** Let Intl handle both calendars' leap years. From the first, 31 days always reach the next month. */
export function monthOf(/** @type {Date} */ date, /** @type {string} */ calendar) {
  const number = new Intl.DateTimeFormat('en', { calendar, day: 'numeric' });
  const day = (/** @type {Date} */ value) => Number(number.format(value));
  const start = (/** @type {Date} */ value) => shift(value, 1 - day(value));
  const first = start(date);
  const next = start(shift(first, 31));
  return { first, next };
}

/** @type {() => void} */
let stop;

/** @type {AtriaPlugin} */
export default {
  activate(atria) {
    const { language } = atria;
    const persian = language.split('-')[0] === 'fa';
    const texts = persian ? TEXTS.fa : TEXTS.en;
    const defaultCalendar = persian ? 'persian' : 'gregory';
    // Intl uses 7 for Sunday, Date uses 0. Some browsers expose weekInfo as a property.
    const locale =
      /** @type {{getWeekInfo?(): {firstDay: number}, weekInfo?: {firstDay: number}}} */ (
        new Intl.Locale(language)
      );
    const week = locale.getWeekInfo?.() ?? locale.weekInfo;
    const weekStart = week ? week.firstDay % 7 : persian ? 6 : 0;
    const root = atria.ui.registerWidget();
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.append(style);

    const header = document.createElement('header');
    const title = document.createElement('h2');
    title.id = 'month';
    title.setAttribute('aria-live', 'polite');
    const today = document.createElement('button');
    today.textContent = texts.today;
    today.className = 'today';
    const previous = document.createElement('button');
    previous.className = 'arrow previous';
    previous.ariaLabel = texts.previous;
    const next = document.createElement('button');
    next.className = 'arrow';
    next.ariaLabel = texts.next;
    header.append(title, today, previous, next);
    const table = document.createElement('table');
    table.setAttribute('aria-labelledby', title.id);
    root.append(header, table);

    const short = new Intl.DateTimeFormat(language, { weekday: persian ? 'narrow' : 'short' });
    const long = new Intl.DateTimeFormat(language, { weekday: 'long' });
    // A null cursor follows today, even when the month turns while the tab is open.
    /** @type {Date | null} */
    let cursor = null;
    let timer = 0;
    let rendered = '';
    const render = () => {
      const settings = atria.settings.get();
      const calendar = settings.calendar === 'auto' ? defaultCalendar : String(settings.calendar);
      const start = settings.weekStart === 'auto' ? weekStart : Number(settings.weekStart);
      const now = new Date();
      rendered = now.toDateString();
      const month = monthOf(cursor ?? now, calendar);
      const offset = (month.first.getDay() - start + 7) % 7;
      title.textContent = month.first.toLocaleDateString(language, {
        calendar,
        month: 'long',
        year: 'numeric',
      });
      previous.onclick = () => browse(shift(month.first, -1));
      next.onclick = () => browse(month.next);

      // Replace the grid only. Keyboard focus stays on the button that turned the page.
      table.replaceChildren();
      const headings = table.createTHead().insertRow();
      for (let i = 0; i < 7; i++) {
        const date = shift(month.first, i - offset);
        const th = document.createElement('th');
        th.scope = 'col';
        th.ariaLabel = long.format(date);
        th.textContent = short.format(date);
        headings.append(th);
      }
      // Six weeks keep the controls in place when browsing, including in a bottom corner.
      const body = table.createTBody();
      const number = new Intl.DateTimeFormat(language, { calendar, day: 'numeric' });
      const other = new Intl.DateTimeFormat(language, {
        calendar: calendar === 'persian' ? 'gregory' : 'persian',
        dateStyle: 'long',
      });
      for (let i = 0; i < 6; i++) {
        const row = body.insertRow();
        for (let j = 0; j < 7; j++) {
          const date = shift(month.first, i * 7 + j - offset);
          const cell = row.insertCell();
          const label = document.createElement('span');
          label.textContent = number.format(date);
          cell.append(label);
          if (date < month.first || date >= month.next) {
            label.ariaHidden = 'true';
            continue;
          }
          cell.title = other.format(date);
          if (date.toDateString() === rendered) {
            cell.ariaCurrent = 'date';
            cursor = null;
          }
        }
      }
      clearTimeout(timer);
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = window.setTimeout(render, midnight.getTime() - now.getTime());
    };
    const browse = (/** @type {Date | null} */ date) => {
      cursor = date;
      render();
    };
    today.onclick = () => browse(null);
    atria.on('settings', () => browse(null));
    const onVisible = () => {
      if (document.visibilityState === 'visible' && rendered !== new Date().toDateString())
        render();
    };
    document.addEventListener('visibilitychange', onVisible);
    stop = () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
    render();
  },
  deactivate() {
    stop();
  },
};
