import type { AtriaEvents, PluginTheme, SettingValues } from './types.ts';

/** Messages between the page and a plugin frame. Internal: plugins use the API in types.ts. */

export interface InitMessage {
  type: 'atria:init';
  plugin: { id: string; name: string; version: string };
  code: string;
  theme: PluginTheme;
  settings: SettingValues;
  /** See `Locale` in core/i18n.ts. */
  locale: { language: string; format: string; direction: 'ltr' | 'rtl' };
  /** The name of the widget's size, or null if it offers none. */
  size: string | null;
  /** The resolved `--atria-font` stack from the page. */
  font?: string;
}

export type HostMessage =
  | { type: 'response'; id: number; ok: true; result: unknown }
  | { type: 'response'; id: number; ok: false; error: string }
  | {
      [K in keyof AtriaEvents]: { type: 'event'; name: K; data: AtriaEvents[K] };
    }[keyof AtriaEvents]
  | { type: 'font'; value: string }
  | { type: 'deactivate' };

export type PluginMessage =
  | { type: 'request'; id: number; method: string; params: unknown[] }
  | { type: 'ready' }
  | { type: 'widget' }
  | { type: 'resize'; height: number }
  /** The pointer moved over the frame at this time, which the page around it cannot tell. */
  | { type: 'pointer'; at: number }
  /** Whether the focus is in the frame, which the page cannot always tell. */
  | { type: 'focus'; inside: boolean }
  | { type: 'error'; message: string }
  | { type: 'deactivated' };
