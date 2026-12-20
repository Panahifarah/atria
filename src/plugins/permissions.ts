import { listNames, t } from '../core/i18n.ts';
import type { Permission, PluginManifest } from '../plugin-api/types.ts';

/** What the user agreed to when they added the plugin. */
export interface Grant {
  permissions: Permission[];
  hosts: string[];
}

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

function browserPermissions(grants: Grant[]): chrome.permissions.Permissions {
  return {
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
  const wanted = browserPermissions([grantFor(manifest)]);
  if (!wanted.permissions?.length && !wanted.origins?.length) return true;
  return chrome.permissions.request(wanted);
}

export const requestDevelopmentAccess = (url: string): Promise<boolean> =>
  chrome.permissions.request({ origins: [`http://${new URL(url).hostname}/*`] });

/** Gives back browser permissions that no remaining plugin uses. */
export async function releaseBrowserPermissions(removed: Grant, remaining: Grant[]): Promise<void> {
  const before = browserPermissions([removed]);
  const after = browserPermissions(remaining);
  const unused = {
    permissions: before.permissions?.filter((item) => !after.permissions?.includes(item)),
    origins: before.origins?.filter((item) => !after.origins?.includes(item)),
  };
  if (unused.permissions?.length || unused.origins?.length) {
    await chrome.permissions.remove(unused as chrome.permissions.Permissions);
  }
}
