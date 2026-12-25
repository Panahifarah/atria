import azb from './azb.json' with { type: 'json' };
import en from './en.json' with { type: 'json' };
import fa from './fa.json' with { type: 'json' };

/** Every language Atria is available in. To add one, see docs/translating.md. */
export const LOCALES = { en, fa, azb };
