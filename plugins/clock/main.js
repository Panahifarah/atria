// @ts-check
/** @import { AtriaPlugin, SettingValues } from '../../src/plugin-api/types.ts' */

const STYLE = `
  #root { text-align: center; }
  time { display: block; }
  .time { font-size: 88px; font-weight: 300; line-height: 1; font-variant-numeric: tabular-nums; }
  .date { margin-top: 6px; font-size: 19px; }
`;

/** @type {number | undefined} */
let timer;
/** @type {(() => void) | undefined} */
let onVisible;

/** @type {AtriaPlugin} */
export default {
  activate(atria) {
    const root = atria.ui.registerWidget();
    const style = document.createElement('style');
    style.textContent = STYLE;
    const time = document.createElement('time');
    time.className = 'time';
    const date = document.createElement('time');
    date.className = 'date';
    document.head.append(style);
    root.append(time, date);

    /** @param {SettingValues} settings */
    const render = (settings) => {
      const now = new Date();
      time.textContent = now.toLocaleTimeString(atria.language, {
        hour: 'numeric',
        minute: '2-digit',
        ...(settings.showSeconds && { second: '2-digit' }),
        ...(settings.hours !== 'auto' && {
          hourCycle: /** @type {'h12' | 'h23'} */ (settings.hours),
        }),
      });
      date.style.display = settings.showDate ? '' : 'none';
      date.textContent = now.toLocaleDateString(atria.language, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      });
      // Wake up exactly when the text changes next, not on a drifting interval.
      const step = settings.showSeconds ? 1000 : 60_000;
      clearTimeout(timer);
      timer = window.setTimeout(() => render(atria.settings.get()), step - (Date.now() % step));
    };

    render(atria.settings.get());
    atria.on('settings', render);
    // Timers stand still while the computer sleeps, so catch up as soon as the page is seen again.
    onVisible = () => {
      if (document.visibilityState === 'visible') render(atria.settings.get());
    };
    document.addEventListener('visibilitychange', onVisible);
  },

  deactivate() {
    clearTimeout(timer);
    if (onVisible) document.removeEventListener('visibilitychange', onVisible);
  },
};
