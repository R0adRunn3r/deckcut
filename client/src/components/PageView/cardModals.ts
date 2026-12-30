/**
 * Loads the chunk with the artwork modal and the card editor: in idle time, or when a pointer reaches a card.
 * Some browsers keep a failed module in their module map and never fetch it again, so a retry
 * adds a query to the module's address.
 */
import type { ComponentType } from "react";

export interface CardModals {
    ArtworkModal: ComponentType;
    CardEditorModalWrapper: ComponentType;
}

export interface CardModalsLoader {
    /** Loads the chunk once; a failed load can be requested again. */
    loadCardModals(): Promise<CardModals>;
    /** Loads ahead of a click. A failure is silent: opening a card tries again and reports it. */
    preloadCardModals(): void;
    /** null until loaded */
    loadedCardModals(): CardModals | null;
    subscribeCardModals(listener: () => void): () => void;
}

/** The address a failed dynamic import names in its message (Chrome and Firefox do; Safari does not). */
export function failedModuleUrl(error: unknown): string | null {
    const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
    const match = /((?:https?|file):\/\/[^\s'"]+)/.exec(message);
    return match ? match[1] : null;
}

export function retryUrl(url: string, attempt: number): string {
    const u = new URL(url);
    u.searchParams.set("retry", String(attempt));
    return u.href;
}

/**
 * @param importer imports the chunk, or the module at `retryFrom` when given
 * @param timeoutMs an attempt still pending after this counts as failed, but is used if it arrives later
 */
export function createCardModalsLoader(
    importer: (retryFrom: string | null) => Promise<CardModals>,
    timeoutMs = 10_000,
): CardModalsLoader {
    let loaded: CardModals | null = null;
    let pending: Promise<CardModals> | null = null;
    let failedUrl: string | null = null;
    let attempts = 0;
    const listeners = new Set<() => void>();

    const arrive = (m: CardModals): CardModals => {
        if (!loaded) {
            loaded = { ArtworkModal: m.ArtworkModal, CardEditorModalWrapper: m.CardEditorModalWrapper };
            listeners.forEach((l) => l());
        }
        return loaded;
    };

    const loadCardModals = (): Promise<CardModals> => {
        if (loaded) return Promise.resolve(loaded);
        if (pending) return pending;
        attempts++;
        const attempt = importer(failedUrl ? retryUrl(failedUrl, attempts) : null).then(arrive);
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("The card window took too long to load")), timeoutMs);
        });
        pending = Promise.race([attempt, timeout]).then(
            (m) => {
                clearTimeout(timer);
                return m;
            },
            (error: unknown) => {
                clearTimeout(timer);
                failedUrl = failedModuleUrl(error) ?? failedUrl;
                pending = null;
                throw error;
            },
        );
        // A failure after the timeout has already been reported
        attempt.catch(() => undefined);
        return pending;
    };

    return {
        loadCardModals,
        preloadCardModals: () => {
            if (loaded) return;
            loadCardModals().catch(() => { /* asked again on open */ });
        },
        loadedCardModals: () => loaded,
        subscribeCardModals: (listener) => {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
    };
}

const loader = createCardModalsLoader((retryFrom) =>
    retryFrom ? import(/* @vite-ignore */ retryFrom) as Promise<CardModals> : import("./cardModalParts"),
);

export const { loadCardModals, preloadCardModals, loadedCardModals, subscribeCardModals } = loader;

export const cardModalStrings = {
    opening: "Opening the card…",
    failedTitle: "The card window did not load",
    failedBody: "Check your connection, then try again. If a new version of the app is out, reload the page: your cards and settings are kept.",
    failedAgainBody: "It still did not load. Reloading the page usually fixes this; your cards and settings are kept.",
    retry: "Try again",
    retrying: "Trying again…",
    reload: "Reload the page",
    close: "Close",
};
