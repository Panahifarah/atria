/**
 * What a bug report or a contributor needs to trace a problem in this tab: its last errors and how
 * long each plugin took to start. All of it is kept in memory only, and goes with the tab.
 *
 * Debug mode also logs to the console, each line starting with `[atria]`. It is on with `?debug`
 * in the page's address, or in every new tab after `localStorage.setItem('atria:debug', '1')` in the
 * page's console. Off, it logs nothing; on or off, it never writes to storage.
 */

export interface Trace {
  /** When it happened, in milliseconds. */
  time: number;
  /** `page` for the page itself, otherwise the id of the plugin. */
  source: string;
  text: string;
}

/** The most errors kept, the oldest going first. */
export const TRACE_LIMIT = 20;
const TEXT_LIMIT = 300;

const traces: Trace[] = [];
const starts = new Map<string, number>();
let on: boolean | undefined;

function readDebugMode(): boolean {
  try {
    return (
      new URLSearchParams(location.search).has('debug') ||
      localStorage.getItem('atria:debug') === '1'
    );
  } catch {
    // Outside a page, as in the unit tests, or with storage turned off.
    return false;
  }
}

/** Whether debug mode is on. Read once, so turning it on or off takes a new tab. */
export const isDebug = (): boolean => (on ??= readDebugMode());

/** Logs to the console in debug mode, and does nothing otherwise. */
export function debug(...values: unknown[]): void {
  if (isDebug()) console.debug('[atria]', ...values);
}

/** Keeps an error for the details of a bug report. */
export function traceError(source: string, text: string, time = Date.now()): void {
  traces.push({ time, source, text: text.slice(0, TEXT_LIMIT) });
  if (traces.length > TRACE_LIMIT) traces.shift();
  debug('error', source, text);
}

/** Keeps how long a plugin took from its frame being made to saying it is ready. */
export function traceStart(id: string, milliseconds: number): void {
  starts.set(id, Math.round(milliseconds));
  debug('started', id, `${Math.round(milliseconds)} ms`);
}

export const traced = (): readonly Trace[] => traces;
export const startTimes = (): ReadonlyMap<string, number> => starts;

const messageOf = (value: unknown) =>
  value instanceof Error ? `${value.name}: ${value.message}` : String(value);

/** Keeps the errors that nothing else caught, from the page and its own scripts. */
export function watchErrors(target: Window = window): void {
  target.addEventListener('error', (event) =>
    traceError('page', messageOf(event.error ?? event.message)),
  );
  target.addEventListener('unhandledrejection', (event) =>
    traceError('page', messageOf(event.reason)),
  );
}
