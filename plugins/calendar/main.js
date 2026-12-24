// @ts-check
/** @import { AtriaPlugin } from '../../src/plugin-api/types.ts' */

const STYLE = `
  #root {
    padding: 12px; border-radius: var(--atria-radius); background: var(--atria-surface);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--atria-line) 50%, transparent);
  }
  [hidden] { display: none !important; }
  :root[data-compact='true'] #root { padding: 10px 12px; }
  header { display: grid; grid-template-columns: 1fr auto auto auto; column-gap: 4px; padding-inline-start: 6px; }
  /* The title shares its row with the buttons. The line below it has the whole width, so that two
     months and two years fit, such as Esfand 1405 – Farvardin 1406 AP. */
  hgroup { display: grid; grid-area: 1 / 1 / 3 / -1; grid-template: subgrid / subgrid; min-width: 0; }
  hgroup p { grid-area: 2 / 1 / 3 / -1; }
  h2 { grid-area: 1 / 1; align-self: center; margin: 0; font-size: 17px; font-weight: 500; line-height: 1.25; }
  hgroup p, footer { margin: 0; font-size: 14px; color: var(--atria-ink-soft); }
  footer { margin-top: 6px; padding-inline-start: 6px; }
  button {
    display: grid; place-items: center; border: none; border-radius: var(--atria-radius); padding: 0;
    background: none; min-width: 30px; height: 30px; cursor: pointer;
    /* Above the titles' box, which covers their row too. */
    position: relative; grid-row: 1; align-self: center; white-space: nowrap;
  }
  button:hover { background: var(--atria-surface); }
  .today { padding: 0 9px; border: 1px solid var(--atria-line); border-radius: var(--atria-radius); font-size: 14px; }
  .arrow::before {
    content: ''; width: 8px; height: 8px; transform: rotate(45deg);
    border-block-start: 1.5px solid; border-inline-end: 1.5px solid;
  }
  .arrow:dir(rtl)::before { transform: rotate(-45deg); }
  .today { grid-column: 2; }
  .previous { grid-column: 3; transform: rotate(180deg); }
  .arrow:not(.previous) { grid-column: 4; }
  table { margin-top: 10px; width: 100%; table-layout: fixed; border-spacing: 0; }
  th { font-size: 14px; font-weight: 500; color: var(--atria-ink-soft); padding: 4px 0 8px; }
  td { padding: 1px 0; text-align: center; font-variant-numeric: tabular-nums; }
  td span { display: inline-grid; place-items: center; width: min(29px, 100%); height: 29px; border-radius: var(--atria-radius-inner); }
  td [aria-hidden] { opacity: .38; }
  td[title]:hover span { background: var(--atria-surface); }
  .weekend, .weekend span, .holiday span { color: var(--atria-accent); }
  /* Not by color alone: a holiday also has a dot under its number. */
  .holiday span { position: relative; }
  .holiday span::after {
    content: ''; position: absolute; bottom: 3px; width: 4px; height: 4px; border-radius: 50%;
    background: currentColor;
  }
  td[aria-current].holiday span::after { background: var(--atria-on-accent); }
  .hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  footer p { margin: 0; }
  td[aria-current] span, td[aria-current]:hover span {
    background: var(--atria-accent); color: var(--atria-on-accent); font-weight: 600;
    outline: 1px solid transparent;
  }
`;

const TEXTS = {
  en: { today: 'Today', previous: 'Previous month', next: 'Next month', todayIs: 'Today: {date}' },
  fa: { today: 'امروز', previous: 'ماه قبل', next: 'ماه بعد', todayIs: 'امروز: {date}' },
};

