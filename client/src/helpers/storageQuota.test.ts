import { describe, it, expect, vi } from "vitest";
import type { DBCore, DBCoreTransaction } from "dexie";
import { askToKeepStorage, isQuotaExceededError, noteStorageError, onStorageFull, storageFullMiddleware } from "./storageQuota";

const quotaError = () => new DOMException("The quota has been exceeded.", "QuotaExceededError");

describe("asking the browser to keep the storage", () => {
    it("asks once, whatever it answers", async () => {
        const persist = vi.fn().mockResolvedValue(false);
        Object.defineProperty(navigator, "storage", { configurable: true, value: { persisted: async () => false, persist } });
        await askToKeepStorage();
        await askToKeepStorage();
        expect(persist).toHaveBeenCalledTimes(1);
        delete (navigator as { storage?: unknown }).storage;
    });
});

describe("isQuotaExceededError", () => {
    it("recognises the browser's quota error, also wrapped by Dexie", () => {
        expect(isQuotaExceededError(quotaError())).toBe(true);
        expect(isQuotaExceededError({ name: "NS_ERROR_DOM_QUOTA_REACHED" })).toBe(true);
        expect(isQuotaExceededError({ name: "AbortError", inner: quotaError() })).toBe(true);
        expect(isQuotaExceededError({ name: "QuotaExceededError", message: "Dexie wrapper" })).toBe(true);
    });

    it("ignores other errors", () => {
        expect(isQuotaExceededError(new Error("boom"))).toBe(false);
        expect(isQuotaExceededError(new DOMException("closed", "InvalidStateError"))).toBe(false);
        expect(isQuotaExceededError(undefined)).toBe(false);
        expect(isQuotaExceededError("QuotaExceededError")).toBe(false);
    });
});

describe("storage full reporting", () => {
    it("tells listeners about quota errors only", () => {
        const listener = vi.fn();
        const stop = onStorageFull(listener);

        expect(noteStorageError(new Error("other"))).toBe(false);
        expect(listener).not.toHaveBeenCalled();
        expect(noteStorageError(quotaError())).toBe(true);
        expect(listener).toHaveBeenCalledTimes(1);

        stop();
        noteStorageError(quotaError());
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it("watches read-write transactions for a quota abort, once per transaction", () => {
        const listener = vi.fn();
        const stop = onStorageFull(listener);
        const transactions: Array<EventTarget & { error: unknown }> = [];
        const down = {
            stack: "dbcore",
            transaction: () => {
                const tx = Object.assign(new EventTarget(), { error: null as unknown, abort: () => { } });
                transactions.push(tx);
                return tx as unknown as DBCoreTransaction;
            },
        } as unknown as DBCore;
        const core = storageFullMiddleware.create(down) as DBCore;

        core.transaction(["cards"], "readonly");
        core.transaction(["cards"], "readwrite");
        const [readOnly, readWrite] = transactions;

        readOnly.error = quotaError();
        readOnly.dispatchEvent(new Event("abort"));
        expect(listener).not.toHaveBeenCalled();

        readWrite.error = quotaError();
        readWrite.dispatchEvent(new Event("abort"));
        readWrite.dispatchEvent(new Event("abort"));
        expect(listener).toHaveBeenCalledTimes(1);

        stop();
    });

    it("hears reports from workers, which use their own copy of this module", async () => {
        const listener = vi.fn();
        const stop = onStorageFull(listener);
        // What reportStorageFull() posts from inside a worker
        const worker = new BroadcastChannel("deckcut-storage");

        worker.postMessage("storage-full");
        worker.postMessage("something else");

        await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
        worker.close();
        stop();
    });
});
