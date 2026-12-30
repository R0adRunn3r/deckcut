/** True on the Vite dev server, except in tests. */
export const DEBUG = import.meta.env.DEV && import.meta.env.MODE !== 'test';

/**
 * Logs in development only. Bound rather than wrapped, so the console shows the caller's line;
 * the object's toString gives each call its own timestamp.
 */
export const debugLog: (...args: unknown[]) => void = DEBUG
    ? console.log.bind(console, "%s", { toString: () => new Date().toISOString() })
    : () => { };