/** Names of Iran's official holidays, as the official calendar gives them, and in English. */
export const HOLIDAY_NAMES = {
  nowruz: { fa: 'عید نوروز', en: 'Nowruz' },
  republic: { fa: 'روز جمهوری اسلامی', en: 'Islamic Republic Day' },
  sizdah: { fa: 'سیزده بدر', en: 'Sizdah Bedar' },
  khomeini: { fa: 'رحلت حضرت امام خمینی (ره)', en: 'Death of Imam Khomeini' },
  khordad: { fa: 'قیام ۱۵ خرداد', en: '15 Khordad uprising' },
  revolution: { fa: 'پیروزی انقلاب اسلامی', en: 'Victory of the Islamic Revolution' },
  oil: { fa: 'ملی شدن صنعت نفت', en: 'Nationalization of the oil industry' },
  tasua: { fa: 'تاسوعای حسینی', en: 'Tasua' },
  ashura: { fa: 'عاشورای حسینی', en: 'Ashura' },
  arbaeen: { fa: 'اربعین حسینی', en: 'Arbaeen' },
  prophet: {
    fa: 'رحلت پیامبر (ص) و شهادت امام حسن (ع)',
    en: 'Death of the Prophet and martyrdom of Imam Hasan',
  },
  reza: { fa: 'شهادت امام رضا (ع)', en: 'Martyrdom of Imam Reza' },
  askari: { fa: 'شهادت امام حسن عسکری (ع)', en: 'Martyrdom of Imam Hasan al-Askari' },
  mawlid: { fa: 'میلاد حضرت رسول (ص) و امام صادق (ع)', en: 'Birth of the Prophet and Imam Sadiq' },
  fatima: { fa: 'شهادت حضرت فاطمه زهرا (س)', en: 'Martyrdom of Fatimah' },
  ali: { fa: 'ولادت حضرت علی (ع)', en: 'Birth of Imam Ali' },
  mabath: { fa: 'مبعث حضرت رسول اکرم (ص)', en: 'Mabath' },
  shaban: { fa: 'ولادت حضرت قائم (عج)', en: 'Birth of Imam Mahdi' },
  aliMartyrdom: { fa: 'شهادت حضرت علی (ع)', en: 'Martyrdom of Imam Ali' },
  fitr: { fa: 'عید سعید فطر', en: 'Eid al-Fitr' },
  sadiq: { fa: 'شهادت امام صادق (ع)', en: 'Martyrdom of Imam Sadiq' },
  adha: { fa: 'عید سعید قربان', en: 'Eid al-Adha' },
  ghadir: { fa: 'عید غدیر خم', en: 'Eid al-Ghadir' },
};
/** @typedef {keyof typeof HOLIDAY_NAMES} Holiday */

/** Holidays on the same Persian date every year: [month, day, holiday]. */
const SOLAR_HOLIDAYS = /** @type {const} */ ([
  [1, 1, 'nowruz'],
  [1, 2, 'nowruz'],
  [1, 3, 'nowruz'],
  [1, 4, 'nowruz'],
  [1, 12, 'republic'],
  [1, 13, 'sizdah'],
  [3, 14, 'khomeini'],
  [3, 15, 'khordad'],
  [11, 22, 'revolution'],
  [12, 29, 'oil'],
]);

/**
 * Holidays on the same Hijri date: [month, day, holiday]. The last day of Safar, the 29th or the
 * 30th, is added where the month ends.
 */
const LUNAR_HOLIDAYS = /** @type {const} */ ([
  [1, 9, 'tasua'],
  [1, 10, 'ashura'],
  [2, 20, 'arbaeen'],
  [2, 28, 'prophet'],
  [3, 8, 'askari'],
  [3, 17, 'mawlid'],
  [6, 3, 'fatima'],
  [7, 13, 'ali'],
  [7, 27, 'mabath'],
  [8, 15, 'shaban'],
  [9, 21, 'aliMartyrdom'],
  [10, 1, 'fitr'],
  [10, 2, 'fitr'],
  [10, 25, 'sadiq'],
  [12, 10, 'adha'],
  [12, 18, 'ghadir'],
]);

/**
 * Iran's Hijri months follow the moon as it is sighted, and no calculation, Intl's included, keeps
 * to them. So the Hijri date, and the holidays on it, come only from the official calendar of each
 * Persian year: where each Hijri month starts, as [Hijri year, month, Persian month, day]. Years
 * without it show neither. CONTRIBUTING.md says how to add a year.
 */
