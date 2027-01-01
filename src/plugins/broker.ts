import { openUrl } from '../core/navigate.ts';
import { KEYS, read, write } from '../core/storage.ts';
import { dataSize, STORAGE_LIMIT } from '../core/usage.ts';
import type { Bookmark, NetworkResponse, Permission, SentData } from '../plugin-api/types.ts';
import { recordRequest } from './activity.ts';
import { maySend, type Grant } from './permissions.ts';
import { listInstalled } from './registry.ts';
import { setSky } from './sky.ts';

/**
 * The only way out of a plugin's sandbox. Every request arrives here from untrusted code, so the
 * method, its permission and its arguments are all checked before anything happens.
 */
export interface Caller {
  id: string;
  granted: Grant;
  /** The personal data its manifest says it sends. */
  sends?: SentData[] | undefined;
}

type Method = (caller: Caller, params: unknown[]) => Promise<unknown>;

const RESPONSE_LIMIT = 5 * 1024 * 1024;
export const STORAGE_KEY = /^[A-Za-z0-9][\w.:-]{0,127}$/;

const METHODS = new Map<string, { permission?: Permission; run: Method }>([
  ['storage.get', { run: storageGet }],
  ['storage.set', { run: storageSet }],
  ['storage.remove', { run: storageRemove }],
  ['storage.keys', { run: async ({ id }) => Object.keys(await readData(id)) }],
  ['network.fetch', { permission: 'network', run: networkFetch }],
  ['bookmarks.list', { permission: 'bookmarks', run: listBookmarks }],
  [
    'sky.set',
    {
      run: async ({ id }, [condition, moving, intensity]) =>
        setSky(id, condition, moving, intensity),
    },
  ],
  ['links.open', { permission: 'links', run: openLink }],
]);

export async function handleRequest(
  caller: Caller,
  method: unknown,
  params: unknown,
): Promise<unknown> {
  const entry = METHODS.get(String(method));
  if (!entry || !Array.isArray(params)) throw new Error(`Unknown method ${String(method)}.`);
  if (entry.permission && !caller.granted.permissions.includes(entry.permission)) {
    throw new Error(`This needs the "${entry.permission}" permission in plugin.json.`);
  }
  return entry.run(caller, params);
}

type Data = Record<string, unknown>;
const asData = (value: unknown) => (value ?? {}) as Data;
const readData = async (id: string) => asData(await read(KEYS.pluginData(id)));

function storageKey(value: unknown): string {
  if (typeof value === 'string' && STORAGE_KEY.test(value)) return value;
  throw new Error(
    'Storage keys are 1 to 128 letters, digits, dots, colons, hyphens or underscores.',
  );
}

async function storageGet({ id }: Caller, [rawKey]: unknown[]) {
  const key = storageKey(rawKey);
  const data = await readData(id);
  return Object.hasOwn(data, key) ? data[key] : undefined;
}

/**
 * Writes under the same lock uninstall holds, and only while the plugin is still installed.
 * A plugin's last save while it stops can therefore not bring its deleted data back.
 */
async function updateInstalledData<T>(id: string, change: (current: unknown) => T): Promise<T> {
  return navigator.locks.request(`atria:${KEYS.pluginData(id)}`, async () => {
    const installed = await listInstalled();
    if (!installed.some((plugin) => plugin.id === id)) {
      throw new Error('This plugin is no longer installed.');
    }
    const next = change(await read(KEYS.pluginData(id)));
    await write(KEYS.pluginData(id), next);
    return next;
  });
}

async function storageSet({ id }: Caller, [rawKey, value]: unknown[]) {
  const key = storageKey(rawKey);
  const json = JSON.stringify(value);
  if (json === undefined) throw new Error('Only JSON values can be stored.');
  await updateInstalledData(id, (current) => {
    const next = { ...asData(current), [key]: JSON.parse(json) as unknown };
    if (dataSize(next) > STORAGE_LIMIT) {
      throw new Error('This plugin has used its 1 MB of storage.');
    }
    return next;
  });
}

async function storageRemove({ id }: Caller, [rawKey]: unknown[]) {
  const key = storageKey(rawKey);
  await updateInstalledData(id, (current) => {
    const { [key]: _removed, ...rest } = asData(current);
    return rest;
  });
}

