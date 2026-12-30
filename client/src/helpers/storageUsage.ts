/**
 * Storage used by the caches, which can be downloaded or rebuilt. Projects, cards, uploads, card
 * backs, settings and the open project's images are in other tables, which must not be cleared here.
 */
import { db } from "@/db";
import { games } from "@/games/registry";

export type CacheCategoryId = "images" | "scryfall" | "mpc";

export interface CacheCategory {
    id: CacheCategoryId;
    label: string;
    /** The label within a sentence ("Clear card images?"). */
    name: string;
    /** What clearing deletes, for the confirmation. */
    contents: string;
}

export const CACHE_CATEGORIES: readonly CacheCategory[] = [
    { id: "images", label: "Card images", name: "card images", contents: "downloaded and processed card images" },
    { id: "scryfall", label: "Card data", name: "card data", contents: "saved card data, searches and sets" },
    { id: "mpc", label: "Picture searches", name: "picture searches", contents: "saved picture search results" },
];

export type CacheSizes = Record<CacheCategoryId, number>;

/** Approximate. */
function jsonSize(value: unknown): number {
    try {
        return JSON.stringify(value)?.length ?? 0;
    } catch {
        return 0;
    }
}

function blobEntrySize(entry: { size?: number; blob?: Blob }): number {
    return entry.size || entry.blob?.size || 0;
}

async function sumTable<T>(table: { each: (fn: (item: T) => void) => Promise<unknown> }, size: (item: T) => number): Promise<number> {
    let total = 0;
    try {
        await table.each((item) => {
            total += size(item);
        });
    } catch {
        // Table unavailable: counts as empty
    }
    return total;
}

/** In bytes; estimates for data that is not images. */
export async function measureCacheSizes(): Promise<CacheSizes> {
    const [imageCache, effectCache, scryfall, sets, metadata, mpc, catalogues] = await Promise.all([
        sumTable(db.imageCache, blobEntrySize),
        sumTable(db.effectCache, blobEntrySize),
        sumTable(db.scryfallCache, (entry) => entry.key.length + jsonSize(entry.data)),
        sumTable(db.scryfallSetsCache, (entry) => jsonSize(entry.sets)),
        sumTable(db.cardMetadataCache, (entry) => entry.size || jsonSize(entry.data)),
        sumTable(db.mpcSearchCache, (entry) => entry.query.length + jsonSize(entry.cards)),
        sumTable(db.catalogues, (entry) => entry.copy?.bytes ?? 0),
    ]);
    return {
        images: imageCache + effectCache,
        scryfall: scryfall + sets + metadata + catalogues,
        mpc,
    };
}

export async function clearCacheCategory(id: CacheCategoryId): Promise<void> {
    switch (id) {
        case "images":
            await Promise.all([db.imageCache.clear(), db.effectCache.clear()]);
            return;
        case "scryfall":
            await Promise.all([
                ...games().map((game) => game.catalogue?.forget?.()), db.scryfallSetsCache.clear(), db.cardMetadataCache.clear(),
                // Includes the catalogues of games this version of the app does not have
                db.catalogues.clear(), db.catalogueParts.clear(),
            ]);
            return;
        case "mpc":
            await db.mpcSearchCache.clear();
            return;
    }
}

export interface StorageEstimate {
    usage: number;
    quota: number;
}

/** The browser's figures for the whole site; null without the Storage API. */
export async function getStorageEstimate(): Promise<StorageEstimate | null> {
    try {
        if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null;
        const { usage, quota } = await navigator.storage.estimate();
        if (typeof usage !== "number" || typeof quota !== "number") return null;
        return { usage, quota };
    } catch {
        return null;
    }
}

const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/** "0 B", "4.2 KB", "38 MB", "1.25 GB": a decimal point in every locale. */
export function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < UNITS.length - 1) {
        value /= 1024;
        unit++;
    }
    if (unit === 0) return `${Math.round(value)} B`;
    const decimals = value >= 100 ? 0 : value >= 10 ? 1 : unit >= 3 ? 2 : 1;
    const text = value.toFixed(decimals).replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");
    return `${text} ${UNITS[unit]}`;
}