/** @typedef {[hijriYear: number, hijriMonth: number, month: number, day: number]} MonthStart */
/** @type {Record<number, { source: string, sha256: string, starts: MonthStart[] }>} */
export const HIJRI_YEARS = {
  1405: {
    // مرکز تقویم مؤسسهٔ ژئوفیزیک دانشگاه تهران, «تقویم رسمی کشور، سال ۱۴۰۵», final version.
    source:
      'https://calendar.ut.ac.ir/documents/2139738/7092644/Calendar-1405.pdf/64228cbb-f4de-dc32-4d2b-57db3c8e322f',
    sha256: '8e32b520d5da058414b9378d62a01117273336a4c074591f4e84d59ab32a963c',
    starts: [
      [1447, 10, 1, 1],
      [1447, 11, 1, 30],
      [1447, 12, 2, 28],
      [1448, 1, 3, 26],
      [1448, 2, 4, 25],
      [1448, 3, 5, 23],
      [1448, 4, 6, 22],
      [1448, 5, 7, 20],
      [1448, 6, 8, 20],
      [1448, 7, 9, 20],
      [1448, 8, 10, 20],
      [1448, 9, 11, 19],
      [1448, 10, 12, 19],
    ],
  },
};

const DAY = 86_400_000;
/** Days since 1970 of a local calendar day, the same whatever its hour. */
const dayNumber = (/** @type {Date} */ date) =>
  Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY);

const persianParts = new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});
/** The Persian year, month and day of a date. */
export function persianOf(/** @type {Date} */ date) {
  const parts = persianParts.formatToParts(date);
  const part = (/** @type {string} */ type) =>
    parseInt(parts.find((p) => p.type === type)?.value ?? '');
  return { year: part('year'), month: part('month'), day: part('day') };
}

/** The date, at noon, of a Persian year, month and day. */
export function fromPersian(
  /** @type {number} */ year,
  /** @type {number} */ month,
  /** @type {number} */ day,
) {
  // Farvardin starts on 20 or 21 March, the first six months have 31 days and the next five 30,
  // so this guess is at most a day off. A real date is found by stepping toward it.
  const guess = (month <= 6 ? (month - 1) * 31 : 186 + (month - 7) * 30) + day - 1;
  const target = year * 10_000 + month * 100 + day;
  for (const offset of [0, -1, 1, -2, 2]) {
    const date = new Date(year + 621, 2, 21 + guess + offset, 12);
    const found = persianOf(date);
    if (found.year * 10_000 + found.month * 100 + found.day === target) return date;
  }
  throw new Error(`No Persian date ${year}/${month}/${day}`);
}

/** Every known Hijri month start, in order, by day number. */
const MONTH_STARTS = Object.entries(HIJRI_YEARS)
  .flatMap(([year, { starts }]) =>
    starts.map(([hijriYear, hijriMonth, month, day]) => ({
      year: hijriYear,
      month: hijriMonth,
      day: dayNumber(fromPersian(Number(year), month, day)),
    })),
  )
  .sort((a, b) => a.day - b.day);

/**
 * The official Hijri date of a day, or null for a day in a Persian year without the official data.
 * `length` is the number of days of its month, or null when the month's end is not known yet.
 * @returns {{ year: number, month: number, day: number, length: number | null } | null}
 */
export function hijriOf(/** @type {Date} */ date) {
  if (!Object.hasOwn(HIJRI_YEARS, persianOf(date).year)) return null;
  const today = dayNumber(date);
  const at = MONTH_STARTS.findLastIndex((start) => start.day <= today);
  const start = MONTH_STARTS[at];
  if (!start) return null;
  const next = MONTH_STARTS[at + 1];
  const day = today - start.day + 1;
  if (day > 30) return null;
  return { year: start.year, month: start.month, day, length: next ? next.day - start.day : null };
}

/** Iran's official holidays on a day, in the order of the official list. */
export function holidaysOf(/** @type {Date} */ date) {
  const { month, day } = persianOf(date);
  /** @type {Holiday[]} */
  const found = SOLAR_HOLIDAYS.filter(([m, d]) => m === month && d === day).map(
    ([, , name]) => name,
  );
  const hijri = hijriOf(date);
  if (hijri) {
    for (const [m, d, name] of LUNAR_HOLIDAYS) {
      if (m === hijri.month && d === hijri.day) found.push(name);
    }
    if (hijri.month === 2 && hijri.length !== null && hijri.day === hijri.length)
      found.push('reza');
  }
  return [...new Set(found)];
}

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

