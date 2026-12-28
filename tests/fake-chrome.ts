/** The parts of the extension API the plugin layer uses, backed by memory. */
export const stored = new Map<string, unknown>();
export const removedPermissions: unknown[] = [];
/** Set to act as Firefox, which asks about these kinds of data, and as what the user answered. */
export const consent = { declared: [] as string[], allowed: false, asked: [] as unknown[] };

const fake = {
  storage: {
    local: {
      get: async (key: string | null) =>
        structuredClone(
          key === null
            ? Object.fromEntries(stored)
            : stored.has(key)
              ? { [key]: stored.get(key) }
              : {},
        ),
      set: async (items: object) => {
        for (const [key, value] of Object.entries(items)) stored.set(key, structuredClone(value));
      },
      remove: async (keys: string[]) => keys.forEach((key) => stored.delete(key)),
    },
    onChanged: { addListener: () => {}, removeListener: () => {} },
  },
  permissions: {
    remove: async (value: unknown) => removedPermissions.push(value),
    request: async (value: unknown) => {
      consent.asked.push(value);
      return consent.allowed;
    },
    contains: async () => consent.allowed,
    onAdded: { addListener: () => {} },
    onRemoved: { addListener: () => {} },
  },
  runtime: {
    getManifest: () => ({
      version: '0.4.0',
      ...(consent.declared.length && {
        browser_specific_settings: {
          gecko: { data_collection_permissions: { optional: consent.declared } },
        },
      }),
    }),
  },
};
Object.assign(globalThis, { chrome: fake });
