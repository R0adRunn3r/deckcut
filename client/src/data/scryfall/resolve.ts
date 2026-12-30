import type { CardInfo, ScryfallCard, TokenPart } from "../../../../shared/types";
import { scryfallGet, scryfallPost, ScryfallError, isAbortError } from "./http";
import { buildCardResponse, extractTokenParts, hasPngImage } from "./cards";
import type { CollectionIdentifier, ScryfallApiCard, ScryfallCollectionResponse, ScryfallList } from "./types";
import { isScryfallLanguage, unknownLanguageMessage } from "./languages";
import { failureMessage } from "@/games/shared/failures";
import {
    isPreferredPrinting,
    printingSearchFilter,
    resolvePrintingPreferences,
    type PrintingPreferences,
} from "./printing";

const COLLECTION_BATCH_SIZE = 75; // Scryfall's limit per POST /cards/collection
const TOKEN_BATCH_SIZE = 15;
const PREFERRED_SET_BATCH_SIZE = 10;
const PRINTING_BATCH_SIZE = 10;
const LOCALIZE_BATCH_SIZE = 20;

const SOURCE_NAME = "Scryfall";

export const RESOLVE_MESSAGES = {
    notFound: failureMessage("not-found", SOURCE_NAME),
    noImages: failureMessage("no-picture", SOURCE_NAME),
    network: failureMessage("network", SOURCE_NAME),
    rateLimited: failureMessage("busy", SOURCE_NAME),
    server: failureMessage("server", SOURCE_NAME),
} as const;

export function messageForError(error: unknown): string {
    if (error instanceof ScryfallError) {
        if (error.kind === "network") return RESOLVE_MESSAGES.network;
        if (error.kind === "rate-limited") return RESOLVE_MESSAGES.rateLimited;
        if (error.kind === "server") return RESOLVE_MESSAGES.server;
        return RESOLVE_MESSAGES.notFound;
    }
    return error instanceof Error ? error.message : String(error);
}

/** Message for an error that means Scryfall could not be used at all; null for any other error. */
export function outageMessage(error: unknown): string | null {
    return isOutage(error) ? messageForError(error) : null;
}

function isOutage(error: unknown): error is ScryfallError {
    return error instanceof ScryfallError && error.isOutage;
}

function chunk<T>(items: T[], size: number): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
    return out;
}

function escapeColon(s: string | number): string {
    return String(s).replace(/:/g, "\\:");
}

