/**
 * Reports to the page when the browser refuses a write because storage is full.
 * Keep it free of app imports: db.ts and workers import it.
 */
import type { DBCore, DBCoreTransaction, Middleware } from "dexie";

const QUOTA_ERROR_NAMES = new Set(["QuotaExceededError", "NS_ERROR_DOM_QUOTA_REACHED"]);

/** True for the browser's "storage is full" error, also when Dexie wraps it. */
export function isQuotaExceededError(error: unknown): boolean {
    let current: unknown = error;
    for (let depth = 0; current && depth < 4; depth++) {
        if (typeof current !== "object") return false;
        const candidate = current as { name?: unknown; code?: unknown; inner?: unknown };
        if (typeof candidate.name === "string" && QUOTA_ERROR_NAMES.has(candidate.name)) return true;
        // Legacy DOMException code for QUOTA_EXCEEDED_ERR
        if (current instanceof DOMException && candidate.code === 22) return true;
        current = candidate.inner;
    }
    return false;
}

let keepingAsked = false;

/** Asks the browser, once per visit, not to evict the site's storage when space runs low. */
export async function askToKeepStorage(): Promise<void> {
    if (keepingAsked) return;
    keepingAsked = true;
    try {
        if (!(await navigator.storage.persisted())) await navigator.storage.persist();
    } catch {
        // Not supported or not allowed
    }
}

type Listener = () => void;
const listeners = new Set<Listener>();

// Workers write to the same database, but only the page can show a message
const CHANNEL_NAME = "deckcut-storage";
const STORAGE_FULL = "storage-full";
let channel: BroadcastChannel | null | undefined;

function notifyListeners(): void {
    for (const listener of listeners) {
        try {
            listener();
        } catch (error) {
            console.error("[Storage] Listener failed:", error);
        }
    }
}

function getChannel(): BroadcastChannel | null {
    if (channel !== undefined) return channel;
    channel = null;
    try {
        if (typeof BroadcastChannel !== "undefined") {
            const created = new BroadcastChannel(CHANNEL_NAME);
            created.onmessage = (event: MessageEvent) => {
                if (event.data === STORAGE_FULL) notifyListeners();
            };
            // Without this, the channel keeps the Node process of the tests alive
            (created as unknown as { unref?: () => void }).unref?.();
            channel = created;
        }
    } catch {
        channel = null;
    }
    return channel;
}

/** Returns the unsubscribe function. */
export function onStorageFull(listener: Listener): () => void {
    listeners.add(listener);
    getChannel();
    return () => listeners.delete(listener);
}

/** Notifies the listeners here and, from a worker, those of the page. */
export function reportStorageFull(): void {
    notifyListeners();
    try {
        getChannel()?.postMessage(STORAGE_FULL);
    } catch {
        // Channel closed
    }
}

/** Reports the error if it is a quota error; returns whether it was. */
export function noteStorageError(error: unknown): boolean {
    if (!isQuotaExceededError(error)) return false;
    reportStorageFull();
    return true;
}

function watchTransaction(tx: DBCoreTransaction): void {
    // In the IndexedDB core the transaction is the IDBTransaction itself
    const target = tx as Partial<IDBTransaction>;
    if (typeof target.addEventListener !== "function") return;
    let reported = false;
    const check = (error: unknown) => {
        if (!reported && isQuotaExceededError(error)) {
            reported = true;
            reportStorageFull();
        }
    };
    target.addEventListener("abort", () => check(target.error));
    target.addEventListener("error", (event: Event) => check((event.target as IDBRequest | null)?.error));
}

/** Dexie middleware that reports quota errors from any read-write transaction. */
export const storageFullMiddleware: Middleware<DBCore> = {
    stack: "dbcore",
    name: "storageFull",
    create: (down) => ({
        ...down,
        transaction(stores, mode, options) {
            const tx = down.transaction(stores, mode, options);
            if (mode === "readwrite") watchTransaction(tx);
            return tx;
        },
    }),
};
