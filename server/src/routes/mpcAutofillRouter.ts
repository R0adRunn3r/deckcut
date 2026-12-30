import express, { type Request, type Response } from "express";
import axios from "axios";
import { getCachedMpcSearch, cacheMpcSearch, type MpcCard } from "../db/mpcSearchCache.js";
import { debugLog } from "../utils/debug.js";

const MPC_AUTOFILL_BASE = "https://mpcfill.com";

const mpcAutofillRouter = express.Router();
// The API requires sourceSettings: every source has to be enabled by its numeric id
const getSearchSettings = (fuzzySearch: boolean = true) => ({
    searchTypeSettings: {
        filterCardbacks: false,
        fuzzySearch,
    },
    sourceSettings: {
        sources: Array.from({ length: 264 }, (_, i) => [i + 1, true] as [number, boolean]),
    },
    filterSettings: {
        excludesTags: ["NSFW"],
        includesTags: [],
        languages: ["EN"],
        maximumDPI: 1500,
        maximumSize: 30,
        minimumDPI: 0,
    },
});


interface MpcBatchSearchRequest {
    queries: string[];
    cardType?: "CARD" | "CARDBACK" | "TOKEN";
}

interface MpcIdsRequest {
    query: string | null; // null or empty asks for all cards
    cardType?: "CARD" | "CARDBACK" | "TOKEN";
    fuzzySearch?: boolean;
}

interface MpcDetailsRequest {
    cardIdentifiers: string[];
}

interface EditorSearchResponse {
    results: Record<string, Record<string, string[]>>;
}

interface CardsResponse {
    results: Record<string, {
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
    }>;
}

// Same buckets as the client
function bucketDpi(dpi: number): number {
    if (dpi >= 1150) return 1200;
    if (dpi >= 750) return 800;
    if (dpi >= 550) return 600;
    return 300;
}

async function fetchCardsData(identifiers: string[]): Promise<Record<string, MpcCard>> {
    const BATCH_SIZE = 1000;
    const MAX_RETRIES = 3;
    const cardMap: Record<string, MpcCard> = {};

    for (let i = 0; i < identifiers.length; i += BATCH_SIZE) {
        const batch = identifiers.slice(i, i + BATCH_SIZE);
        let lastError: Error | null = null;

        for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
            try {
                const cardsResponse = await axios.post<CardsResponse>(
                    `${MPC_AUTOFILL_BASE}/2/cards/`,
                    { cardIdentifiers: batch },
                    {
                        headers: { "Content-Type": "application/json" },
                        timeout: 30000,
                    }
                );

                Object.values(cardsResponse.data.results || {}).forEach(card => {
                    if (card) {
                        cardMap[card.identifier] = {
                            identifier: card.identifier,
                            name: card.name,
                            smallThumbnailUrl: card.smallThumbnailUrl,
                            mediumThumbnailUrl: card.mediumThumbnailUrl,
                            dpi: bucketDpi(card.dpi || 300),
                            tags: card.tags || [],
                            sourceName: card.sourceName,
                            source: card.source,
                            extension: card.extension,
                            size: card.size,
                        };
                    }
                });
                break;
            } catch (err: unknown) {
                lastError = err instanceof Error ? err : new Error(String(err));
                const axiosError = err as { response?: { status?: number } };
                const status = axiosError?.response?.status || 0;

                if (status >= 500 && attempt < MAX_RETRIES) {
                    const delay = Math.pow(2, attempt) * 1000; // 1s, 2s, 4s
                    console.warn(`[MPC] 5xx error (${status}), retrying in ${delay}ms...`);
                    await new Promise(r => setTimeout(r, delay));
                } else {
                    throw lastError;
                }
            }
        }
    }
    return cardMap;
}

let prebuiltCardbacksCache: Record<string, MpcCard> | null = null;
let prebuiltCardbacksTimestamp: number = 0;
const CACHE_TTL = 12 * 60 * 60 * 1000; // 12 hours

async function getPrebuiltCardbacks() {
    if (prebuiltCardbacksCache && (Date.now() - prebuiltCardbacksTimestamp < CACHE_TTL)) {
        return prebuiltCardbacksCache;
    }

    try {
        const searchResponse = await axios.post<{ cardbacks: string[] }>(
            `${MPC_AUTOFILL_BASE}/2/cardbacks/`,
            {
                searchSettings: getSearchSettings(true),
            },
            {
                headers: { "Content-Type": "application/json" },
                timeout: 30000,
            }
        );

        const identifiers: string[] = searchResponse.data.cardbacks || [];

        if (identifiers.length > 0) {
            const cardMap = await fetchCardsData(identifiers);
            prebuiltCardbacksCache = cardMap;
            prebuiltCardbacksTimestamp = Date.now();
            debugLog(`[MPC Autofill] Prebuilt cardbacks cache with ${Object.keys(cardMap).length} items`);
        }
        return prebuiltCardbacksCache || {};
    } catch (err) {
        console.error("Failed to prebuild cardbacks cache", err);
        return prebuiltCardbacksCache || {};
    }
}

// Fills the cache at startup
getPrebuiltCardbacks().catch(console.error);

mpcAutofillRouter.get("/cardbacks", async (_req: Request, res: Response) => {
    try {
        const cardMap = await getPrebuiltCardbacks();
        return res.json({ results: cardMap });
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[MPC Autofill] Cardbacks fetch error:", msg);
        return res.status(502).json({ error: "Failed to fetch cardbacks from MPC", details: msg });
    }
});

