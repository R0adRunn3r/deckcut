import { db, type MpcSearchCacheEntry } from '../db';
import type { MpcAutofillCard } from './mpcAutofillApi';
import { parseMpcCardName } from './mpcUtils';

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // Same as the server's cache
const MAX_ENTRIES = 1000;

/** Null when not cached or expired. A read renews the entry, so the lifetime counts from the last use. */
export async function getCachedMpcSearch(
    query: string,
    cardType: 'CARD' | 'CARDBACK' | 'TOKEN'
): Promise<MpcAutofillCard[] | null> {
    try {
        const normalizedQuery = query.toLowerCase().trim();
        const now = Date.now();
        const expiryTime = now - CACHE_TTL_MS;

        const entry = await db.mpcSearchCache.get([normalizedQuery, cardType]);

        if (!entry) {
            return null;
        }

        if (entry.cachedAt < expiryTime) {
            await db.mpcSearchCache.delete([normalizedQuery, cardType]);
            return null;
        }

        await db.mpcSearchCache.update([normalizedQuery, cardType], { cachedAt: now });

        // Old cache entries can hold unparsed names
        const cards = (entry.cards as MpcAutofillCard[]).map((card) => ({
            ...card,
            name: parseMpcCardName(card.name, card.name),
        }));
        return cards;
    } catch (error) {
        console.warn('[MPC Client Cache] Failed to get cached search:', error);
        return null;
    }
}

export async function cacheMpcSearch(
    query: string,
    cardType: 'CARD' | 'CARDBACK' | 'TOKEN',
    cards: MpcAutofillCard[]
): Promise<void> {
    try {
        const normalizedQuery = query.toLowerCase().trim();
        const now = Date.now();

        const entry: MpcSearchCacheEntry = {
            query: normalizedQuery,
            cardType,
            cards,
            cachedAt: now,
        };

        await db.mpcSearchCache.put(entry);

        // Not awaited
        trimMpcCacheIfNeeded().catch(e =>
            console.warn('[MPC Client Cache] Trim failed:', e)
        );
    } catch (error) {
        console.warn('[MPC Client Cache] Failed to cache search:', error);
    }
}

/** Deletes the least recently used entries. */
async function trimMpcCacheIfNeeded(): Promise<void> {
    const count = await db.mpcSearchCache.count();

    if (count > MAX_ENTRIES) {
        const toDelete = count - MAX_ENTRIES;

        const oldestEntries = await db.mpcSearchCache
            .orderBy('cachedAt')
            .limit(toDelete)
            .toArray();

        const keysToDelete = oldestEntries.map(e => [e.query, e.cardType] as [string, string]);
        await db.mpcSearchCache.bulkDelete(keysToDelete);
    }
}

export async function clearMpcSearchCache(): Promise<void> {
    try {
        await db.mpcSearchCache.clear();
    } catch (error) {
        console.warn('[MPC Client Cache] Failed to clear:', error);
    }
}

/** For debugging. */
export async function getMpcCacheStats(): Promise<{ count: number; oldestTimestamp: number | null }> {
    try {
        const count = await db.mpcSearchCache.count();
        const oldest = await db.mpcSearchCache.orderBy('cachedAt').first();
        return {
            count,
            oldestTimestamp: oldest?.cachedAt ?? null,
        };
    } catch {
        return { count: 0, oldestTimestamp: null };
    }
}
