import { db } from "../db";
import type { Table } from "dexie";
import { debugLog } from "./debug";

const IMAGE_CACHE_CAP_BYTES = 5 * 1024 * 1024 * 1024;    // 5 GB
const METADATA_CACHE_CAP_BYTES = 100 * 1024 * 1024;       // 100 MB
const EFFECT_CACHE_CAP_BYTES = 5 * 1024 * 1024 * 1024;   // 5 GB

/** Deletes the least recently used entries over the cap. The table needs a `cachedAt` index. */
/* eslint-disable @typescript-eslint/no-explicit-any */
async function enforceGenericLruLimit(
    table: Table<any, any>,
    capBytes: number,
    primaryKeyPath: string
): Promise<number> {
    let removedCount = 0;

    try {
        let currentSize = 0;
        const keysToDelete: any[] = [];

        await table.orderBy("cachedAt").reverse().each(item => {
            const itemSize = item.size || (item.blob ? item.blob.size : 0) || 0;

            if (currentSize + itemSize > capBytes) {
                // The newest entry is kept even when it alone exceeds the cap
                if (currentSize === 0) {
                    currentSize += itemSize;
                } else {
                    keysToDelete.push(item[primaryKeyPath]);
                }
            } else {
                currentSize += itemSize;
            }
        });

        if (keysToDelete.length > 0) {
            await table.bulkDelete(keysToDelete);
            removedCount += keysToDelete.length;
        }

        return removedCount;
    } catch (e) {
        console.error(`[Cache] Cleanup error for table ${table.name || 'unknown'}:`, e);
        return removedCount;
    }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export async function enforceImageCacheLimits(): Promise<number> {
    return enforceGenericLruLimit(db.imageCache, IMAGE_CACHE_CAP_BYTES, "url");
}

export async function enforceMetadataCacheLimits(): Promise<number> {
    return enforceGenericLruLimit(db.cardMetadataCache, METADATA_CACHE_CAP_BYTES, "id");
}

/**
 * Drops the effects pre-rendered from an image that was prepared again: their keys do not change with it.
 * Relies on effectCache.ts starting each key with the image id.
 */
export async function dropPreRenderedEffects(imageId: string): Promise<void> {
    try {
        await db.effectCache.where("key").startsWith(`${imageId}:`).delete();
    } catch {
        // The cache cannot be reached: the entries stay until they are replaced
    }
}

export async function enforceEffectCacheLimits(): Promise<number> {
    return enforceGenericLruLimit(db.effectCache, EFFECT_CACHE_CAP_BYTES, "key");
}

export async function getImageCacheStats(): Promise<{ count: number; sizeBytes: number; oldestMs: number | null }> {
    try {
        const count = await db.imageCache.count();
        const oldest = await db.imageCache.orderBy("cachedAt").first();

        let totalSize = 0;
        await db.imageCache.each(item => {
            totalSize += item.size || item.blob.size;
        });

        return {
            count,
            sizeBytes: totalSize,
            oldestMs: oldest ? Date.now() - oldest.cachedAt : null,
        };
    } catch {
        return { count: 0, sizeBytes: 0, oldestMs: null };
    }
}

/** For QuotaExceededError: clears the oldest 90% of the image and effect caches. Returns false on failure. */
export async function emergencyCleanup(): Promise<boolean> {
    try {
        console.warn('[Cache] Emergency cleanup triggered - clearing 90% of old entries');

        const imageCount = await db.imageCache.count();
        if (imageCount > 0) {
            const toDelete = Math.ceil(imageCount * 0.9);
            const oldestImages = await db.imageCache.orderBy("cachedAt").limit(toDelete).primaryKeys();
            await db.imageCache.bulkDelete(oldestImages);
            debugLog(`[Cache] Cleared ${oldestImages.length} image cache entries`);
        }

        const effectCount = await db.effectCache.count();
        if (effectCount > 0) {
            const toDelete = Math.ceil(effectCount * 0.9);
            const oldestEffects = await db.effectCache.orderBy("cachedAt").limit(toDelete).primaryKeys();
            await db.effectCache.bulkDelete(oldestEffects);
            debugLog(`[Cache] Cleared ${oldestEffects.length} effect cache entries`);
        }

        return true;
    } catch (e) {
        console.error('[Cache] Emergency cleanup failed:', e);
        return false;
    }
}
