/** Chrome expects locale folder names with underscores, such as zh_Hans_CN. */
/**
 * @param {string} file
 * @returns {string}
 */
export function localeFolder(file) {
  return file.replace('.json', '').replaceAll('-', '_');
}

/**
 * Languages that Atria has but browsers do not offer for an extension's own texts. The browser
 * would show the description in English anyway, and a store can refuse a folder it does not know.
 */
export const NOT_IN_BROWSERS = new Set(['azb']);
