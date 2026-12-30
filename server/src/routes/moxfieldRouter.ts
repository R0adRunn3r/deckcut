/** Proxy for Moxfield's API, which does not allow cross-origin requests. */

import express from "express";
import { LRUCache } from "../utils/lruCache.js";

export const moxfieldRouter = express.Router();

const MOXFIELD_API_BASE = "https://api2.moxfield.com/v2";

interface DeckCacheEntry {
    data: unknown;
    timestamp: number;
}
const deckCache = new LRUCache<string, DeckCacheEntry>(100);
const DECK_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

moxfieldRouter.get("/decks/:id", async (req, res) => {
    const deckId = req.params.id;

    if (!/^[a-zA-Z0-9_-]+$/.test(deckId)) {
        return res.status(400).json({ error: "Invalid deck ID" });
    }

    const cached = deckCache.get(deckId);
    if (cached && Date.now() - cached.timestamp < DECK_CACHE_TTL_MS) {
        return res.json(cached.data);
    }

    try {
        const response = await fetch(`${MOXFIELD_API_BASE}/decks/all/${deckId}`, {
            headers: {
                // Gets past Moxfield's Cloudflare protection
                "User-Agent": "PostmanRuntime/7.31.1",
                "Content-Type": "application/json; charset=utf-8",
                Accept: "application/json",
            },
        });

        if (!response.ok) {
            return res.status(response.status).json({
                error: response.status === 404
                    ? "Deck not found. It may be private or deleted."
                    : `Moxfield API error: ${response.status}`,
            });
        }

        const data = await response.json();

        deckCache.set(deckId, { data, timestamp: Date.now() });

        return res.json(data);
    } catch (error) {
        console.error("[moxfieldRouter] Error fetching deck:", error);
        return res.status(500).json({ error: "Failed to fetch deck from Moxfield" });
    }
});
