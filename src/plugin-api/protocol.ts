import type { AtriaEvents, PluginText, PluginTheme, SettingValues } from './types.ts';

/** Messages between the page and a plugin frame. Internal: plugins use the API in types.ts. */

export interface InitMessage {
  type: 'atria:init';
  plugin: { id: string; name: string; version: string };
  code: string;
  theme: PluginTheme;
  settings: SettingValues;
  /** See `Locale` in core/i18n.ts. */
  locale: { language: string; format: string; direction: 'ltr' | 'rtl' };
  /** The manifest's texts in English, and the translations in `locale.language` that it has. */
  texts: { english: Record<string, PluginText>; translated: Record<string, PluginText> };
  /** The name of the widget's size, or null if it offers none. */
  size: string | null;
  /** Whether the widget's compact view is on. */
  compact: boolean;
}

export type HostMessage =
  | { type: 'response'; id: number; ok: true; result: unknown }
  | { type: 'response'; id: number; ok: false; error: string }
  | {
      [K in keyof AtriaEvents]: { type: 'event'; name: K; data: AtriaEvents[K] };
    }[keyof AtriaEvents]
  /** Whether to report where the mouse is, with `move` messages. */
  | { type: 'follow'; pointer: boolean }
  | { type: 'deactivate' };

export type PluginMessage =
  | { type: 'request'; id: number; method: string; params: unknown[] }
  | { type: 'ready' }
  | { type: 'widget' }
  | { type: 'resize'; height: number }
  /** The pointer moved over the frame at this time, which the page around it cannot tell. */
  | { type: 'pointer'; at: number }
  /** Where the mouse is in the frame's own window, or null when it left that window. */
  | { type: 'move'; point: { x: number; y: number } | null; at: number }
  /** Whether the focus is in the frame, which the page cannot always tell. */
  | { type: 'focus'; inside: boolean }
  | { type: 'error'; message: string }
  | { type: 'deactivated' };
