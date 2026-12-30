/** Proxy for Archidekt's API, used when CORS blocks direct requests from the client. */

import express from "express";
import { LRUCache } from "../utils/lruCache.js";

export const archidektRouter = express.Router();

const ARCHIDEKT_API_BASE = "https://www.archidekt.com/api";

interface DeckCacheEntry {
    data: unknown;
    timestamp: number;
}
const deckCache = new LRUCache<string, DeckCacheEntry>(100);
const DECK_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

archidektRouter.get("/decks/:id", async (req, res) => {
    const deckId = req.params.id;

    if (!/^\d+$/.test(deckId)) {
        return res.status(400).json({ error: "Invalid deck ID" });
    }

    const cached = deckCache.get(deckId);
    if (cached && Date.now() - cached.timestamp < DECK_CACHE_TTL_MS) {
        return res.json(cached.data);
    }

    try {
        const response = await fetch(`${ARCHIDEKT_API_BASE}/decks/${deckId}/`, {
            headers: {
                Accept: "application/json",
                "User-Agent": "Deckcut/1.0",
            },
        });

        if (!response.ok) {
            return res.status(response.status).json({
                error: response.status === 404
                    ? "Deck not found. It may be private or deleted."
                    : `Archidekt API error: ${response.status}`,
            });
        }

        const data = await response.json();

        deckCache.set(deckId, { data, timestamp: Date.now() });

        return res.json(data);
    } catch (error) {
        console.error("[archidektRouter] Error fetching deck:", error);
        return res.status(500).json({ error: "Failed to fetch deck from Archidekt" });
    }
});
