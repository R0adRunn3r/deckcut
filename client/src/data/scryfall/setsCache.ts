import { db, type ScryfallSetsCacheEntry } from '@/db';
import type { ScryfallSet } from '../../../../shared/types';

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export interface CachedSetsResult {
    sets: ScryfallSet[] | null;
    stale: boolean;
    dataHash?: string;
}

/** Sorted set codes: enough to detect added, removed or renamed sets. */
function computeSetsHash(sets: ScryfallSet[]): string {
    if (!sets || sets.length === 0) return '';
    return sets
        .map(s => s.code)
        .sort()
        .join(',');
}

/** `stale`: older than 24 hours, or absent. `sets` is null when there is no cache. */
export async function getCachedScryfallSets(): Promise<CachedSetsResult> {
    try {
        const entry = await db.scryfallSetsCache.get('sets');

        if (!entry) {
            return { sets: null, stale: true };
        }

        const now = Date.now();
        const age = now - entry.cachedAt;
        const isStale = age > CACHE_TTL_MS;

        return {
            sets: entry.sets as ScryfallSet[],
            stale: isStale,
            dataHash: entry.dataHash,
        };
    } catch (error) {
        console.warn('[Scryfall Cache] Failed to read sets cache:', error);
        return { sets: null, stale: true };
    }
}

/** When the hash matches, only the timestamp is refreshed. Returns true when the sets were written. */
export async function cacheScryfallSets(sets: ScryfallSet[], previousHash?: string): Promise<boolean> {
    try {
        const now = Date.now();
        const dataHash = computeSetsHash(sets);

        const isSame = previousHash === dataHash;

        if (isSame) {
            await db.scryfallSetsCache.update('sets', { cachedAt: now });
            return false;
        }

        const entry: ScryfallSetsCacheEntry = {
            key: 'sets',
            sets,
            cachedAt: now,
            dataHash
        };

        await db.scryfallSetsCache.put(entry);
        return true;
    } catch (error) {
        console.warn('[Scryfall Cache] Failed to write sets cache:', error);
        return false;
    }
}

export async function clearScryfallSetsCache(): Promise<void> {
    try {
        await db.scryfallSetsCache.clear();
    } catch (error) {
        console.warn('[Scryfall Cache] Failed to clear sets cache:', error);
    }
}
