/**
 * The boundaries docs/architecture.md promises: `src/core` stands on its own, and no code in `src`
 * depends on a particular plugin, so any plugin can be removed or replaced.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { PERMISSIONS } from '../src/plugin-api/types.ts';

const sources = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });

/** Every module a file imports, as a path from the repository root, with the line it is on. */
function importsOf(path: string): { target: string; line: number }[] {
  const lines = readFileSync(path, 'utf8').split('\n');
  return lines.flatMap((text, index) =>
    [...text.matchAll(/(?:from\s+|import\s*\(\s*|^import\s+)['"](\.{1,2}\/[^'"]+)['"]/g)].map(
      ([, specifier]) => ({
        // Forward slashes on Windows too.
        target: join(dirname(path), specifier!).replaceAll('\\', '/'),
        line: index + 1,
      }),
    ),
  );
}

function forbiddenImports(files: string[], forbidden: string[]): string[] {
  return files.flatMap((path) =>
    importsOf(path)
      .filter(({ target }) =>
        forbidden.some((folder) => !relative(folder, target).startsWith('..')),
      )
      .map(({ target, line }) => `${path}:${line} imports ${target}`),
  );
}

/**
 * Places where code names a plugin: its id as a whole string, or its folder. An id that is also
 * the name of a permission, such as "bookmarks", is only looked for as a folder.
 */
function pluginMentions(files: string[], ids: string[]): string[] {
  return files.flatMap((path) =>
    readFileSync(path, 'utf8')
      .split('\n')
      .flatMap((text, index) =>
        ids
          .filter((id) => {
            const asFolder = new RegExp(`plugins/${id}\\b`).test(text);
            const asString = new RegExp(`(['"\`])${id}\\1`).test(text);
            return asFolder || (asString && !(PERMISSIONS as readonly string[]).includes(id));
          })
          .map((id) => `${path}:${index + 1} names ${id}`),
      ),
  );
}

const pluginIds = readdirSync('plugins', { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? [entry.name] : [],
);

test('core imports nothing from plugins or the interface', () => {
  assert.deepEqual(forbiddenImports(sources('src/core'), ['src/plugins', 'src/ui']), []);
});

test('nothing in src names a particular plugin', () => {
  assert.deepEqual(pluginMentions(sources('src'), pluginIds), []);
});

test('the checks find what they look for', () => {
  const probe = 'tests/fixtures/architecture-probe.txt';
  assert.deepEqual(forbiddenImports([probe], ['tests/plugins', 'tests/ui']), [
    `${probe}:2 imports tests/plugins/runtime.ts`,
    `${probe}:3 imports tests/ui/App.tsx`,
  ]);
  assert.deepEqual(pluginMentions([probe], ['quick-notes', 'bookmarks']), [
    `${probe}:5 names quick-notes`,
    `${probe}:6 names bookmarks`,
  ]);
});
