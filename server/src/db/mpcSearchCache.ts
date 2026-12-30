import { getDatabase } from './db.js';
import { debugLog } from '../utils/debug.js';

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_CACHE_ENTRIES = 10000;

export interface MpcCard {
    identifier: string;
    name: string;
    smallThumbnailUrl: string;
    mediumThumbnailUrl: string;
    dpi: number;
    tags: string[];
    sourceName: string;
    source: string;
    extension: string;
    size: number;
}

interface CacheRow {
    query: string;
    card_type: string;
    results_json: string;
    cached_at: number;
}

/** Returns null when not cached or expired. */
export function getCachedMpcSearch(
    query: string,
    cardType: string
): MpcCard[] | null {
    try {
        const db = getDatabase();
        const normalizedQuery = query.toLowerCase().trim();
        const now = Date.now();
        const expiryTime = now - CACHE_TTL_MS;

        const stmt = db.prepare(`
            SELECT results_json, cached_at FROM mpc_search_cache
            WHERE query = ? AND card_type = ?
        `);

        const row = stmt.get(normalizedQuery, cardType) as CacheRow | undefined;

        if (!row) {
            return null;
        }

        if (row.cached_at < expiryTime) {
            db.prepare('DELETE FROM mpc_search_cache WHERE query = ? AND card_type = ?')
                .run(normalizedQuery, cardType);
            return null;
        }

        return JSON.parse(row.results_json) as MpcCard[];
    } catch (error) {
        debugLog('[MPC Cache] Failed to get cached search:', (error as Error).message);
        return null;
    }
}

let insertsSinceCleanup = 0;

export function cacheMpcSearch(
    query: string,
    cardType: string,
    cards: MpcCard[]
): void {
    try {
        const db = getDatabase();
        const normalizedQuery = query.toLowerCase().trim();
        const now = Date.now();

        const stmt = db.prepare(`
            INSERT OR REPLACE INTO mpc_search_cache (query, card_type, results_json, cached_at)
            VALUES (?, ?, ?, ?)
        `);

        stmt.run(normalizedQuery, cardType, JSON.stringify(cards), now);

        // Trimming counts the whole table, so only every 100 inserts
        insertsSinceCleanup++;
        if (insertsSinceCleanup >= 100) {
            trimMpcCacheIfNeeded();
            insertsSinceCleanup = 0;
        }
    } catch (error) {
        debugLog('[MPC Cache] Failed to cache search:', (error as Error).message);
    }
}

function trimMpcCacheIfNeeded(): void {
    try {
        const db = getDatabase();

        const countResult = db.prepare('SELECT COUNT(*) as count FROM mpc_search_cache').get() as { count: number };

        if (countResult.count > MAX_CACHE_ENTRIES) {
            const toDelete = countResult.count - MAX_CACHE_ENTRIES;

            db.prepare(`
                DELETE FROM mpc_search_cache
                WHERE rowid IN (
                    SELECT rowid FROM mpc_search_cache
                    ORDER BY cached_at ASC
                    LIMIT ?
                )
            `).run(toDelete);

            debugLog(`[MPC Cache] Trimmed ${toDelete} oldest entries`);
        }
    } catch (error) {
        debugLog('[MPC Cache] Failed to trim cache:', (error as Error).message);
    }
}
