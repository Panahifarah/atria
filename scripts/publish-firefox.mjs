// Submits a new version of Atria to addons.mozilla.org. The add-on itself must already exist there.
//   node scripts/publish-firefox.mjs <package.zip> <source.zip>
// Reads the API key from AMO_JWT_ISSUER and AMO_JWT_SECRET.
// API: https://mozilla.github.io/addons-server/topics/api/addons.html
import { createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const ADDON = 'atria@panahifarah.github.io';
const NOTES = `No account is needed. Open a new tab. The settings button is at the bottom right, and the included plugins are under Plugins.

Build (Linux, Node.js 24, npm 11): npm ci && npm run build:store. The result is in dist/firefox-store.

The included plugins are built into sandbox.js from plugins/<name>/main.js in the source. Each one runs in its own sandboxed iframe without network access. No code is loaded from outside the package.

Only Weather reaches a site. When it is added, it asks for the hosts api.open-meteo.com and geocoding-api.open-meteo.com and for the optional data permission locationInfo in one permissions.request, because it sends the city the user types and its coordinates to Open-Meteo. If the user declines, it is not added. If they take the consent back in about:addons, it stops, and nothing is sent. Nothing is sent to the developer.`;

const {
  AMO_JWT_ISSUER: issuer,
  AMO_JWT_SECRET: secret,
  AMO_URL: server = 'https://addons.mozilla.org',
  AMO_POLL_MS: pollMs = '5000',
} = process.env;
const [packagePath, sourcePath] = process.argv.slice(2);
if (!issuer || !secret) throw new Error('Set AMO_JWT_ISSUER and AMO_JWT_SECRET.');
if (!packagePath || !sourcePath) throw new Error('Pass the package and the source archive.');

/** Every request gets its own short-lived token. */
function token() {
  const encode = (/** @type {object} */ part) =>
    Buffer.from(JSON.stringify(part)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: issuer, jti: randomUUID(), iat: now, exp: now + 120 };
  const content = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}`;
  const signature = createHmac('sha256', /** @type {string} */ (secret)).update(content);
  return `${content}.${signature.digest('base64url')}`;
}

/** @param {string} path @param {RequestInit} [options] */
const request = (path, options = {}) =>
  fetch(`${server}/api/v5/addons/${path}`, {
    ...options,
    headers: { ...options.headers, authorization: `JWT ${token()}` },
    signal: AbortSignal.timeout(120_000),
  });

/** @param {string} path @param {RequestInit} [options] @returns {Promise<any>} */
async function call(path, options) {
  const response = await request(path, options);
  const body = await response.text();
  if (!response.ok) throw new Error(`${path} answered ${response.status}: ${body.slice(0, 2000)}`);
  return JSON.parse(body);
}

/** @param {number} id @returns {Promise<any>} */
const saveNotes = (id) =>
  call(`addon/${ADDON}/versions/${id}/`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ approval_notes: NOTES }),
  });

/** @param {Record<string, string>} fields @param {Record<string, string>} files */
async function form(fields, files) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  for (const [name, path] of Object.entries(files)) {
    data.set(name, new Blob([await readFile(path)], { type: 'application/zip' }), basename(path));
  }
  return { method: 'POST', body: data };
}

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const existing = await request(`addon/${ADDON}/versions/v${version}/`);
if (existing.ok) {
  const found = await existing.json().catch(() => null);
  if (!found || typeof found.id !== 'number') {
    throw new Error(`Version ${version} already exists, but no version id was returned.`);
  }
  await saveNotes(found.id);
  console.log(`Version ${version} was already submitted.`);
  process.exit(0);
}
// Anything but "not found" is a problem with the key or the server.
if (existing.status !== 404) {
  throw new Error(`Looking up ${version} answered ${existing.status}: ${await existing.text()}`);
}

let upload = await call('upload/', await form({ channel: 'listed' }, { upload: packagePath }));
for (let tries = 0; !upload.processed; tries++) {
  if (tries === 120) throw new Error('Mozilla did not finish checking the package in time.');
  await sleep(Number(pollMs));
  upload = await call(`upload/${upload.uuid}/`);
}
if (!upload.valid) {
  throw new Error(`Mozilla rejected the package: ${JSON.stringify(upload.validation, null, 2)}`);
}
if (upload.version !== version) {
  throw new Error(`The package is version ${upload.version}, not ${version}.`);
}

const created = await call(
  `addon/${ADDON}/versions/`,
  await form({ upload: upload.uuid }, { source: sourcePath }),
);
await saveNotes(created.id);
console.log(`Submitted ${version}. Follow its review at ${server}/developers/addons`);