/** @typedef {{firstDay: number, weekend?: number[]}} WeekInfo */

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
    const locale = /** @type {{getWeekInfo?(): WeekInfo, weekInfo?: WeekInfo}} */ (
      new Intl.Locale(language)
    );
    const week = locale.getWeekInfo?.() ?? locale.weekInfo;
    const weekStart = week ? week.firstDay % 7 : persian ? 6 : 0;
    // Friday in Iran, Saturday and Sunday in most other places, from the same region data.
    const weekend = new Set((week?.weekend ?? (persian ? [5] : [6, 7])).map((day) => day % 7));
    const root = atria.ui.registerWidget();
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.append(style);

    const header = document.createElement('header');
    const title = document.createElement('h2');
    title.id = 'month';
    // The months of the other calendar that this one spans, such as Azar – Dey for December.
    const subtitle = document.createElement('p');
    const titles = document.createElement('hgroup');
    titles.setAttribute('aria-live', 'polite');
    titles.append(title, subtitle);
    const today = document.createElement('button');
    today.textContent = texts.today;
    today.className = 'today';
    const previous = document.createElement('button');
    previous.className = 'arrow previous';
    previous.ariaLabel = texts.previous;
    const next = document.createElement('button');
    next.className = 'arrow';
    next.ariaLabel = texts.next;
    header.append(titles, today, previous, next);
    const table = document.createElement('table');
    table.setAttribute('aria-labelledby', title.id);
    // Today in the other calendar, shown, not only on hover, so keyboards and touch screens get it.
    const footer = document.createElement('footer');
    root.append(header, table, footer);
    const holidayName = (/** @type {Holiday} */ name) => HOLIDAY_NAMES[name][persian ? 'fa' : 'en'];
    // Month names from Intl in this language; the official date decides which month it is.
    const hijriMonths = new Intl.DateTimeFormat(language, {
      calendar: 'islamic-umalqura',
      month: 'long',
    });
    const hijriMonthNumber = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
      month: 'numeric',
    });
    /** @type {string[]} */
    const monthNames = [];
    for (let t = Date.UTC(2026, 0, 1); monthNames.filter(Boolean).length < 12; t += 10 * DAY) {
      const date = new Date(t);
      monthNames[Number(hijriMonthNumber.format(date))] = hijriMonths.format(date);
    }
    const numbers = new Intl.NumberFormat(language, { useGrouping: false });
    /** The official Hijri date in words, such as 11 Rajab 1448, or null. */
    const hijriText = (/** @type {Date} */ date) => {
      const hijri = hijriOf(date);
      if (!hijri) return null;
      return `${numbers.format(hijri.day)} ${monthNames[hijri.month]} ${numbers.format(hijri.year)}`;
    };

    const short = new Intl.DateTimeFormat(language, { weekday: persian ? 'narrow' : 'short' });
    const long = new Intl.DateTimeFormat(language, { weekday: 'long' });
    // A null cursor follows today, even when the month turns while the tab is open.
    /** @type {Date | null} */
    let cursor = null;
    let timer = 0;
    let rendered = '';
    /** The first day of the month shown, to know which way a change of month goes. */
    let shown = 0;
    const render = () => {
      const settings = atria.settings.get();
      const iran = settings.holidays === true;
      const calendar = settings.calendar === 'auto' ? defaultCalendar : String(settings.calendar);
      const start = settings.weekStart === 'auto' ? weekStart : Number(settings.weekStart);
      const now = new Date();
      rendered = now.toDateString();
      const month = monthOf(cursor ?? now, calendar);
      shown = month.first.getTime();
      const offset = (month.first.getDay() - start + 7) % 7;
      const compact = atria.widget?.compact === true;
      const otherCalendar = calendar === 'persian' ? 'gregory' : 'persian';
      const other = new Intl.DateTimeFormat(language, {
        calendar: otherCalendar,
        dateStyle: 'long',
      });
      const todayParts = [other.format(now), ...(iran ? [hijriText(now)] : [])].filter(Boolean);
      const todayHolidays = iran ? holidaysOf(now).map(holidayName) : [];
      today.hidden = compact;
      previous.hidden = compact;
      next.hidden = compact;
      table.hidden = compact;
      footer.hidden = compact;
      if (compact) {
        title.textContent = now.toLocaleDateString(language, {
          calendar,
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        });
        subtitle.textContent = [...todayParts, ...todayHolidays].join(persian ? '، ' : ', ');
      } else {
        title.textContent = month.first.toLocaleDateString(language, {
          calendar,
          month: 'long',
          year: 'numeric',
        });
        subtitle.textContent = new Intl.DateTimeFormat(language, {
          calendar: otherCalendar,
          month: 'long',
          year: 'numeric',
        }).formatRange(month.first, shift(month.next, -1));
      }
      const todayLine = document.createElement('p');
      todayLine.textContent = texts.todayIs.replace(
        '{date}',
        todayParts.join(persian ? '، ' : ', '),
      );
      const holidayLine = document.createElement('p');
      holidayLine.textContent = todayHolidays.join(persian ? '، ' : ', ');
      footer.replaceChildren(todayLine, ...(todayHolidays.length ? [holidayLine] : []));
      previous.onclick = () => browse(shift(month.first, -1), true);
      next.onclick = () => browse(month.next, true);

      // Replace the grid only. Keyboard focus stays on the button that turned the page.
      table.replaceChildren();
      const headings = table.createTHead().insertRow();
      for (let i = 0; i < 7; i++) {
        const date = shift(month.first, i - offset);
        const th = document.createElement('th');
        th.scope = 'col';
        th.ariaLabel = long.format(date);
        th.textContent = short.format(date);
        if (weekend.has(date.getDay())) th.className = 'weekend';
        headings.append(th);
      }
      // Six weeks keep the controls in place when browsing, including in a bottom corner.
      const body = table.createTBody();
      const number = new Intl.DateTimeFormat(language, { calendar, day: 'numeric' });
      for (let i = 0; i < 6; i++) {
        const row = body.insertRow();
        for (let j = 0; j < 7; j++) {
          const date = shift(month.first, i * 7 + j - offset);
          const cell = row.insertCell();
          const label = document.createElement('span');
          label.textContent = number.format(date);
          cell.append(label);
          if (weekend.has(date.getDay())) cell.className = 'weekend';
          if (date < month.first || date >= month.next) {
            label.ariaHidden = 'true';
            continue;
          }
          const names = iran ? holidaysOf(date).map(holidayName) : [];
          if (names.length) {
            cell.classList.add('holiday');
            // Read with the day's number, since the dot and the color are not.
            const words = document.createElement('span');
            words.className = 'hidden';
            words.textContent = ` ${names.join(persian ? '، ' : ', ')}`;
            cell.append(words);
          }
          const hijri = iran ? hijriText(date) : null;
          cell.title = [other.format(date), ...(hijri ? [hijri] : []), ...names].join('\n');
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
    /**
     * Shows another month. One the user asked for comes in from the side it lies on: a later month
     * from the end of the line, an earlier one from its start.
     * @param {Date | null} date
     */
    const browse = (date, byUser = false) => {
      const before = shown;
      cursor = date;
      render();
      if (!byUser || shown === before || !moves()) return;
      const { duration, easing } = timing();
      const toward = (shown > before ? 1 : -1) * (document.documentElement.dir === 'rtl' ? -1 : 1);
      const from = { opacity: 0, transform: `translateX(${toward * SLIDE}px)` };
      for (const part of [titles, table.tBodies[0]]) {
        part?.animate([from, {}], { duration: duration * APPEAR, easing });
      }
    };
    today.onclick = () => browse(null, true);
    atria.on('settings', () => browse(null));
    atria.on('compact', render);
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

/** How far a new month slides in, in pixels, and how much longer appearing takes than a change. */
const SLIDE = 8;
const APPEAR = 1.5;

/** Whether things may move: not when the system asks for reduced motion. */
const moves = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The page's duration and curve for a change of state, which plugins get as variables. */
function timing() {
  const style = getComputedStyle(document.documentElement);
  const value = style.getPropertyValue('--atria-duration').trim();
  const duration = value.endsWith('ms') ? parseFloat(value) : parseFloat(value) * 1000;
  const easing = style.getPropertyValue('--atria-ease').trim() || 'ease-out';
  return { duration: Number.isFinite(duration) ? duration : 160, easing };
}
