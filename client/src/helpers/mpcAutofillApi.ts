import { API_BASE } from "../constants";
import { getMpcImageUrl } from "./mpc";
import { debugLog } from "./debug";
import { parseMpcCardName } from "./mpcUtils";
import { whenServerKnown } from "../store/serverStatus";

// MPC Autofill is reached through the Deckcut server. Without one, every call
// below returns an empty result instead of sending a request that would fail.

export interface MpcAutofillCard {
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


interface MpcBatchSearchResponse {
    results: Record<string, MpcAutofillCard[]>;
    error?: string;
}

export async function searchMpcAutofill(
    query: string,
    cardType: "CARD" | "CARDBACK" | "TOKEN" = "CARD",
    fuzzySearch: boolean = true
): Promise<MpcAutofillCard[]> {
    if (!query.trim()) {
        return [];
    }
    if (!(await whenServerKnown())) return [];

    const normalizedQuery = query.trim().toLowerCase();

    const { getCachedMpcSearch, cacheMpcSearch } = await import('./mpcSearchCache');
    const cacheKey = `${normalizedQuery}:${fuzzySearch ? 'fuzzy' : 'exact'}`;
    const cached = await getCachedMpcSearch(cacheKey, cardType);
    if (cached) {
        return cached;
    }

    try {
        const ids = await searchMpcIdentifiers(query.trim(), cardType, fuzzySearch);
        if (ids.length === 0) return [];

        const cardMap = await fetchMpcCardDetails(ids);

        const cards = Object.values(cardMap).map((card) => ({
            ...card,
            name: parseMpcCardName(card.name, card.name),
        }));

        if (cards.length > 0) {
            await cacheMpcSearch(cacheKey, cardType, cards);
        }

        return cards;
    } catch (err) {
        console.error("[MPC Autofill] Search error:", err);
        return [];
    }
}

export async function searchMpcIdentifiers(
    query: string,
    cardType: "CARD" | "CARDBACK" | "TOKEN" = "CARD",
    fuzzySearch: boolean = true
): Promise<string[]> {
    if (!(await whenServerKnown())) return [];
    try {
        const response = await fetch(`${API_BASE}/api/mpcfill/ids`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query: query || null, cardType, fuzzySearch }),
        });

        if (!response.ok) {
            console.error("[MPC Autofill] ID search failed:", response.status);
            return [];
        }

        const data = await response.json();
        return data.identifiers || [];
    } catch (err) {
        console.error("[MPC Autofill] ID search error:", err);
        return [];
    }
}

export async function fetchMpcCardDetails(
    identifiers: string[]
): Promise<Record<string, MpcAutofillCard>> {
    if (identifiers.length === 0) return {};
    if (!(await whenServerKnown())) return {};

    try {
        const response = await fetch(`${API_BASE}/api/mpcfill/details`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ cardIdentifiers: identifiers }),
        });

        if (!response.ok) {
            console.error("[MPC Autofill] Details fetch failed:", response.status);
            return {};
        }

        const data = await response.json();
        return data.results || {};
    } catch (err) {
        console.error("[MPC Autofill] Details fetch error:", err);
        return {};
    }
}

export async function fetchPrebuiltCardbacks(): Promise<Record<string, MpcAutofillCard>> {
    if (!(await whenServerKnown())) return {};
    try {
        const response = await fetch(`${API_BASE}/api/mpcfill/cardbacks`);
        if (!response.ok) {
            console.error("[MPC Autofill] Prebuilt cardbacks fetch failed:", response.status);
            return {};
        }
        const data = await response.json();
        return data.results || {};
    } catch (err) {
        console.error("[MPC Autofill] Prebuilt cardbacks fetch error:", err);
        return {};
    }
}

/** Matches by query. Only the queries missing from the client cache are sent to the server. */
export async function batchSearchMpcAutofill(
    queries: string[],
    cardType: "CARD" | "CARDBACK" | "TOKEN" = "CARD"
): Promise<Record<string, MpcAutofillCard[]>> {
    if (queries.length === 0) {
        return {};
    }
    if (!(await whenServerKnown())) return {};

    const { getCachedMpcSearch, cacheMpcSearch } = await import('./mpcSearchCache');
    const results: Record<string, MpcAutofillCard[]> = {};
    const uncachedQueries: string[] = [];

    // Batch searches are always fuzzy: same cache keys as searchMpcAutofill
    for (const query of queries) {
        const cacheKey = `${query.trim().toLowerCase()}:fuzzy`;
        const cached = await getCachedMpcSearch(cacheKey, cardType);
        if (cached) {
            results[query] = cached;
        } else {
            uncachedQueries.push(query);
        }
    }

    const cacheHits = queries.length - uncachedQueries.length;
    if (cacheHits > 0) {
        debugLog(`[MPC Batch] ${cacheHits} cache hits, ${uncachedQueries.length} misses`);
    }

    if (uncachedQueries.length === 0) {
        return results;
    }

    try {
        const response = await fetch(`${API_BASE}/api/mpcfill/batch-search`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ queries: uncachedQueries.map(q => q.trim()), cardType }),
        });

        if (!response.ok) {
            console.error("[MPC Autofill] Batch search failed:", response.status);
            return results;
        }

        const data: MpcBatchSearchResponse = await response.json();

        for (const [query, rawCards] of Object.entries(data.results || {})) {
            const parsedCards = rawCards.map((card) => ({
                ...card,
                name: parseMpcCardName(card.name, card.name),
            }));
            results[query] = parsedCards;
            if (parsedCards.length > 0) {
                const cacheKey = `${query.toLowerCase()}:fuzzy`;
                await cacheMpcSearch(cacheKey, cardType, parsedCards);
            }
        }

        return results;
    } catch (err) {
        console.error("[MPC Autofill] Batch search error:", err);
        return results;
    }
}

/** Thumbnails come from the MPC Autofill CDN, to spare the server; full size from the server, which handles the Google Drive fallback and caching. */
export function getMpcAutofillImageUrl(identifier: string, size: "small" | "large" | "full" = "full"): string {
    if (size !== "full") {
        return `https://img.mpcautofill.com/${identifier}-${size}-google_drive`;
    }
    return getMpcImageUrl(identifier, size) || "";
}

/** Accepts "/api/cards/images/mpc?id=abc123" and the bare identifier; null when it is not an MPC image. */
export function extractMpcIdentifierFromImageId(imageId?: string): string | null {
    if (!imageId) return null;

    if (imageId.includes('/api/cards/images/mpc?id=')) {
        const match = imageId.match(/id=([^&]+)/);
        return match ? match[1] : null;
    }

    if (imageId.startsWith('cardback_') || imageId.startsWith('scryfall_') || imageId.startsWith('local_')) {
        return null;
    }

    // Uploads: a SHA-256 hash, with or without a suffix such as "-mpc" or "-std"
    if (/^[a-f0-9]{64}(-[a-z]+)?$/i.test(imageId)) {
        return null;
    }

    // Google Drive ids have 33 characters; the minimum of 15 only excludes short ids of other kinds
    if (/^[a-zA-Z0-9_-]{15,}$/.test(imageId)) {
        return imageId;
    }

    return null;
}
