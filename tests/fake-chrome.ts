/** The parts of the extension API the plugin layer uses, backed by memory. */
export const stored = new Map<string, unknown>();
export const removedPermissions: unknown[] = [];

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
  permissions: { remove: async (value: unknown) => removedPermissions.push(value) },
};
Object.assign(globalThis, { chrome: fake });
