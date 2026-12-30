/**
 * Detects lazy-loaded parts of the app that fail to load: a new version was published since the page
 * was opened, so the old files are gone, or there is no connection.
 */
import { create } from "zustand";

/** The error messages of Chrome, Firefox and Safari, and of Vite's CSS preload */
const NOT_LOADED = /dynamically imported module|importing a module script failed|unable to preload css/i;

/** For a worker's file, whose load failure has no error message */
export class MissingPartError extends Error {
    constructor() {
        super("A part of the app could not be loaded");
        this.name = "MissingPartError";
    }
}

export function isMissingPart(error: unknown): boolean {
    return error instanceof MissingPartError || NOT_LOADED.test(error instanceof Error ? error.message : String(error));
}

/** An error in a worker's code has a message; a failure to load its file has none. */
export function workerDidNotLoad(event: Event): boolean {
    return !(event as Partial<ErrorEvent>).message;
}

export const useMissingPartStore = create<{ shown: boolean; show: () => void; close: () => void }>((set) => ({
    shown: false,
    show: () => set({ shown: true }),
    close: () => set({ shown: false }),
}));

/** Shows the notice if the error is a part that did not load; returns whether it was. */
export function tellIfPartMissing(error: unknown): boolean {
    if (!isMissingPart(error)) return false;
    useMissingPartStore.getState().show();
    return true;
}

export const missingPartStrings = {
    title: "A part of the app did not load",
    body: "A new version of the app may be out, or the connection is down. Once you are connected, reload the page: your cards and settings are kept.",
    reload: "Reload the page",
    close: "Close",
};
