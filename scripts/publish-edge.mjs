// Uploads a new version of Atria to Microsoft Edge Add-ons and submits it for certification. The
// add-on itself must already exist there: the API cannot create one.
//   node scripts/publish-edge.mjs <package.zip>
// Reads the API key from EDGE_CLIENT_ID and EDGE_API_KEY (Partner Center, Microsoft Edge, Publish API)
// and the add-on from EDGE_PRODUCT_ID.
// API (v1.1): https://learn.microsoft.com/en-us/microsoft-edge/extensions/update/api/using-addons-api
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

const NOTES = `No account is needed. Open a new tab. The settings button is at the bottom right, and the included plugins are under Plugins.

Build (Linux, Node.js 24, npm 11): npm ci && npm run build:store. The result is in dist/chromium-store. Source: https://github.com/Panahifarah/atria

The included plugins are built into sandbox.js from plugins/<name>/main.js in the source. Each one runs in its own sandboxed iframe. Only Weather reaches a site: it asks for the optional host permissions api.open-meteo.com and geocoding-api.open-meteo.com when it is added, and the page's connect-src allows those two hosts and nothing else. No code is loaded from outside the package.`;

const {
  EDGE_CLIENT_ID: client,
  EDGE_API_KEY: key,
  EDGE_PRODUCT_ID: product,
  EDGE_URL: server = 'https://api.addons.microsoftedge.microsoft.com',
  EDGE_POLL_MS: pollMs = '5000',
} = process.env;
const [packagePath] = process.argv.slice(2);
if (!client || !key || !product)
  throw new Error('Set EDGE_CLIENT_ID, EDGE_API_KEY and EDGE_PRODUCT_ID.');
if (!packagePath) throw new Error('Pass the package.');

const base = `${server}/v1/products/${product}/submissions`;
const auth = { authorization: `ApiKey ${key}`, 'x-clientid': client };

/** Starts an operation and returns where its state can be read. */
async function start(/** @type {string} */ url, /** @type {RequestInit} */ options) {
  const response = await fetch(url, {
    ...options,
    headers: { ...auth, ...options.headers },
    signal: AbortSignal.timeout(300_000),
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`${url} answered ${response.status}: ${body.slice(0, 2000)}`);
  // The reference shows the bare operation id; an address ending in it works the same.
  const operation = response.headers.get('location')?.split('/').filter(Boolean).pop();
  if (!operation) throw new Error(`${url} answered ${response.status} without an operation id.`);
  return `${url}/operations/${operation}`;
}

/** Waits for an operation to finish and returns what it reported. @returns {Promise<any>} */
async function finish(/** @type {string} */ url) {
  for (let tries = 0; ; tries++) {
    const response = await fetch(url, { headers: auth, signal: AbortSignal.timeout(60_000) });
    const body = await response.text();
    if (!response.ok) throw new Error(`${url} answered ${response.status}: ${body.slice(0, 2000)}`);
    const result = JSON.parse(body);
    if (result.status !== 'InProgress') return result;
    if (tries === 120) throw new Error('Microsoft did not finish in time.');
    await sleep(Number(pollMs));
  }
}

/** @param {any} result */
const describe = (result) =>
  [
    result.errorCode,
    result.message,
    ...(result.errors ?? []).map((/** @type {any} */ each) => each.message ?? JSON.stringify(each)),
  ]
    .filter(Boolean)
    .join(': ');

const { version } = JSON.parse(await readFile('package.json', 'utf8'));

const uploaded = await finish(
  await start(`${base}/draft/package`, {
    method: 'POST',
    headers: { 'content-type': 'application/zip' },
    body: await readFile(packagePath),
  }),
);
if (uploaded.status !== 'Succeeded') {
  throw new Error(
    `Microsoft did not accept the package: ${describe(uploaded) || JSON.stringify(uploaded)}`,
  );
}

const submitted = await finish(
  await start(base, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: NOTES }),
);
if (submitted.status === 'Succeeded') {
  console.log(
    `Submitted ${version}. Follow its certification at https://partner.microsoft.com/dashboard/microsoftedge/overview`,
  );
} else if (submitted.errorCode === 'InProgressSubmission') {
  // A rerun after a submission that went through finds it still in review.
  throw new Error(
    `A submission is already in certification. If it is ${version}, nothing more is needed: ${describe(submitted)}`,
  );
} else {
  throw new Error(
    `Microsoft did not take the submission: ${describe(submitted) || JSON.stringify(submitted)}`,
  );
}
