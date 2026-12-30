import { listNames, t } from '../core/i18n.ts';
import type { Permission, PluginManifest, SentData } from '../plugin-api/types.ts';

/** What the user agreed to when they added the plugin. */
export interface Grant {
  permissions: Permission[];
  hosts: string[];
}

/** What the browser has to allow: the grant, and the personal data that the plugin sends. */
export type Access = Grant & Pick<PluginManifest, 'sends'>;

export const grantFor = ({ permissions, hosts }: PluginManifest): Grant => ({ permissions, hosts });

/** Only the permissions and hosts the current manifest still asks for. */
export const narrowGrant = ({ permissions, hosts }: PluginManifest, granted: Grant): Grant => ({
  permissions: permissions.filter((permission) => granted.permissions.includes(permission)),
  hosts: hosts.filter((host) => granted.hosts.includes(host)),
});

/** False when a newer version asks for more than the user agreed to. */
export function isCovered(manifest: PluginManifest, granted: Grant): boolean {
  return (
    manifest.permissions.every((permission) => granted.permissions.includes(permission)) &&
    manifest.hosts.every((host) => granted.hosts.includes(host))
  );
}

/** Plain sentences for the review screen. */
export function describePermissions({ permissions, hosts }: PluginManifest): string[] {
  return permissions.map((permission) => {
    switch (permission) {
      case 'network':
        return t('permission.network', {
          hosts: listNames(hosts.map((host) => host.replace(/^https?:\/\//, ''))),
        });
      case 'bookmarks':
        return t('permission.bookmarks');
      case 'links':
        return t('permission.links');
    }
  });
}

/** Host match patterns cannot contain a port, so the browser's grant covers all of them. */
const toOrigin = (host: string) => `${host.replace(/:\d+$/, '')}/*`;

/** Firefox's consent to sending personal data, which Chrome's types do not have. */
type BrowserPermissions = chrome.permissions.Permissions & { data_collection?: SentData[] };

/**
 * The kinds of `sends` that this browser asks the user about: those the extension's own manifest
 * declares, which only the build for Firefox does. Not async, as a click handler needs it at once.
 */
function askedAbout(sends: SentData[] = []): SentData[] {
  const { browser_specific_settings: settings } =
    chrome.runtime.getManifest() as chrome.runtime.Manifest & {
      browser_specific_settings?: {
        gecko?: { data_collection_permissions?: { optional?: string[] } };
      };
    };
  const declared = settings?.gecko?.data_collection_permissions?.optional ?? [];
  return sends.filter((item) => declared.includes(item));
}

function browserPermissions(grants: Access[]): BrowserPermissions {
  const data = [...new Set(grants.flatMap(({ sends }) => askedAbout(sends)))];
  return {
    ...(data.length && { data_collection: data }),
    permissions: grants.some((grant) => grant.permissions.includes('bookmarks'))
      ? ['bookmarks']
      : [],
    origins: [...new Set(grants.flatMap((grant) => grant.hosts.map(toOrigin)))],
  };
}

/**
 * Asks the browser for what the plugin needs. Must run directly inside a click handler, before
 * anything is awaited, or the browser refuses to show its prompt.
 */
export async function requestBrowserPermissions(manifest: PluginManifest): Promise<boolean> {
  const wanted = browserPermissions([manifest]);
  if (!wanted.permissions?.length && !wanted.origins?.length && !wanted.data_collection)
    return true;
  return chrome.permissions.request(wanted);
}

/**
 * Whether the user agrees to the plugin sending this data. They can take that back at any time in
 * Firefox's own settings, so it is asked before a plugin starts and before each request.
 */
export async function maySend(sends: SentData[] | undefined): Promise<boolean> {
  const data = askedAbout(sends);
  if (!data.length) return true;
  return chrome.permissions.contains({ data_collection: data } as BrowserPermissions);
}

/** Calls back when the user allows something or takes it back, also in the browser's settings. */
export function onBrowserPermissionsChange(callback: () => void): void {
  chrome.permissions.onAdded.addListener(callback);
  chrome.permissions.onRemoved.addListener(callback);
}

export const requestDevelopmentAccess = (url: string): Promise<boolean> =>
  chrome.permissions.request({ origins: [`http://${new URL(url).hostname}/*`] });

/** Gives back browser permissions that no remaining plugin uses. */
export async function releaseBrowserPermissions(
  removed: Access,
  remaining: Access[],
): Promise<void> {
  const before = browserPermissions([removed]);
  const after = browserPermissions(remaining);
  const data = before.data_collection?.filter((item) => !after.data_collection?.includes(item));
  const unused = {
    ...(data?.length && { data_collection: data }),
    permissions: before.permissions?.filter((item) => !after.permissions?.includes(item)),
    origins: before.origins?.filter((item) => !after.origins?.includes(item)),
  };
  if (unused.permissions?.length || unused.origins?.length || data?.length) {
    await chrome.permissions.remove(unused as chrome.permissions.Permissions);
  }
}
