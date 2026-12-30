import type { PrintInfo, ScryfallCard, ScryfallSet } from "../../../../shared/types";
import { scryfallGet, ScryfallError, DAY_MS } from "./http";
import { extractCardImages, toPrintList, toScryfallCard } from "./cards";
import { preprocessSearchQuery } from "./query";
import { RESOLVE_MESSAGES, getCardsWithImagesForCardInfo } from "./resolve";
import { getCachedScryfallSets, cacheScryfallSets } from "./setsCache";
import type { ScryfallApiCard, ScryfallApiSet, ScryfallCatalog, ScryfallList } from "./types";

function friendlyError(error: unknown): Error {
    if (error instanceof ScryfallError) {
        if (error.kind === "not-found") return new Error("No cards found for your search.");
        if (error.kind === "network") return new Error(RESOLVE_MESSAGES.network);
        if (error.kind === "rate-limited") return new Error(RESOLVE_MESSAGES.rateLimited);
        if (error.kind === "server") return new Error(RESOLVE_MESSAGES.server);
        return new Error(error.message);
    }
    return error instanceof Error ? error : new Error(String(error));
}

export interface SearchOptions {
    unique?: string;
    order?: string;
    dir?: string;
    signal?: AbortSignal;
}

/** First page of a search (up to 175 cards). Understands "[set]" codes and the "t:" prefix. No match gives []. */
export async function searchCards(query: string, options: SearchOptions = {}): Promise<ScryfallCard[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const q = await preprocessSearchQuery(trimmed);
    const empty: ScryfallList<ScryfallApiCard> = { object: "list", data: [], has_more: false };
    const page = await scryfallGet<ScryfallList<ScryfallApiCard>>(
        "/cards/search",
        { q, unique: options.unique, order: options.order, dir: options.dir },
        { signal: options.signal, notFoundValue: empty }
    ).catch((error: unknown) => {
        // A query Scryfall cannot parse counts as no results
        if (error instanceof ScryfallError && error.kind === "bad-request") return empty;
        throw error;
    });
    return (page.data ?? []).map(toScryfallCard);
}

/** Needs at least two characters. */
export async function autocomplete(query: string, signal?: AbortSignal): Promise<string[]> {
    const q = query.trim();
    if (q.length < 2) return [];
    const res = await scryfallGet<ScryfallCatalog>("/cards/autocomplete", { q }, { signal, ttlMs: 7 * DAY_MS });
    return res.data ?? [];
}

/** Exact name. Throws a readable error when there is none. */
export async function getCardByName(name: string, signal?: AbortSignal): Promise<ScryfallCard> {
    try {
        return toScryfallCard(await scryfallGet<ScryfallApiCard>("/cards/named", { exact: name }, { signal }));
    } catch (error) {
        if (error instanceof Error && error.name === "AbortError") throw error;
        throw friendlyError(error);
    }
}

/** Null when Scryfall has no such print. */
export async function getCardBySetAndNumber(
    set: string,
    number: string,
    options: { lang?: string; signal?: AbortSignal } = {}
): Promise<ScryfallCard | null> {
    const path = `/cards/${encodeURIComponent(set.toLowerCase())}/${encodeURIComponent(number)}${options.lang ? `/${encodeURIComponent(options.lang)}` : ""}`;
    try {
        return toScryfallCard(await scryfallGet<ScryfallApiCard>(path, undefined, { signal: options.signal }));
    } catch (error) {
        if (error instanceof ScryfallError && error.kind === "not-found") return null;
        throw error;
    }
}

/** Every print of a card, one entry per face. Falls back to English when the language has none. */
export async function getPrints(name: string, lang = "en", signal?: AbortSignal): Promise<PrintInfo[]> {
    const cards = await getCardsWithImagesForCardInfo({ name }, "prints", lang, true, signal);
    return toPrintList(cards);
}

/**
 * Exact mode needs the full name; otherwise the closest search result is used.
 * Null when nothing is found or Scryfall cannot be reached.
 */
export async function fetchCardWithPrints(
    query: string,
    exact: boolean = false,
    includePrints: boolean = true
): Promise<ScryfallCard | null> {
    try {
        let cardData: ScryfallCard | undefined;
        if (exact) {
            cardData = await getCardByName(query);
        } else {
            const cards = await searchCards(query);
            // Prefer an exact name match ("Sol Ring" must not become "Solemn Offering")
            const queryLower = query.toLowerCase();
            cardData = cards.find((c) => c.name.toLowerCase() === queryLower) || cards[0];
        }
        if (!cardData) return null;
        if (!includePrints) return cardData;

        try {
            const allPrints = await getCardsWithImagesForCardInfo({ name: cardData.name }, "prints", "en", true);
            const prints: PrintInfo[] = [];
            for (const card of allPrints) {
                prints.push(...extractCardImages(card, cardData.name).prints);
            }
            return {
                ...cardData,
                imageUrls: prints.length > 0 ? prints.map((p) => p.imageUrl) : cardData.imageUrls,
                prints: prints.length > 0 ? prints : undefined,
            };
        } catch (err) {
            console.error("Failed to fetch prints for card:", err);
            return cardData;
        }
    } catch (e) {
        console.error("Search failed:", e);
        return null;
    }
}

let pendingSetsRequest: Promise<ScryfallSet[]> | null = null;

async function downloadSets(signal?: AbortSignal): Promise<ScryfallSet[]> {
    const res = await scryfallGet<ScryfallList<ScryfallApiSet>>("/sets", undefined, { signal, ttlMs: 0 });
    return (res.data ?? []).map((set) => ({
        id: set.id,
        code: set.code,
        name: set.name,
        released_at: set.released_at ?? "",
        icon_svg_uri: set.icon_svg_uri,
        set_type: set.set_type,
        card_count: set.card_count,
        digital: set.digital,
    }));
}

/** Stale-while-revalidate: a stale cache is returned at once and refreshed in the background. */
export async function fetchScryfallSets(signal?: AbortSignal): Promise<ScryfallSet[]> {
    const cached = await getCachedScryfallSets();
    if (cached.sets && !cached.stale) return cached.sets;

    if (!pendingSetsRequest) {
        pendingSetsRequest = (async () => {
            try {
                const sets = await downloadSets(cached.sets ? undefined : signal);
                await cacheScryfallSets(sets, cached.dataHash);
                return sets;
            } catch (err) {
                if (cached.sets) {
                    console.warn("[Scryfall] Sets fetch failed, using stale cache", err);
                    return cached.sets;
                }
                throw friendlyError(err);
            } finally {
                pendingSetsRequest = null;
            }
        })();
    }

    if (cached.sets) {
        pendingSetsRequest.catch(() => { });
        return cached.sets;
    }
    return pendingSetsRequest;
}
