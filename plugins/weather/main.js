// @ts-check
/** @import { AtriaPlugin } from '../../src/plugin-api/types.ts' */

/**
 * @typedef {{ name: string, region: string, latitude: number, longitude: number }} City
 * @typedef {{ date: string, code: number, high: number, low: number }} Day
 * @typedef {{ temperature: number, code: number, day: boolean, days: Day[] }} Weather
 * @typedef {{ key: string, at: number, weather: Weather }} Cached
 */

export const FORECAST = 'https://api.open-meteo.com/v1/forecast';
export const SEARCH = 'https://geocoding-api.open-meteo.com/v1/search';
export const SOURCE = 'https://open-meteo.com/';
/** The service asks for no more than this, and the weather rarely changes faster. */
export const FRESH_FOR = 30 * 60_000;
const DAYS = 4;

const STYLE = `
  #root { padding: 14px 16px 10px; border-radius: var(--atria-radius); background: var(--atria-surface); }
  [hidden] { display: none !important; }
  .summary h2 { margin: 0; overflow: hidden; font-size: 15px; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
  .now { display: flex; align-items: center; gap: 12px; margin-top: 6px; }
  .now svg { flex: none; width: 40px; height: 40px; }
  .temperature { font-size: 40px; font-weight: 300; line-height: 1; font-variant-numeric: tabular-nums; }
  .condition { color: var(--atria-ink-soft); }
  :root[data-compact='true'] #root:has(.weather:not([hidden])) { padding: 10px 14px; }
  :root[data-compact='true'] .summary { display: flex; align-items: center; gap: 8px; }
  :root[data-compact='true'] .summary h2 { flex: 1; min-width: 0; }
  /* The data's licence asks for the credit, so it stays in the compact view too. */
  :root[data-compact='true'] .credit { margin-top: 4px; }
  :root[data-compact='true'] .now { flex: none; gap: 6px; margin-top: 0; }
  :root[data-compact='true'] .now svg { width: 18px; height: 18px; }
  :root[data-compact='true'] .temperature { font-size: 16px; font-weight: 500; }
  :root[data-compact='true'] .condition { font-size: 13px; max-width: 110px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  ol { display: grid; grid-template-columns: repeat(${DAYS}, 1fr); gap: 4px; margin: 12px 0 0; padding: 0; list-style: none; }
  li { display: grid; justify-items: center; gap: 2px; font-variant-numeric: tabular-nums; }
  li svg { width: 22px; height: 22px; }
  .low, .weekday { color: var(--atria-ink-soft); }
  /* A number with its degree sign stays in that order in right-to-left text too. */
  .temperature, .high, .low { unicode-bidi: isolate; direction: ltr; }
  footer { display: flex; align-items: center; gap: 8px; margin-top: 10px; color: var(--atria-ink-soft); font-size: 12px; }
  footer p { flex: 1; margin: 0; }
  button {
    padding: 2px 4px; border: 0; border-radius: var(--atria-radius-inner); background: none;
    color: var(--atria-ink-soft); font-size: 12px; text-decoration: underline; text-underline-offset: 3px;
  }
  button:hover { color: var(--atria-ink); }
  /* Its text lines up with the text above. */
  footer button { margin-inline: -4px; }
  form input {
    display: block; width: 100%; height: 40px; padding: 0 12px; border: 1px solid var(--atria-line);
    border-radius: var(--atria-radius); background: none;
  }
  ::placeholder { color: var(--atria-ink-soft); opacity: 1; }
  ul { display: grid; gap: 2px; margin: 6px 0 0; padding: 0; list-style: none; }
  ul button {
    display: block; width: 100%; padding: 8px 10px; color: var(--atria-ink); font-size: inherit;
    text-align: start; text-decoration: none;
  }
  ul button:hover { background: var(--atria-surface); }
  ul small { display: block; color: var(--atria-ink-soft); }
  .message { margin: 8px 2px 0; color: var(--atria-ink-soft); }
  /* At the top, so that it never adds to the height that the frame follows. */
  .visually-hidden {
    position: absolute; top: 0; width: 1px; height: 1px; margin: 0; overflow: hidden;
    clip-path: inset(50%);
  }
`;

