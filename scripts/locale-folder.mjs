/** Chrome expects locale folder names with underscores, such as zh_Hans_CN. */
/**
 * @param {string} file
 * @returns {string}
 */
export function localeFolder(file) {
  return file.replace('.json', '').replaceAll('-', '_');
}
