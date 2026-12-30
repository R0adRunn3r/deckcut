export const DEBUG = process.env.NODE_ENV === 'development';

/** Logs in development only. Use console.error and console.warn for errors and warnings. */
export function debugLog(...args: unknown[]): void {
    if (DEBUG) {
        console.log(...args);
    }
}