/** Line icons on a 24 grid, drawn in the current text color. */
const SHAPES = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/>',
  partly:
    '<path d="M9 3.5v1.5M3.5 9H5M5.1 5.1l1 1M12.9 5.1l-1 1"/><path d="M6 11.2A3.5 3.5 0 0 1 12.3 8"/><path d="M8 19h9a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6 1.4A2.8 2.8 0 0 0 8 19z"/>',
  cloud: '<path d="M7 18.5h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.6A3.2 3.2 0 0 0 7 18.5z"/>',
  fog: '<path d="M4 9h16M6 13h14M4 17h12"/>',
  rain: '<path d="M7 14.5h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.6A3.2 3.2 0 0 0 7 14.5z"/><path d="M9 17.5l-1 2.5M13 17.5l-1 2.5M17 17.5l-1 2.5"/>',
  snow: '<path d="M7 14.5h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.6A3.2 3.2 0 0 0 7 14.5z"/><path d="M8.5 18.5h.01M12 20h.01M15.5 18.5h.01" stroke-width="2.4"/>',
  storm:
    '<path d="M7 14.5h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.6A3.2 3.2 0 0 0 7 14.5z"/><path d="M12.5 15l-2 3.5h3l-2 3.5"/>',
};

/** @param {keyof typeof SHAPES} shape */
const icon = (shape) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" ' +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SHAPES[shape]}</svg>`;

/**
 * WMO weather codes, as the service gives them, grouped into what is worth telling apart.
 * @type {Record<number, [string, keyof typeof SHAPES]>}
 */
const CODES = {
  0: ['clear', 'sun'],
  1: ['mainlyClear', 'sun'],
  2: ['partlyCloudy', 'partly'],
  3: ['overcast', 'cloud'],
  45: ['fog', 'fog'],
  48: ['fog', 'fog'],
  51: ['drizzle', 'rain'],
  53: ['drizzle', 'rain'],
  55: ['drizzle', 'rain'],
  56: ['freezingDrizzle', 'rain'],
  57: ['freezingDrizzle', 'rain'],
  61: ['lightRain', 'rain'],
  63: ['rain', 'rain'],
  65: ['heavyRain', 'rain'],
  66: ['freezingRain', 'rain'],
  67: ['freezingRain', 'rain'],
  71: ['lightSnow', 'snow'],
  73: ['snow', 'snow'],
  75: ['heavySnow', 'snow'],
  77: ['snowGrains', 'snow'],
  80: ['showers', 'rain'],
  81: ['showers', 'rain'],
  82: ['heavyShowers', 'rain'],
  85: ['snowShowers', 'snow'],
  86: ['snowShowers', 'snow'],
  95: ['thunderstorm', 'storm'],
  96: ['thunderstormHail', 'storm'],
  99: ['thunderstormHail', 'storm'],
};

/**
 * What a code means and how it is drawn. A code the service adds later reads as cloudy.
 * @param {number} code
 * @param {boolean} [day]
 * @returns {{ text: string, shape: keyof typeof SHAPES }}
 */
export function conditionOf(code, day = true) {
  const [text, shape] = CODES[code] ?? ['overcast', 'cloud'];
  return { text, shape: shape === 'sun' && !day ? 'moon' : shape };
}

/**
 * @param {City} city
 * @param {string} unit
 */
export function forecastUrl(city, unit) {
  const query = new URLSearchParams({
    latitude: String(city.latitude),
    longitude: String(city.longitude),
    current: 'temperature_2m,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min',
    timezone: 'auto',
    forecast_days: String(DAYS + 1),
    temperature_unit: unit === 'fahrenheit' ? 'fahrenheit' : 'celsius',
  });
  return `${FORECAST}?${query}`;
}

/**
 * @param {string} name
 * @param {string} language
 */
export function searchUrl(name, language) {
  const query = new URLSearchParams({
    name: name.trim(),
    count: '6',
    language: (language.split('-')[0] ?? 'en').toLowerCase(),
    format: 'json',
  });
  return `${SEARCH}?${query}`;
}

/**
 * What the sky shows for a code.
 * @param {number} code
 * @returns {import('../../src/plugin-api/types.ts').SkyCondition}
 */
export function skyFor(code) {
  const { shape } = conditionOf(code);
  if (shape === 'sun') return 'clear';
  if (shape === 'partly') return 'partly';
  if (shape === 'fog' || shape === 'rain' || shape === 'snow' || shape === 'storm') return shape;
  return 'cloudy';
}

