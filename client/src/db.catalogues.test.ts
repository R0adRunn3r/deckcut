/**
 * Version 25 of the database adds the tables of the catalogues that are one
 * download: a database of version 24 opens with every row as it was.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Dexie from "dexie";
import { db } from "./db";

/** The tables as version 24 left them */
const VERSION_24 = {
    cards: "&uuid, imageId, order, name, needsEnrichment, needs_token, linkedFrontId, linkedBackId, projectId",
    images: "&id, refCount, displayDpi, displayBleedWidth, exportDpi, exportBleedWidth",
    cardbacks: "&id",
    settings: "&id",
    imageCache: "&url, cachedAt",
    cardMetadataCache: "id, name, set, number, cachedAt",
    effectCache: "&key, cachedAt",
    mpcSearchCache: "&[query+cardType], cachedAt",
    projects: "&id, shareId, lastOpenedAt",
    userPreferences: "&id",
    user_images: "&hash, displayName, isFavorite, createdAt",
    scryfallSetsCache: "&key, cachedAt",
    scryfallCache: "&key, expiresAt",
    printerProfiles: "&id, name, updatedAt",
};

/** Rows with what older versions wrote: fields that are missing, null, or no longer written */
const ROWS: Record<keyof typeof VERSION_24, object[]> = {
    cards: [
        { uuid: "c1", name: "Sol Ring", order: 10, isUserUpload: false, projectId: "p1", imageId: "https://cards.scryfall.io/x.png", set: "lea", number: "1" },
        { uuid: "c2", name: "Mine", order: 20, isUserUpload: true, projectId: "p1", imageId: null, needsEnrichment: false, linkedFrontId: "c1" },
    ],
    images: [{ id: "https://cards.scryfall.io/x.png", refCount: 1, displayDpi: 300, prints: [{ set: "lea" }] }],
    cardbacks: [{ id: "cardback_1", displayName: "Back" }],
    settings: [{ id: "proxxied:layout-settings:v1", value: { exportMode: "duplex" } }],
    imageCache: [{ url: "https://cards.scryfall.io/x.png", cachedAt: 1, size: 3 }],
    cardMetadataCache: [{ id: "m1", name: "Sol Ring", set: "", number: "", data: {}, cachedAt: 1, size: 2 }],
    effectCache: [{ key: "e1", size: 1, cachedAt: 1 }],
    mpcSearchCache: [{ query: "sol ring", cardType: "CARD", cards: [], cachedAt: 1 }],
    projects: [{ id: "p1", name: "My Project", createdAt: 1, lastOpenedAt: 2, cardCount: 2, settings: { bleedEdge: true, exportMode: "duplex" } }],
    userPreferences: [{ id: "default", settings: {}, favoriteCardbacks: ["cardback_1"] }],
    user_images: [{ hash: "h1", type: "image/png", createdAt: 1, displayName: "Mine" }],
    scryfallSetsCache: [{ key: "sets", sets: [], cachedAt: 1, dataHash: "h" }],
    scryfallCache: [{ key: "GET /x", data: { a: 1 }, cachedAt: 1, expiresAt: 2 }],
    printerProfiles: [{ id: "pp1", name: "Home", updatedAt: 1 }],
};

describe("a database of version 24", () => {
    beforeAll(async () => {
        db.close();
        await Dexie.delete(db.name);
        const old = new Dexie(db.name);
        old.version(24).stores(VERSION_24);
        for (const [table, rows] of Object.entries(ROWS)) await old.table(table).bulkAdd(rows);
        expect(old.verno).toBe(24);
        old.close();
        await db.open();
    });
    afterAll(async () => { await Promise.all(db.tables.map((table) => table.clear())); });

    it("opens as version 25, with two empty tables more", async () => {
        expect(db.verno).toBe(25);
        expect(db.tables.map((table) => table.name).sort()).toEqual([...Object.keys(VERSION_24), "catalogues", "catalogueParts"].sort());
        expect(await db.catalogues.count() + await db.catalogueParts.count()).toBe(0);
    });

    it.each(Object.keys(ROWS) as (keyof typeof ROWS)[])("has every row of %s as it was, and its indexes", async (table) => {
        expect(await db.table(table).toArray()).toEqual(ROWS[table]);
        const parts = VERSION_24[table].split(", ");
        const { primKey, indexes } = db.table(table).schema;
        expect([primKey.src, ...indexes.map((index) => index.src)].map((part) => part.replace("&", ""))).toEqual(parts.map((part) => part.replace("&", "")));
    });

    it("keeps copies of a catalogue in parts, by game, copy and part", async () => {
        await db.catalogueParts.bulkPut([2, 0, 1].map((part) => ({ game: "a", copy: "1-x", part, records: [part] })));
        await db.catalogueParts.put({ game: "a", copy: "1-x", part: 1, records: ["again"] });
        expect(await db.catalogueParts.toArray()).toEqual([
            { game: "a", copy: "1-x", part: 0, records: [0] }, { game: "a", copy: "1-x", part: 1, records: ["again"] }, { game: "a", copy: "1-x", part: 2, records: [2] },
        ]);
    });
});