/** Returns only card identifiers; /details gives the cards. */
mpcAutofillRouter.post("/ids", async (req: Request<unknown, unknown, MpcIdsRequest>, res: Response) => {
    const { query, cardType = "CARD", fuzzySearch = true } = req.body;

    try {
        // MPC Autofill often returns nothing for an empty query
        const normalizedQuery = (query || "").toLowerCase().trim();

        debugLog(`[MPC Autofill] ID search for "${normalizedQuery}" type=${cardType} fuzzy=${fuzzySearch}`);

        const searchResponse = await axios.post<EditorSearchResponse>(
            `${MPC_AUTOFILL_BASE}/2/editorSearch/`,
            {
                queries: [{ query: normalizedQuery, cardType }],
                searchSettings: getSearchSettings(fuzzySearch),
            },
            {
                headers: { "Content-Type": "application/json" },
                timeout: 15000,
            }
        );

        const results = searchResponse.data.results;
        const identifiers: string[] = [];

        if (results) {
            if (results[normalizedQuery]?.[cardType]) {
                identifiers.push(...results[normalizedQuery][cardType]);
            } else {
                // The API may key the results by its own form of the query
                for (const value of Object.values(results)) {
                    if (value[cardType]) {
                        identifiers.push(...value[cardType]);
                        break;
                    }
                }
            }
        }

        return res.json({ identifiers });
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[MPC Autofill] IDs search error:", msg);
        return res.status(502).json({ error: "Failed to fetch identifiers from MPC", details: msg });
    }
});

mpcAutofillRouter.post("/details", async (req: Request<unknown, unknown, MpcDetailsRequest>, res: Response) => {
    const { cardIdentifiers } = req.body;

    if (!cardIdentifiers || !Array.isArray(cardIdentifiers) || cardIdentifiers.length === 0) {
        return res.status(400).json({ error: "Missing or invalid cardIdentifiers array" });
    }

    try {
        const cardMap = await fetchCardsData(cardIdentifiers);
        return res.json({ results: cardMap });
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[MPC Autofill] Details fetch error:", msg);
        return res.status(502).json({ error: "Failed to fetch card details from MPC", details: msg });
    }
});

mpcAutofillRouter.post("/batch-search", async (req: Request<unknown, unknown, MpcBatchSearchRequest>, res: Response) => {
    const { queries, cardType = "CARD" } = req.body;

    if (!queries || !Array.isArray(queries) || queries.length === 0) {
        return res.status(400).json({ error: "Missing or invalid queries array" });
    }

    try {
        const finalResults: Record<string, MpcCard[]> = {};
        const uncachedQueries: string[] = [];

        for (const q of queries) {
            const cacheKey = `${q.toLowerCase().trim()}:fuzzy`;
            const cached = getCachedMpcSearch(cacheKey, cardType);
            if (cached) {
                finalResults[q] = cached;
            } else {
                uncachedQueries.push(q);
            }
        }

        const cacheHits = queries.length - uncachedQueries.length;
        if (cacheHits > 0) {
            debugLog(`[MPC Autofill] Batch: ${cacheHits} cache hits, ${uncachedQueries.length} misses`);
        }

        if (uncachedQueries.length === 0) {
            return res.json({ results: finalResults });
        }

        debugLog(`[MPC Autofill] Batch fetching ${uncachedQueries.length} uncached queries, type: ${cardType}`);

        const searchResponse = await axios.post<EditorSearchResponse>(
            `${MPC_AUTOFILL_BASE}/2/editorSearch/`,
            {
                queries: uncachedQueries.map(q => ({ query: q.toLowerCase(), cardType })),
                searchSettings: getSearchSettings(true), // Batch search is always fuzzy, as in its cache keys
            },
            {
                headers: { "Content-Type": "application/json" },
                timeout: 30000,
            }
        );

        const queryToIds: Record<string, string[]> = {};
        const allIdentifiers = new Set<string>();

        const results = searchResponse.data.results || {};
        const resultsLower = Object.fromEntries(
            Object.entries(results).map(([k, v]) => [k.toLowerCase(), v])
        );

        uncachedQueries.forEach(q => {
            const qLower = q.toLowerCase();
            const ids: string[] = [];

            const match = resultsLower[qLower];
            if (match && match[cardType]) {
                ids.push(...match[cardType]);
            }

            if (ids.length > 0) {
                queryToIds[q] = ids;
                ids.forEach(id => allIdentifiers.add(id));
            }
        });

        debugLog(`[MPC Autofill] Found ${allIdentifiers.size} unique identifiers across ${Object.keys(queryToIds).length} matched queries`);

        if (allIdentifiers.size === 0) {
            return res.json({ results: finalResults });
        }

        const cardMap = await fetchCardsData(Array.from(allIdentifiers));

        Object.entries(queryToIds).forEach(([query, ids]) => {
            const cards = ids
                .map(id => cardMap[id])
                .filter((c): c is MpcCard => c !== undefined);
            finalResults[query] = cards;

            if (cards.length > 0) {
                const cacheKey = `${query.toLowerCase().trim()}:fuzzy`;
                cacheMpcSearch(cacheKey, cardType, cards);
            }
        });

        return res.json({ results: finalResults });

    } catch (err: unknown) {
        if (axios.isAxiosError(err)) {
            console.error("[MPC Autofill] Batch Search error:", {
                status: err.response?.status,
                message: err.message,
            });
            return res.status(502).json({
                error: "Failed to batch search MPC Autofill",
                details: `${err.response?.status || 'unknown'}: ${err.message}`
            });
        }
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[MPC Autofill] Batch Search error:", msg);
        return res.status(502).json({ error: "Failed to batch search MPC Autofill", details: msg });
    }
});

export { mpcAutofillRouter };