/**
 * How hard it comes down for a code, or undefined for in between.
 * @param {number} code
 * @returns {import('../../src/plugin-api/types.ts').SkyIntensity | undefined}
 */
export function skyIntensity(code) {
  if ([51, 53, 55, 56, 57].includes(code)) return 'drizzle';
  if ([61, 66, 71, 77, 80, 85].includes(code)) return 'light';
  if ([65, 67, 75, 82, 86, 95, 96, 99].includes(code)) return 'heavy';
  return undefined;
}

/** Older weather than this is no longer what it looks like outside. */
export const SKY_FOR = 3 * 60 * 60_000;

const isNumber = (/** @type {unknown} */ value) =>
  typeof value === 'number' && Number.isFinite(value);

/**
 * A city as it was stored, or null when there is none or it is damaged.
 * @param {unknown} value
 * @returns {City | null}
 */
export function asCity(value) {
  if (typeof value !== 'object' || value === null) return null;
  const { name, region, latitude, longitude } = /** @type {Record<string, unknown>} */ (value);
  if (typeof name !== 'string' || !name || !isNumber(latitude) || !isNumber(longitude)) return null;
  return {
    name: name.slice(0, 100),
    region: typeof region === 'string' ? region.slice(0, 200) : '',
    latitude: /** @type {number} */ (latitude),
    longitude: /** @type {number} */ (longitude),
  };
}

/**
 * The cities in a search answer, each with where it is, so that two of one name can be told apart.
 * @param {unknown} answer
 * @param {string} [comma] Between the parts of the region, in the user's language.
 * @returns {City[]}
 */
export function citiesFrom(answer, comma = ', ') {
  const results = /** @type {{ results?: unknown }} */ (answer ?? {}).results;
  if (!Array.isArray(results)) return [];
  return results.flatMap((result) => {
    const { admin1, country } = result ?? {};
    const region = [admin1, country]
      .filter(
        (part, index, parts) => typeof part === 'string' && part && parts.indexOf(part) === index,
      )
      .join(comma);
    const city = asCity({ ...result, region });
    return city ? [city] : [];
  });
}

/**
 * The parts of a forecast answer that are shown. Null when the answer is not usable.
 * @param {unknown} answer
 * @returns {Weather | null}
 */
export function weatherFrom(answer) {
  const { current, daily } = /** @type {Record<string, any>} */ (answer ?? {});
  if (!current || !isNumber(current.temperature_2m) || !isNumber(current.weather_code)) return null;
  const dates = Array.isArray(daily?.time) ? daily.time : [];
  /** @type {Day[]} */
  const days = dates.flatMap((/** @type {unknown} */ date, /** @type {number} */ index) => {
    const code = daily.weather_code?.[index];
    const high = daily.temperature_2m_max?.[index];
    const low = daily.temperature_2m_min?.[index];
    return typeof date === 'string' && isNumber(code) && isNumber(high) && isNumber(low)
      ? [{ date, code, high, low }]
      : [];
  });
  return {
    temperature: current.temperature_2m,
    code: current.weather_code,
    day: current.is_day !== 0,
    // Today is shown above; the list starts tomorrow.
    days: days.slice(1, DAYS + 1),
  };
}

/** What the cached weather is for: a city and a unit. A different one is fetched anew. */
export const cacheKey = (/** @type {City} */ city, /** @type {string} */ unit) =>
  `${city.latitude},${city.longitude},${unit}`;

/**
 * @param {unknown} value
 * @returns {Cached | null}
 */
export function asCached(value) {
  if (typeof value !== 'object' || value === null) return null;
  const { key, at, weather } = /** @type {Record<string, any>} */ (value);
  if (typeof key !== 'string' || !isNumber(at) || !weather || !isNumber(weather.temperature)) {
    return null;
  }
  return {
    key,
    at,
    weather: { ...weather, days: Array.isArray(weather.days) ? weather.days : [] },
  };
}

export const isFresh = (
  /** @type {Cached | null} */ cached,
  /** @type {string} */ key,
  now = Date.now(),
) => !!cached && cached.key === key && now - cached.at < FRESH_FOR && cached.at <= now;

