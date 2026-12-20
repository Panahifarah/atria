// @ts-check
/** @import { AtriaPlugin } from '../../src/plugin-api/types.ts' */

const STYLE = `
  nav { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px; padding: 3px; }
  a {
    max-width: 180px; padding: 7px 12px; border-radius: 4px; overflow: hidden;
    text-decoration: none; text-overflow: ellipsis; white-space: nowrap;
  }
  a:hover { background: var(--atria-surface); }
  p { margin: 0; text-align: center; color: var(--atria-ink-soft); }

  .tiles { display: grid; grid-template-columns: repeat(auto-fill, 86px); justify-content: center; }
  .tiles a {
    display: grid; justify-items: center; gap: 8px; max-width: none; padding: 10px 4px 8px;
    border-radius: 12px; transition: background-color 120ms ease-out;
  }
  .mark {
    display: grid; place-items: center; width: 44px; height: 44px; border-radius: 13px;
    background: oklch(0.53 0.1 var(--hue)); color: white; font-size: 20px; font-weight: 600;
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.14), 0 6px 14px -8px rgb(0 0 0 / 0.5);
    transition: transform 120ms ease-out;
  }
  .tiles a:hover .mark { transform: translateY(-2px); }
  .label { width: 100%; overflow: hidden; text-overflow: ellipsis; font-size: 13px; text-align: center; }
`;

const TEXTS = {
  en: { name: 'Bookmarks', empty: 'Add pages to your bookmarks bar to see them here.' },
  fa: { name: 'نشانک‌ها', empty: 'صفحه‌ها را به نوار نشانک‌ها اضافه کنید تا اینجا دیده شوند.' },
};

/** The same color for a site every time, without asking anyone for its icon. */
export function hueOf(/** @type {string} */ host) {
  let hash = 0;
  for (const char of host.replace(/^www\./, ''))
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 360;
  return hash;
}

/** The first letter as a reader sees it, so an emoji or an accented letter stays whole. */
export function initial(/** @type {string} */ text) {
  const [first] = new Intl.Segmenter().segment(text.trim());
  return first ? first.segment.toLocaleUpperCase() : '';
}

/** @type {AtriaPlugin} */
export default {
  async activate(atria) {
    const language = /** @type {keyof typeof TEXTS} */ (atria.language.split('-')[0]);
    const texts = TEXTS[language] ?? TEXTS.en;
    const root = atria.ui.registerWidget();
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.append(style);
    const bookmarks = await atria.bookmarks.list();

    const render = () => {
      const { limit, style } = atria.settings.get();
      if (!bookmarks.length) {
        const empty = document.createElement('p');
        empty.textContent = texts.empty;
        return root.replaceChildren(empty);
      }
      const nav = document.createElement('nav');
      nav.setAttribute('aria-label', texts.name);
      if (style === 'tiles') nav.className = 'tiles';
      for (const { title, url } of bookmarks.slice(0, Number(limit))) {
        const link = document.createElement('a');
        const { hostname } = new URL(url);
        const name = title || hostname;
        link.href = url;
        if (style === 'tiles') {
          const mark = document.createElement('span');
          mark.className = 'mark';
          mark.ariaHidden = 'true';
          mark.textContent = initial(name);
          mark.style.setProperty('--hue', String(hueOf(hostname)));
          const label = document.createElement('span');
          label.className = 'label';
          label.textContent = name;
          link.append(mark, label);
        } else {
          link.textContent = name;
        }
        link.title = url;
        link.dir = 'auto';
        link.addEventListener('click', (event) => {
          // The frame itself may not navigate, so Atria opens the page.
          event.preventDefault();
          const newTab = atria.settings.get().newTab === true || event.ctrlKey || event.metaKey;
          void atria.links.open(url, { newTab });
        });
        nav.append(link);
      }
      root.replaceChildren(nav);
    };

    render();
    atria.on('settings', render);
  },
};