/** `https://*.example.com` covers subdomains only, not example.com itself. */
export function isAllowedUrl(url: URL, hosts: string[]): boolean {
  return hosts.some((host) => {
    if (!host.startsWith('https://*.')) return url.origin === host;
    return url.protocol === 'https:' && !url.port && url.hostname.endsWith(host.slice(9));
  });
}

async function networkFetch(caller: Caller, [address, request]: unknown[]) {
  const url = URL.parse(String(address));
  const { hosts } = caller.granted;
  if (!url || !isAllowedUrl(url, hosts)) {
    if (url) recordRequest(caller.id, url, 'refused');
    throw new Error(`${url?.origin ?? 'This address'} is not listed under "hosts" in plugin.json.`);
  }
  if (!(await maySend(caller.sends))) {
    throw new Error('The browser no longer allows this plugin to send its data.');
  }
  const { method, headers, body } = (request ?? {}) as Record<string, unknown>;
  recordRequest(caller.id, url, 'sent');
  const response = await fetch(url, {
    method: typeof method === 'string' ? method : 'GET',
    headers: headers as Record<string, string> | undefined,
    body: typeof body === 'string' ? body : undefined,
    // Plugins never act as the signed-in user.
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!isAllowedUrl(new URL(response.url), hosts)) {
    // The browser followed the redirect, so that site was reached; only its answer is withheld.
    recordRequest(caller.id, new URL(response.url), 'refused');
    void response.body?.cancel();
    throw new Error(
      `The request was redirected to ${new URL(response.url).origin}, which is not allowed.`,
    );
  }
  return {
    ok: response.ok,
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: await readText(response, RESPONSE_LIMIT),
  } satisfies NetworkResponse;
}

/**
 * The body as UTF-8 text. Reading stops as soon as it passes the limit, so a server can never make
 * the page hold more than that, whatever it sends or claims to send.
 */
async function readText(response: Response, limit: number): Promise<string> {
  const tooLarge = new Error(`The response is larger than ${limit / 1024 / 1024} MB.`);
  const reader = response.body?.getReader();
  if (!reader) return '';
  if (Number(response.headers.get('content-length')) > limit) {
    await reader.cancel();
    throw tooLarge;
  }
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  for (let size = 0; ;) {
    const { done, value } = await reader.read();
    if (done) return new Blob(chunks).text();
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw tooLarge;
    }
    chunks.push(value);
  }
}

/** The bookmarks directly on the bookmarks bar, which is where people keep the ones they use. */
async function listBookmarks(): Promise<Bookmark[]> {
  const [root] = await chrome.bookmarks.getTree();
  const folders = root?.children ?? [];
  const bar =
    folders.find((node) => node.id === 'toolbar_____' || node.folderType === 'bookmarks-bar') ??
    folders[0];
  return (bar?.children ?? [])
    .filter((node) => node.url && /^https?:/.test(node.url))
    .map((node) => ({ title: node.title, url: node.url! }));
}

/** How long a request to open a link waits for the click that asked for it, in milliseconds. */
export const ACTIVATION_WAIT = 300;

/**
 * Whether the page has a recent click or key press, waiting a moment for one. A click in a plugin's
 * frame reaches this page through the browser, and the plugin's message can get here first.
 */
export async function hasActivation(
  isActive = () => navigator.userActivation.isActive,
  wait = ACTIVATION_WAIT,
): Promise<boolean> {
  const until = performance.now() + wait;
  while (!isActive()) {
    if (performance.now() >= until) return false;
    await new Promise((done) => setTimeout(done, 10));
  }
  return true;
}

async function openLink(_caller: Caller, [address, options]: unknown[]) {
  const url = URL.parse(String(address));
  if (url?.protocol !== 'https:' && url?.protocol !== 'http:') {
    throw new Error('Only http and https links can be opened.');
  }
  // A click inside the plugin's frame also counts as activation for this page.
  if (!(await hasActivation())) {
    throw new Error('Links can only be opened in response to a click or key press.');
  }
  await openUrl(url.href, (options as { newTab?: unknown } | undefined)?.newTab === true);
}