/** @type {AtriaPlugin} */
export default {
  async activate(atria) {
    // Persian, and Iranian Azerbaijani with it, write the Arabic comma.
    const comma = atria.language.split('-')[0] === 'fa' ? '، ' : ', ';
    const degrees = new Intl.NumberFormat(atria.language, { maximumFractionDigits: 0 });
    const time = new Intl.DateTimeFormat(atria.language, { hour: 'numeric', minute: '2-digit' });
    const weekday = new Intl.DateTimeFormat(atria.language, { weekday: 'short', timeZone: 'UTC' });
    const condition = (/** @type {number} */ code, /** @type {boolean} */ day = true) => {
      const { text: key, shape } = conditionOf(code, day);
      return { label: atria.text(key), shape };
    };

    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.append(style);
    const root = atria.ui.registerWidget();
    root.innerHTML = `
      <section class="weather" hidden>
        <div class="summary">
          <h2></h2>
          <div class="now">
            <span class="shape"></span>
            <span class="temperature"></span>
            <span class="condition"></span>
          </div>
        </div>
        <ol aria-label="${atria.text('forecast')}"></ol>
        <footer class="meta">
          <p class="status" role="status"></p>
          <button type="button" class="change">${atria.text('change')}</button>
        </footer>
        <footer class="credit"><button type="button" class="source">${atria.text('source')}</button></footer>
      </section>
      <section class="search" hidden>
        <form role="search">
          <input type="search" enterkeyhint="search" autocomplete="off"
            aria-label="${atria.text('find')}" placeholder="${atria.text('find')}" aria-describedby="search-message">
        </form>
        <ul></ul>
        <p class="message" id="search-message" role="status"></p>
        <button type="button" class="cancel" hidden>${atria.text('cancel')}</button>
      </section>`;
    const $ = (/** @type {string} */ selector) =>
      /** @type {HTMLElement} */ (root.querySelector(selector));
    const weatherView = $('.weather');
    const searchView = $('.search');
    const input = /** @type {HTMLInputElement} */ ($('input'));
    const results = $('ul');
    const message = $('.message');
    const status = $('.status');

    let city = asCity(await atria.storage.get('city'));
    let cached = asCached(await atria.storage.get('weather'));
    let failed = false;
    let searching = !city;

    const unit = () => String(atria.settings.get().unit ?? 'celsius');
    const key = () => (city ? cacheKey(city, unit()) : '');

    function updateSky() {
      const current = cached?.key === key() && Date.now() - cached.at < SKY_FOR ? cached : null;
      const shown = current && atria.settings.get().sky !== false;
      // Older versions of Atria have no sky to draw in.
      void atria.sky?.set(shown ? skyFor(current.weather.code) : null, {
        moving: true,
        intensity: shown ? skyIntensity(current.weather.code) : undefined,
      });
    }

    function render() {
      updateSky();
      weatherView.hidden = searching;
      searchView.hidden = !searching;
      $('.cancel').hidden = !city;
      if (searching || !city) return;
      $('h2').textContent = city.name;
      $('h2').title = [city.name, city.region].filter(Boolean).join(comma);
      const compact = atria.widget?.compact === true;
      const current = cached?.key === key() ? cached : null;
      const now = $('.now');
      now.hidden = !current;
      $('ol').hidden = !current || compact || !atria.settings.get().forecast;
      $('.meta').hidden = compact && !!current;
      if (!current) {
        status.textContent = failed ? atria.text('failed') : atria.text('loading');
        return;
      }
      const { weather } = current;
      const today = condition(weather.code, weather.day);
      $('.shape').innerHTML = icon(today.shape);
      $('.temperature').textContent = `${degrees.format(weather.temperature)}°`;
      $('.condition').textContent = today.label;
      $('ol').innerHTML = '';
      for (const day of weather.days) {
        const { label, shape } = condition(day.code);
        const item = document.createElement('li');
        item.innerHTML =
          `<span class="weekday"></span>${icon(shape)}<span class="visually-hidden"></span>` +
          `<span><span class="high"></span> <span class="low"></span></span>`;
        /** @type {HTMLElement} */ (item.querySelector('.weekday')).textContent = weekday.format(
          new Date(`${day.date}T00:00:00Z`),
        );
        /** @type {HTMLElement} */ (item.querySelector('.visually-hidden')).textContent = label;
        const high = /** @type {HTMLElement} */ (item.querySelector('.high'));
        high.textContent = `${degrees.format(day.high)}°`;
        high.setAttribute('aria-label', `${atria.text('high')} ${degrees.format(day.high)}°`);
        const low = /** @type {HTMLElement} */ (item.querySelector('.low'));
        low.textContent = `${degrees.format(day.low)}°`;
        low.setAttribute('aria-label', `${atria.text('low')} ${degrees.format(day.low)}°`);
        $('ol').append(item);
      }
      const at = time.format(current.at);
      status.textContent = atria.text(failed ? 'stale' : 'updated', { time: at });
    }

    let fetching = false;
    async function refresh(force = false) {
      if (!city || fetching || (!force && isFresh(cached, key()))) return;
      fetching = true;
      const wanted = key();
      try {
        const { ok, body } = await atria.network.fetch(forecastUrl(city, unit()));
        const weather = ok ? weatherFrom(JSON.parse(body)) : null;
        if (!weather) throw new Error('No usable weather');
        if (wanted !== key()) return;
        cached = { key: wanted, at: Date.now(), weather };
        failed = false;
        await atria.storage.set('weather', cached);
      } catch {
        failed = true;
      } finally {
        fetching = false;
        render();
      }
    }

    // Searching as the user types, a moment after the last key, and only the latest answer counts.
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let typing;
    let asked = 0;
    async function search() {
      const name = input.value.trim();
      const request = ++asked;
      results.innerHTML = '';
      if (name.length < 2) {
        message.textContent = name ? atria.text('findHint') : '';
        return;
      }
      message.textContent = atria.text('searching');
      let cities;
      try {
        const { ok, body } = await atria.network.fetch(searchUrl(name, atria.language));
        if (!ok) throw new Error('Search failed');
        cities = citiesFrom(JSON.parse(body), comma);
      } catch {
        if (request === asked) message.textContent = atria.text('searchFailed');
        return;
      }
      if (request !== asked) return;
      message.textContent = cities.length
        ? atria.text('found', { count: cities.length })
        : atria.text('notFound');
      for (const found of cities) {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = found.name;
        const where = document.createElement('small');
        where.textContent = found.region;
        button.append(where);
        button.addEventListener('click', () => void choose(found));
        item.append(button);
        results.append(item);
      }
      appear(results, 'translateY(-6px)');
    }

    /** @param {City} chosen */
    async function choose(chosen) {
      city = chosen;
      searching = false;
      failed = false;
      input.value = '';
      results.innerHTML = '';
      message.textContent = '';
      render();
      appear(weatherView);
      $('.change').focus();
      await atria.storage.set('city', chosen);
      await refresh();
    }

    input.addEventListener('input', () => {
      clearTimeout(typing);
      typing = setTimeout(search, 350);
    });
    $('form').addEventListener('submit', (event) => {
      event.preventDefault();
      clearTimeout(typing);
      void search();
    });
    $('.change').addEventListener('click', () => {
      searching = true;
      render();
      appear(searchView);
      input.focus();
    });
    $('.cancel').addEventListener('click', () => {
      searching = false;
      render();
      appear(weatherView);
      $('.change').focus();
    });
    searchView.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && city) {
        searching = false;
        render();
        appear(weatherView);
        $('.change').focus();
      }
    });
    $('.source').addEventListener('click', () => void atria.links.open(SOURCE, { newTab: true }));

    // Another tab may have fetched already, or chosen another city.
    atria.on('storage', ({ key: stored, value }) => {
      if (stored === 'weather') cached = asCached(value);
      if (stored === 'city') city = asCity(value);
      if (stored === 'weather' || stored === 'city') {
        failed = false;
        render();
      }
    });
    atria.on('settings', () => {
      render();
      void refresh();
    });
    atria.on('compact', render);

    render();
    // Activation does not wait for the network; the stored weather is already on screen.
    void refresh();
    setInterval(() => void refresh(), 60_000);
  },
};

/** How much longer appearing takes than a change of state. */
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

/**
 * Fades in what the user asked for: another view, or a list from slightly above.
 * @param {HTMLElement} element
 * @param {string} [from] where it comes from, as a transform
 */
function appear(element, from) {
  if (!moves()) return;
  const { duration, easing } = timing();
  const start = from ? { opacity: 0, transform: from } : { opacity: 0 };
  element.animate([start, {}], { duration: duration * APPEAR, easing });
}