function quoteName(name: string): string {
    return name.replace(/"/g, '\\"');
}

export function normalizeCardInfos(cardInfos: CardInfo[], defaultLanguage: string): CardInfo[] {
    return cardInfos.map((q) => ({
        name: q.name,
        set: q.set,
        number: q.number,
        language: (q.language || defaultLanguage || "en").toLowerCase(),
        isToken: q.isToken,
    }));
}

/** Every page of a search. Not found (404) and rejected queries (400) give an empty list; outages throw. */
async function fetchAllPages(query: string, signal?: AbortSignal): Promise<ScryfallApiCard[]> {
    const results: ScryfallApiCard[] = [];
    let next: string | null | undefined = undefined;
    let first = true;
    try {
        while (first || next) {
            const page: ScryfallList<ScryfallApiCard> = first
                ? await scryfallGet<ScryfallList<ScryfallApiCard>>("/cards/search", { q: query }, { signal })
                : await scryfallGet<ScryfallList<ScryfallApiCard>>(next as string, undefined, { signal });
            first = false;
            results.push(...(page.data ?? []));
            next = page.has_more ? page.next_page : null;
        }
    } catch (error) {
        if (error instanceof ScryfallError && !error.isOutage) return results;
        throw error;
    }
    return results;
}

async function searchWithFallback(
    queryBuilder: (lang: string) => string,
    language: string,
    fallbackToEnglish: boolean,
    signal?: AbortSignal
): Promise<ScryfallApiCard[]> {
    const lang = (language || "en").toLowerCase();
    let results = await fetchAllPages(queryBuilder(lang), signal);
    if (!results.length && fallbackToEnglish && lang !== "en") {
        results = await fetchAllPages(queryBuilder("en"), signal);
    }
    return results;
}

export interface BatchResult {
    /** Found cards keyed by lowercase name, face names and "set:number". */
    cards: Map<string, ScryfallApiCard>;
    /** First outage met, if any. */
    failure?: ScryfallError;
}

/** For entries that give a set but no number. */
function setNameKey(set: string, name: string): string {
    return `${set.toLowerCase()}|${name.toLowerCase()}`;
}

function storeCard(results: Map<string, ScryfallApiCard>, card: ScryfallApiCard): void {
    if (!card.name) return;
    results.set(card.name.toLowerCase(), card);
    if (card.set && card.collector_number) {
        results.set(`${card.set.toLowerCase()}:${card.collector_number}`, card);
    }
    if (card.set) results.set(setNameKey(card.set, card.name), card);
    for (const face of card.card_faces ?? []) {
        if (face.name) {
            const faceKey = face.name.toLowerCase();
            if (!results.has(faceKey)) results.set(faceKey, card);
            if (card.set) {
                const setFaceKey = setNameKey(card.set, face.name);
                if (!results.has(setFaceKey)) results.set(setFaceKey, card);
            }
        }
    }
}

/** Points a card's name and face names at another printing. Keys that include a set are left alone. */
function replaceAutomaticChoice(
    results: Map<string, ScryfallApiCard>,
    previous: ScryfallApiCard,
    next: ScryfallApiCard
): void {
    const names = [previous.name, ...(previous.card_faces ?? []).map((f) => f.name)];
    for (const name of names) {
        if (!name) continue;
        const key = name.toLowerCase();
        if (results.get(key) === previous) results.set(key, next);
    }
}

/** The cards matched by name-only entries, once each. */
function automaticChoices(cardInfos: CardInfo[], results: Map<string, ScryfallApiCard>): Array<{ card: ScryfallApiCard; isToken: boolean }> {
    const seen = new Set<ScryfallApiCard>();
    const out: Array<{ card: ScryfallApiCard; isToken: boolean }> = [];
    for (const ci of cardInfos) {
        if (ci.set) continue;
        const card = results.get(ci.name.toLowerCase());
        if (!card?.name || seen.has(card)) continue;
        seen.add(card);
        out.push({ card, isToken: !!ci.isToken });
    }
    return out;
}

/** The newest printing of each named card that fits the preferences. Cards without one are left out. */
async function searchPreferredPrintings(
    names: string[],
    isToken: boolean,
    prefs: PrintingPreferences,
    language: string,
    signal?: AbortSignal
): Promise<Map<string, ScryfallApiCard>> {
    const found = new Map<string, ScryfallApiCard>();
    const filter = printingSearchFilter(prefs);
    if (!names.length || !filter) return found;
    const clauses = names.map((name) => `!"${quoteName(name)}"`).join(" OR ");
    const typeFilter = isToken ? " type:token include:extras" : "";
    const langFilter = language !== "en" ? ` lang:${language}` : "";
    const page = await scryfallGet<ScryfallList<ScryfallApiCard>>(
        "/cards/search",
        { q: `(${clauses})${typeFilter} ${filter} prefer:newest${langFilter}` },
        { signal }
    ).catch((error: unknown) => {
        // Not found and rejected queries mean no better printing
        if (error instanceof ScryfallError && !error.isOutage) return null;
        throw error;
    });
    for (const card of page?.data ?? []) {
        if (!card.name) continue;
        const key = card.name.toLowerCase();
        if (!found.has(key)) found.set(key, card);
    }
    return found;
}

/** Moves name-only matches that the preferences rule out to the newest printing that fits, if any. */
async function applyPrintingPreferences(
    cardInfos: CardInfo[],
    results: Map<string, ScryfallApiCard>,
    prefs: PrintingPreferences,
    signal: AbortSignal | undefined,
    noteFailure: (error: unknown) => void,
    hasFailed: () => boolean
): Promise<void> {
    const ruledOut = automaticChoices(cardInfos, results).filter(({ card }) => !isPreferredPrinting(card, prefs));
    for (const isToken of [false, true]) {
        const cards = ruledOut.filter((c) => c.isToken === isToken).map((c) => c.card);
        for (const batch of chunk(cards, PRINTING_BATCH_SIZE)) {
            if (hasFailed()) return;
            try {
                const better = await searchPreferredPrintings(batch.map((c) => c.name as string), isToken, prefs, "en", signal);
                for (const card of batch) {
                    const next = better.get((card.name as string).toLowerCase());
                    if (next) replaceAutomaticChoice(results, card, next);
                }
            } catch (error) {
                noteFailure(error);
            }
        }
    }
}

/** Preferred printings first, then the order of the favourite sets. */
function pickFavouritePrint(
    candidates: ScryfallApiCard[],
    preferredSets: string[],
    prefs?: PrintingPreferences
): ScryfallApiCard {
    const rank = (card: ScryfallApiCard) => {
        const setRank = card.set ? preferredSets.indexOf(card.set) : -1;
        const fits = !prefs || isPreferredPrinting(card, prefs) ? 0 : 1;
        return fits * 1000 + (setRank < 0 ? 999 : setRank);
    };
    return [...candidates].sort((a, b) => rank(a) - rank(b))[0];
}

/**
 * Looks up many cards at once: tokens through batched OR searches, the rest through POST /cards/collection.
 * Name-only matches then move to a printing that fits `printing` and `preferredSets`, when one exists.
 * For other languages the same prints are fetched in that language.
 */
export async function batchFetchCards(
    cardInfos: CardInfo[],
    language: string = "en",
    preferredSets: string[] = [],
    signal?: AbortSignal,
    printing?: PrintingPreferences
): Promise<BatchResult> {
    const results = new Map<string, ScryfallApiCard>();
    let failure: ScryfallError | undefined;
    const noteFailure = (error: unknown) => {
        if (isAbortError(error)) throw error;
        if (isOutage(error) && !failure) failure = error;
    };

    if (!cardInfos.length) return { cards: results };
    const lang = language.toLowerCase();

    // A token with a set and number is found by them, like any card
    const byTokenName = (ci: CardInfo) => !!ci.isToken && !(ci.set && ci.number);
    const tokenCards = cardInfos.filter(byTokenName);
    const regularCards = cardInfos.filter((ci) => !byTokenName(ci));

    // /cards/collection cannot filter by type, so tokens use OR searches
    for (const batch of chunk(tokenCards, TOKEN_BATCH_SIZE)) {
        if (failure) break;
        const orClauses = batch.map((ci) => `name:"${quoteName(ci.name)}"`).join(" OR ");
        try {
            const page = await scryfallGet<ScryfallList<ScryfallApiCard>>(
                "/cards/search",
                { q: `(${orClauses}) type:token include:extras`, unique: "prints" },
                { signal }
            );
            for (const card of page.data ?? []) {
                if (!card.name) continue;
                const key = card.name.toLowerCase();
                if (!results.has(key)) results.set(key, card);
            }
        } catch (error) {
            noteFailure(error);
            // Scryfall rejects queries that are too long or have odd characters: try one by one
            const rejected = error instanceof ScryfallError && error.kind === "bad-request";
            if (rejected && batch.length > 1) {
                for (const ci of batch) {
                    try {
                        const page = await scryfallGet<ScryfallList<ScryfallApiCard>>(
                            "/cards/search",
                            { q: `!"${quoteName(ci.name)}" type:token include:extras`, unique: "prints" },
                            { signal }
                        );
                        const card = page.data?.[0];
                        if (card?.name) {
                            results.set(card.name.toLowerCase(), card);
                            results.set(ci.name.toLowerCase(), card);
                        }
                    } catch (inner) {
                        noteFailure(inner);
                        if (failure) break;
                    }
                }
            }
        }
    }

    for (const batch of chunk(regularCards, COLLECTION_BATCH_SIZE)) {
        if (failure) break;
        const identifiers: CollectionIdentifier[] = batch.map((ci) => {
            if (ci.set && ci.number) return { set: ci.set.toLowerCase(), collector_number: String(ci.number) };
            if (ci.set) return { name: ci.name, set: ci.set.toLowerCase() };
            return { name: ci.name };
        });
        try {
            const response = await scryfallPost<ScryfallCollectionResponse>("/cards/collection", { identifiers }, { signal });
            for (const card of response.data ?? []) storeCard(results, card);
        } catch (error) {
            noteFailure(error);
        }
    }

    if (printing && !failure) {
        await applyPrintingPreferences(cardInfos, results, printing, signal, noteFailure, () => !!failure);
    }

    if (preferredSets.length > 0 && !failure) {
        const toUpgrade = cardInfos.filter((ci) => {
            if (ci.set) return false;
            const card = results.get(ci.name.toLowerCase());
            return !!card && !(card.set && preferredSets.includes(card.set));
        });
        const setFilter = `(${preferredSets.map((s) => `set:${s}`).join(" OR ")})`;
        for (const batch of chunk(toUpgrade, PREFERRED_SET_BATCH_SIZE)) {
            if (failure) break;
            const names = batch.map((ci) => `name:"${quoteName(ci.name)}"`).join(" OR ");
            try {
                const page = await scryfallGet<ScryfallList<ScryfallApiCard>>(
                    "/cards/search",
                    { q: `(${names}) ${setFilter} include:extras unique:prints` },
                    { signal }
                );
                const candidates = new Map<string, ScryfallApiCard[]>();
                for (const upgrade of page.data ?? []) {
                    if (!upgrade.name) continue;
                    const key = upgrade.name.toLowerCase();
                    candidates.set(key, [...(candidates.get(key) ?? []), upgrade]);
                }
                for (const [key, list] of candidates) {
                    const upgrade = pickFavouritePrint(list, preferredSets, printing);
                    const current = results.get(key);
                    if (!current) results.set(key, upgrade);
                    else if (current.set !== upgrade.set) replaceAutomaticChoice(results, current, upgrade);
                }
            } catch (error) {
                noteFailure(error);
            }
        }
    }

    if (lang !== "en" && results.size > 0 && !failure) {
        const unique = new Map<string, ScryfallApiCard>();
        for (const card of results.values()) {
            if (card.set && card.collector_number && card.lang !== lang) {
                const key = `${card.set}:${card.collector_number}`;
                if (!unique.has(key)) unique.set(key, card);
            }
        }
        for (const batch of chunk([...unique.values()], LOCALIZE_BATCH_SIZE)) {
            if (failure) break;
            const clauses = batch
                .map((c) => `(e:${c.set} cn:"${String(c.collector_number).replace(/"/g, '\\"')}")`)
                .join(" OR ");
            try {
                const page = await scryfallGet<ScryfallList<ScryfallApiCard>>(
                    "/cards/search",
                    { q: `lang:${lang} (${clauses}) include:extras`, unique: "prints" },
                    { signal }
                );
                for (const localized of page.data ?? []) {
                    // Keep English when the localized scan is missing or a placeholder
                    if (!hasPngImage(localized)) continue;
                    if (localized.image_status === "placeholder" || localized.image_status === "missing") continue;
                    if (localized.name) results.set(localized.name.toLowerCase(), localized);
                    if (localized.set && localized.collector_number) {
                        results.set(`${localized.set}:${localized.collector_number}`, localized);
                    }
                    if (localized.set && localized.name) results.set(setNameKey(localized.set, localized.name), localized);
                }
            } catch (error) {
                noteFailure(error); // not available in that language: keep English
            }
        }
    }

    return { cards: results, failure };
}

/** Tries set and number, then set and name, then name. */
export function lookupCardFromBatch(batch: Map<string, ScryfallApiCard>, cardInfo: CardInfo): ScryfallApiCard | undefined {
    if (cardInfo.set && cardInfo.number) {
        const exact = batch.get(`${cardInfo.set.toLowerCase()}:${cardInfo.number}`);
        if (exact) return exact;
    }
    if (cardInfo.set) {
        const inSet = batch.get(setNameKey(cardInfo.set, cardInfo.name));
        if (inSet) return inSet;
    }
    return batch.get(cardInfo.name.toLowerCase());
}

/** Searches the exact printing an entry asks for: its set, and its number when given. */
async function searchPrinting({ name, set, number, isToken }: CardInfo, language: string, fallbackToEnglish: boolean, signal?: AbortSignal): Promise<ScryfallApiCard[]> {
    const place = number ? `set:${set} number:${escapeColon(number)}` : `set:${set}`;
    return searchWithFallback(
        (lang) => `${place} name:"${name}"${isToken ? " type:token" : ""} include:extras unique:prints lang:${lang}`,
        language, fallbackToEnglish, signal,
    );
}

/** The printing an entry asks for by its set; undefined when the batch does not contain it. */
function printingFromBatch(batch: Map<string, ScryfallApiCard>, { name, set, number }: CardInfo): ScryfallApiCard | undefined {
    if (!set) return undefined;
    if (!number) return batch.get(setNameKey(set, name));
    const wanted = number.toLowerCase();
    return batch.get(`${set.toLowerCase()}:${number}`)
        ?? [...batch.values()].find((card) => card.set?.toLowerCase() === set.toLowerCase() && card.collector_number?.toLowerCase() === wanted);
}

/**
 * All matching cards for one query: exact print, then set and name, then name.
 * Name-only results put exact names and double-faced matches first, art series cards last.
 */
export async function getCardsWithImagesForCardInfo(
    cardInfo: CardInfo,
    unique: "art" | "prints" = "art",
    language = "en",
    fallbackToEnglish = true,
    signal?: AbortSignal
): Promise<ScryfallApiCard[]> {
    const { name, set, isToken } = cardInfo;
    const typeFilter = isToken ? " type:token" : "";
    const run = (build: (lang: string) => string) => searchWithFallback(build, language, fallbackToEnglish, signal);

    if (set) {
        const results = await searchPrinting(cardInfo, language, fallbackToEnglish, signal);
        if (results.length) return results;
    }

    const results = await run((lang) => `!"${name}"${typeFilter} include:extras unique:${unique} lang:${lang}`);

    const queryLower = name.toLowerCase();
    const score = (card: ScryfallApiCard): number => {
        let s = 0;
        const cardName = card.name?.toLowerCase() || "";
        if (cardName === queryLower) {
            s += 100;
        } else if (cardName.includes(" // ")) {
            const [front, back] = cardName.split(" // ").map((x) => x.trim());
            if (front === queryLower || back === queryLower) s += 90;
        } else if (queryLower.includes(" // ")) {
            const [front, back] = queryLower.split(" // ").map((x) => x.trim());
            if (cardName === front || cardName === back) s += 90;
        }
        if (card.layout === "art_series") s -= 50;
        return s;
    };
    return results.sort((a, b) => score(b) - score(a));
}

/** Art Series cards look like "Card // Card" with no mana value. */
function isRealCard(card: ScryfallApiCard): boolean {
    if (card.type_line === "Card // Card") return false;
    if (card.set?.startsWith("ac") && card.rarity === "common" && card.cmc === 0) return false;
    return true;
}

/**
 * The best card for a query: exact print, set and name, exact name, then a partial name match
 * for names with missing punctuation ("Conjurers Closet").
 */
export async function getCardDataForCardInfo(
    cardInfo: CardInfo,
    language = "en",
    fallbackToEnglish = true,
    signal?: AbortSignal
): Promise<ScryfallApiCard | null> {
    const { name, set, number, isToken } = cardInfo;
    if (!name) return null;
    const tokenFilter = isToken ? " type:token" : "";
    const run = (build: (lang: string) => string) => searchWithFallback(build, language, fallbackToEnglish, signal);

    if (set && number) {
        const cards = await run((lang) => `set:${set} number:${escapeColon(number)} name:"${name}" include:extras lang:${lang}`);
        if (cards.length) return cards[0];
    }
    if (set) {
        const cards = await run((lang) => `set:${set} name:"${name}" include:extras unique:prints lang:${lang}`);
        if (cards.length) return cards[0];
    }

    // No include:extras here: it would match Art Series cards
    const exact = (await run((lang) => `!"${name}" unique:art order:released lang:${lang}${tokenFilter}`)).filter(isRealCard);
    if (exact.length) return exact[0];

    const fuzzy = (await run((lang) => `name:"${name}" unique:art order:released lang:${lang}${tokenFilter}`)).filter(isRealCard);
    return fuzzy[0] || null;
}

/** Scryfall's typo-tolerant name lookup. Null when nothing or more than one card matches. */
export async function getCardByFuzzyName(name: string, signal?: AbortSignal): Promise<ScryfallApiCard | null> {
    try {
        return await scryfallGet<ScryfallApiCard>("/cards/named", { fuzzy: name }, { signal });
    } catch (error) {
        if (error instanceof ScryfallError && !error.isOutage) return null;
        throw error;
    }
}

export interface ResolveCardsOptions {
    /** For entries without their own `language`. */
    language?: string;
    /** Set codes to prefer for name-only entries. */
    preferredSets?: string[];
    /** Which printing a name-only entry gets. */
    printing?: Partial<PrintingPreferences>;
    signal?: AbortSignal;
    /**
     * `query` is the entry as passed in. `printingNotFound`: the requested printing does not exist and
     * this is the one the name alone finds. Awaited, so cards arrive one at a time.
     */
    onCard: (card: ScryfallCard, query: CardInfo, printingNotFound?: true) => void | Promise<void>;
    /** `message` is ready to show on the card. */
    onError: (query: CardInfo, message: string) => void | Promise<void>;
    /** Called after every entry, found or not. */
    onProgress?: (processed: number, total: number) => void;
}

/** Moves a card found by a fallback search to a printing that fits, in the entry's language, else English. */
async function withPreferredPrinting(
    card: ScryfallApiCard,
    isToken: boolean,
    prefs: PrintingPreferences,
    language: string,
    signal?: AbortSignal
): Promise<ScryfallApiCard> {
    if (!card.name || isPreferredPrinting(card, prefs)) return card;
    const key = card.name.toLowerCase();
    let better = (await searchPreferredPrintings([card.name], isToken, prefs, language, signal)).get(key);
    if (!better && language !== "en") {
        better = (await searchPreferredPrintings([card.name], isToken, prefs, "en", signal)).get(key);
    }
    return better ?? card;
}

/**
 * Resolves decklist entries in order, reporting each as soon as it is known.
 * Batches first, then a search for what they miss, then Scryfall's fuzzy match for misspelt names.
 * After an outage the remaining entries fail at once instead of retrying. Returns quietly when the signal aborts.
 */
export async function resolveCards(cardInfos: CardInfo[], options: ResolveCardsOptions): Promise<void> {
    const { signal, onCard, onError, onProgress } = options;
    const defaultLanguage = (options.language || "en").toLowerCase();
    const preferredSets = (options.preferredSets ?? []).filter((s) => typeof s === "string" && s.length >= 3 && s.length <= 5);
    const printing = resolvePrintingPreferences(options.printing);
    const queries = normalizeCardInfos(cardInfos, defaultLanguage);
    const total = queries.length;
    let processed = 0;
    let outage: ScryfallError | undefined;

    const deliver = async (fn: () => void | Promise<void>) => {
        try {
            await fn();
        } catch (error) {
            console.error("[Scryfall] Card handler failed:", error);
        }
    };

    try {
        for (let start = 0; start < queries.length; start += COLLECTION_BATCH_SIZE) {
            if (signal?.aborted) return;
            const group = queries.slice(start, start + COLLECTION_BATCH_SIZE);

            // One batch per language, so the same name can come in two languages
            const batches = new Map<string, Map<string, ScryfallApiCard>>();
            const languages = [...new Set(group.map((ci) => ci.language as string).filter(isScryfallLanguage))];
            for (const language of languages) {
                if (outage) break;
                const result = await batchFetchCards(
                    group.filter((ci) => ci.language === language),
                    language,
                    preferredSets,
                    signal,
                    printing
                );
                batches.set(language, result.cards);
                outage = result.failure;
            }

            // Printings missing from the batches are searched one by one, then looked up by name alone
            const printings = new Map<CardInfo, ScryfallApiCard>();
            const byNameAlone = new Map<CardInfo, CardInfo>();
            for (const ci of group) {
                const language = ci.language as string;
                if (!ci.set || !isScryfallLanguage(language)) continue;
                let print = printingFromBatch(batches.get(language) ?? new Map(), ci);
                if (!print && !outage) {
                    if (signal?.aborted) return;
                    try {
                        print = (await searchPrinting(ci, language, true, signal))[0];
                        if (!print) byNameAlone.set(ci, { ...ci, set: undefined, number: undefined });
                    } catch (error) {
                        if (isAbortError(error)) throw error;
                        if (isOutage(error)) outage = error;
                    }
                }
                if (print) printings.set(ci, print);
            }
            for (const language of new Set([...byNameAlone.values()].map((ci) => ci.language as string))) {
                if (outage) break;
                const result = await batchFetchCards([...byNameAlone.values()].filter((ci) => ci.language === language), language, preferredSets, signal, printing);
                // Separate key: names in the first batch may point at printings that other entries asked for
                batches.set(`${language} by name alone`, result.cards);
                outage = result.failure;
            }

            for (let i = 0; i < group.length; i++) {
                if (signal?.aborted) return;
                processed++;
                const asked = group[i];
                const entry = cardInfos[start + i];
                const language = asked.language as string;
                /** The entry, or its name alone when its printing does not exist */
                const ci = byNameAlone.get(asked) ?? asked;
                let isAnother = ci !== asked;

                if (!isScryfallLanguage(language)) {
                    await deliver(() => onError(entry, unknownLanguageMessage(language)));
                    onProgress?.(processed, total);
                    continue;
                }

                let card = ci.set
                    ? printings.get(asked)
                    : lookupCardFromBatch(batches.get(isAnother ? `${language} by name alone` : language) ?? new Map(), ci);

                if (!card && !outage) {
                    try {
                        card = (await getCardsWithImagesForCardInfo(ci, "art", language, true, signal))[0];
                        if (card && !ci.set) card = await withPreferredPrinting(card, !!ci.isToken, printing, language, signal);
                    } catch (error) {
                        if (isAbortError(error)) throw error;
                        if (isOutage(error)) outage = error;
                    }
                }

                if (!card && !outage && !ci.isToken) {
                    try {
                        card = (await getCardByFuzzyName(ci.name, signal)) ?? undefined;
                        if (card && isAnother) {
                            // The printing may exist under the corrected name
                            const [print] = await searchPrinting({ ...asked, name: card.name ?? ci.name }, language, true, signal);
                            if (print) isAnother = false;
                            card = print ?? await withPreferredPrinting(card, false, printing, language, signal);
                        } else if (card && !ci.set) {
                            card = await withPreferredPrinting(card, false, printing, language, signal);
                        }
                    } catch (error) {
                        if (isAbortError(error)) throw error;
                        if (isOutage(error)) outage = error;
                    }
                }

                if (card) {
                    // Set and number come from the printing found, not from the entry
                    const built = buildCardResponse(ci.name, undefined, undefined, card, language);
                    if (built.imageUrls.length > 0) {
                        await deliver(() => (isAnother ? onCard(built, entry, true) : onCard(built, entry)));
                    } else {
                        await deliver(() => onError(entry, RESOLVE_MESSAGES.noImages));
                    }
                } else {
                    await deliver(() => onError(entry, outage ? messageForError(outage) : RESOLVE_MESSAGES.notFound));
                }

                onProgress?.(processed, total);
            }
        }
    } catch (error) {
        if (isAbortError(error)) return;
        throw error;
    }
}

/** Card data for many names at once, keyed by both the lowercase query name and the lowercase canonical name. */
export async function fetchCardsMetadata(
    cardNames: string[],
    signal?: AbortSignal
): Promise<Map<string, ScryfallCard>> {
    const results = new Map<string, ScryfallCard>();
    if (!cardNames.length) return results;

    const queries = normalizeCardInfos(cardNames.map((name) => ({ name })), "en");
    try {
        const { cards: batch, failure } = await batchFetchCards(queries, "en", [], signal);
        for (const ci of queries) {
            let card = lookupCardFromBatch(batch, ci);
            if (!card && !failure) {
                try {
                    card = (await getCardsWithImagesForCardInfo(ci, "art", "en", true, signal))[0];
                } catch (error) {
                    if (isAbortError(error)) throw error;
                }
            }
            if (card) {
                const built = buildCardResponse(ci.name, ci.set, ci.number, card, "en");
                results.set(ci.name.toLowerCase(), built);
                if (built.name) results.set(built.name.toLowerCase(), built);
            }
        }
    } catch (error) {
        if (isAbortError(error)) throw error;
        console.error("[Scryfall] Metadata lookup failed:", error);
    }
    return results;
}

export interface EnrichedCard {
    name: string;
    set?: string;
    number?: string;
    colors?: string[];
    mana_cost?: string;
    cmc?: number;
    type_line?: string;
    rarity?: string;
    lang?: string;
    layout?: string;
    card_faces?: Array<{
        name: string;
        type_line?: string;
        mana_cost?: string;
        colors?: string[];
        image_uris?: { large?: string; normal?: string; png?: string };
    }>;
    token_parts?: TokenPart[];
}

function toEnrichedCard(query: { name: string; set?: string; number?: string }, data: ScryfallApiCard): EnrichedCard {
    let colors = data.colors;
    let mana_cost = data.mana_cost;
    if ((!colors || !mana_cost) && data.card_faces && data.card_faces.length > 0) {
        if (!colors) colors = data.card_faces[0].colors;
        if (!mana_cost) mana_cost = data.card_faces[0].mana_cost;
    }
    return {
        name: data.name ?? query.name,
        set: data.set || query.set,
        number: data.collector_number || query.number,
        colors,
        mana_cost,
        cmc: data.cmc,
        type_line: data.type_line,
        rarity: data.rarity,
        lang: data.lang,
        layout: data.layout,
        card_faces: data.card_faces?.map((f) => ({
            name: f.name || "",
            type_line: f.type_line,
            mana_cost: f.mana_cost,
            colors: f.colors,
            image_uris: f.image_uris,
        })),
        token_parts: extractTokenParts(data),
    };
}

const looseName = (name: string) => name.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();

/** Metadata for cards already in a project: one entry per input, null when not found. Outages throw so the caller can retry. */
export async function enrichCards(
    cards: Array<{ name: string; set?: string; number?: string; isToken?: boolean }>,
    signal?: AbortSignal
): Promise<(EnrichedCard | null)[]> {
    if (!cards.length) return [];

    const { cards: batch, failure } = await batchFetchCards(
        cards.map((c) => ({ name: c.name, set: c.set, number: c.number })),
        "en",
        [],
        signal
    );
    if (failure) throw failure;

    const results: (EnrichedCard | null)[] = [];
    const missing: number[] = [];

    cards.forEach((card, i) => {
        let found = card.set && card.number ? batch.get(`${card.set.toLowerCase()}:${card.number}`) : undefined;
        if (!found) found = batch.get(card.name.toLowerCase());

        // Names that only loosely match (MPC spellings) get a proper search instead
        if (found?.name) {
            const queryNorm = looseName(card.name);
            const faceNames = found.card_faces?.map((f) => looseName(f.name || "")) ?? [];
            if (looseName(found.name) !== queryNorm && !faceNames.includes(queryNorm)) found = undefined;
        }

        if (found) {
            results[i] = toEnrichedCard(card, found);
        } else {
            results[i] = null;
            missing.push(i);
        }
    });

    for (const i of missing) {
        const card = cards[i];
        try {
            const data = await getCardDataForCardInfo(
                { name: card.name, set: card.set, number: card.number, isToken: card.isToken },
                "en",
                true,
                signal
            );
            results[i] = data ? toEnrichedCard(card, data) : null;
        } catch (error) {
            if (isAbortError(error)) throw error;
            if (isOutage(error)) throw error;
            results[i] = null;
        }
    }

    return results;
}

export interface CardTokens {
    name: string;
    /** Undefined when the card was not found; [] when it has no tokens. */
    token_parts?: TokenPart[];
}

/** Outages throw. */
export async function fetchTokenParts(
    cards: Array<{ name: string; set?: string; number?: string }>,
    signal?: AbortSignal
): Promise<CardTokens[]> {
    if (!cards.length) return [];
    const { cards: batch, failure } = await batchFetchCards(
        cards.map((c) => ({ name: c.name, set: c.set, number: c.number })),
        "en",
        [],
        signal
    );
    if (failure) throw failure;

    return cards.map((card) => {
        let found = card.set && card.number ? batch.get(`${card.set.toLowerCase()}:${card.number}`) : undefined;
        if (!found) found = batch.get(card.name.toLowerCase());
        return found
            ? { name: found.name || card.name, token_parts: extractTokenParts(found) }
            : { name: card.name };
    });
}
