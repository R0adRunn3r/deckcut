import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { db } from "@/db";
import {
    CACHE_CATEGORIES,
    clearCacheCategory,
    formatBytes,
    getStorageEstimate,
    measureCacheSizes,
} from "./storageUsage";

const blob = (bytes: number) => new Blob([new Uint8Array(bytes)]);

async function clearAll() {
    await Promise.all(db.tables.map((t) => t.clear()));
}

/** Something in every table: caches and the data that must survive clearing them. */
async function fillEverything() {
    await db.imageCache.put({ url: "https://img/1", blob: blob(1000), cachedAt: 1, size: 1000 });
    await db.effectCache.put({ key: "e1", blob: blob(500), size: 500, cachedAt: 1 });
    await db.scryfallCache.put({ key: "GET /cards/named", data: { name: "Sol Ring" }, cachedAt: 1, expiresAt: 2 });
    await db.scryfallSetsCache.put({ key: "sets", sets: [{ code: "lea" }], cachedAt: 1, dataHash: "h" });
    await db.cardMetadataCache.put({ id: "m1", name: "Sol Ring", set: "", number: "", data: {}, cachedAt: 1, size: 200 });
    await db.mpcSearchCache.put({ query: "sol ring", cardType: "CARD", cards: [{ id: "x" }], cachedAt: 1 });
    // Of a game this version does not have: counted, and cleared, all the same
    await db.catalogues.put({ game: "a-game", copy: { id: "1-x", shape: 1, version: "1", parts: 1, records: 1, bytes: 3000, fetchedAt: 1 } });
    await db.catalogues.put({ game: "no-copy", refused: { reason: "network", since: 1, last: 1 } });
    await db.catalogueParts.put({ game: "a-game", copy: "1-x", part: 0, records: [{ id: 1 }] });

    await db.projects.put({ id: "p1", name: "My Project", createdAt: 1, lastOpenedAt: 1, cardCount: 1, settings: {} });
    await db.cards.put({ uuid: "c1", name: "Sol Ring", order: 1, isUserUpload: false, projectId: "p1", imageId: "img-1" });
    await db.images.put({ id: "img-1", refCount: 1, displayBlob: blob(10) });
    await db.user_images.put({ hash: "h1", data: blob(10), type: "image/png", createdAt: 1 });
    await db.cardbacks.put({ id: "cardback_1" });
    await db.settings.put({ id: "s1", value: true });
    await db.userPreferences.put({ id: "default", settings: {}, favoriteCardbacks: [] });
}

async function projectDataCounts() {
    return {
        projects: await db.projects.count(),
        cards: await db.cards.count(),
        images: await db.images.count(),
        uploads: await db.user_images.count(),
        cardbacks: await db.cardbacks.count(),
        settings: await db.settings.count(),
        preferences: await db.userPreferences.count(),
    };
}

const KEPT = { projects: 1, cards: 1, images: 1, uploads: 1, cardbacks: 1, settings: 1, preferences: 1 };

describe("storage usage", () => {
    beforeEach(async () => {
        await clearAll();
        await fillEverything();
    });

    afterEach(async () => {
        await clearAll();
    });

    it("measures each cache category", async () => {
        const sizes = await measureCacheSizes();

        expect(sizes.images).toBe(1500);
        const scryfall = "GET /cards/named".length + JSON.stringify({ name: "Sol Ring" }).length
            + JSON.stringify([{ code: "lea" }]).length + 200 + 3000;
        expect(sizes.scryfall).toBe(scryfall);
        expect(sizes.mpc).toBe("sol ring".length + JSON.stringify([{ id: "x" }]).length);
    });

    it("measures empty caches as zero", async () => {
        await clearAll();
        expect(await measureCacheSizes()).toEqual({ images: 0, scryfall: 0, mpc: 0 });
    });

    it.each(CACHE_CATEGORIES.map((c) => c.id))("clears %s without touching projects, cards, uploads or settings", async (id) => {
        await clearCacheCategory(id);

        const sizes = await measureCacheSizes();
        expect(sizes[id]).toBe(0);
        // The other caches are left alone
        for (const other of CACHE_CATEGORIES.filter((c) => c.id !== id)) {
            expect(sizes[other.id]).toBeGreaterThan(0);
        }
        expect(await projectDataCounts()).toEqual(KEPT);
    });

    it("clearing images empties both downloaded and processed images", async () => {
        await clearCacheCategory("images");
        expect(await db.imageCache.count()).toBe(0);
        expect(await db.effectCache.count()).toBe(0);
    });

    it("clearing Scryfall data empties responses, sets and card metadata", async () => {
        await clearCacheCategory("scryfall");
        expect(await db.scryfallCache.count()).toBe(0);
        expect(await db.scryfallSetsCache.count()).toBe(0);
        expect(await db.cardMetadataCache.count()).toBe(0);
        expect(await db.catalogues.count()).toBe(0);
        expect(await db.catalogueParts.count()).toBe(0);
    });
});

describe("getStorageEstimate", () => {
    const original = Object.getOwnPropertyDescriptor(navigator, "storage");

    afterEach(() => {
        if (original) Object.defineProperty(navigator, "storage", original);
        else delete (navigator as unknown as { storage?: unknown }).storage;
    });

    it("returns what the Storage API reports", async () => {
        Object.defineProperty(navigator, "storage", {
            configurable: true,
            value: { estimate: vi.fn().mockResolvedValue({ usage: 1234, quota: 99999 }) },
        });
        expect(await getStorageEstimate()).toEqual({ usage: 1234, quota: 99999 });
    });

    it("returns null where the Storage API is missing or fails", async () => {
        Object.defineProperty(navigator, "storage", { configurable: true, value: undefined });
        expect(await getStorageEstimate()).toBeNull();

        Object.defineProperty(navigator, "storage", {
            configurable: true,
            value: { estimate: vi.fn().mockRejectedValue(new Error("nope")) },
        });
        expect(await getStorageEstimate()).toBeNull();
    });
});

describe("formatBytes", () => {
    it.each([
        [0, "0 B"],
        [-5, "0 B"],
        [Number.NaN, "0 B"],
        [512, "512 B"],
        [1024, "1 KB"],
        [4300, "4.2 KB"],
        [38 * 1024 * 1024, "38 MB"],
        [12.5 * 1024 * 1024, "12.5 MB"],
        [250 * 1024 * 1024, "250 MB"],
        [1.25 * 1024 ** 3, "1.25 GB"],
        [1.2 * 1024 ** 3, "1.2 GB"],
        [2 * 1024 ** 3, "2 GB"],
    ])("formats %d bytes as %s", (bytes, text) => {
        expect(formatBytes(bytes)).toBe(text);
    });
});
