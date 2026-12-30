import type { CardInfo, ScryfallCard, PrintInfo, TokenPart } from "../../../../shared/types";
import {
    RESOLVE_MESSAGES, autocomplete, clearScryfallCache, constructScryfallQuery, enrichCards, fetchCardWithPrints, fetchCardsMetadata, fetchScryfallSets, fetchTokenParts,
    getCardByName, getCardBySetAndNumber, getPrints, outageMessage, resolveCards, searchCards,
} from "@/data/scryfall";
// Used at load time, so imported from their own files: tests that mock "@/data/scryfall" can still load this module
import { SCRYFALL_LANGUAGES } from "@/data/scryfall/languages";
import { DEFAULT_PRINTING_PREFERENCES } from "@/data/scryfall/printing";
import { extractCardInfo } from "@/helpers/cardInfoHelper";
import { hasIncompleteTagSyntax } from "@/helpers/importParsers";
import { extractArchidektDeckId, extractCardsFromDeck as cardsOfArchidektDeck, fetchArchidektDeck, isArchidektUrl } from "@/helpers/archidektApi";
import { extractCardsFromDeck as cardsOfMoxfieldDeck, extractMoxfieldDeckId, fetchMoxfieldDeck, isMoxfieldUrl } from "@/helpers/moxfieldApi";
import type {
    CardData, CardFields, Catalogue, GameModule, ListFormat, ListImporter, ListLine, ListReading, PictureSource, Printing, Resolution,
    ResolveContext, ResolveFailure, SearchContext,
} from "../types";
import { CatalogueUnavailable } from "../shared/failures";
import { readForgiving } from "../shared/forgivingList";
import { isAbortError } from "../shared/pacedClient";
import { MTG, SCRYFALL, mtgIdentity } from "./description";

const [scryfallInfo, mpcInfo] = mtgIdentity.sources;

/** Only English printings are listed; other languages are requested on a list line. */
const PRINTINGS_LANGUAGE = "en";

/** The Scryfall card each printing was made from; the import pipeline needs it. */
const cardBehind = new WeakMap<Printing, ScryfallCard>();

/** Undefined for a printing that was not made from a Scryfall card. */
export function scryfallCardOf(print: Printing): ScryfallCard | undefined {
    return cardBehind.get(print);
}

const printingId = (set: string, number: string) => `${set}/${number}`;

export function toPrinting(card: ScryfallCard, fallbackLang = "en"): Printing {
    const faces = card.card_faces && card.card_faces.length > 1 ? card.card_faces : undefined;
    const facePictures = faces?.every((face) => !!face.imageUrl)
        ? faces.map((face) => ({ full: face.imageUrl as string, thumb: face.thumbnailUrl }))
        : undefined;
    const print: Printing = {
        ref: { game: MTG, source: SCRYFALL, id: printingId(card.set ?? "", card.number ?? "") },
        name: card.name,
        set: card.set ?? "",
        number: card.number ?? "",
        lang: card.lang ?? fallbackLang,
        released: card.released_at,
        rarity: card.rarity,
        faces: faces?.map((face) => ({ name: face.name })),
        pictures: facePictures ?? (card.imageUrls?.[0] ? [{ full: card.imageUrls[0] }] : undefined),
        attributes: {
            colors: card.colors,
            cmc: card.cmc,
            type_line: card.type_line,
            mana_cost: card.mana_cost,
            layout: card.layout,
        },
    };
    cardBehind.set(print, card);
    return print;
}

function printingOfPrint(name: string, print: PrintInfo, fallbackLang: string): Printing {
    return {
        ref: { game: MTG, source: SCRYFALL, id: `${print.set}/${print.number}` },
        name: print.faceName ?? name,
        set: print.set,
        number: print.number,
        lang: print.lang ?? fallbackLang,
        rarity: print.rarity,
        pictures: [{ full: print.imageUrl, thumb: print.thumbnailUrl }],
        attributes: {},
    };
}

/** The data module returns one entry per face, the two faces of a printing next to each other: merges them into one printing. */
function printingsOfPrints(name: string, prints: readonly PrintInfo[], fallbackLang: string): Printing[] {
    const out: Printing[] = [];
    let before: PrintInfo | undefined;
    for (const print of prints) {
        const front = out[out.length - 1];
        const otherFace = !!before && !!front && !!before.faceName && !!print.faceName && before.faceName !== print.faceName
            && before.set === print.set && before.number === print.number && before.lang === print.lang && (front.pictures?.length ?? 0) === 1;
        if (otherFace) {
            out[out.length - 1] = {
                ...front,
                faces: [{ name: before!.faceName! }, { name: print.faceName! }],
                pictures: [...(front.pictures ?? []), { full: print.imageUrl, thumb: print.thumbnailUrl }],
            };
        } else {
            out.push(printingOfPrint(name, print, fallbackLang));
        }
        before = print;
    }
    return out;
}

function toCard(print: Printing): CardFields {
    const card = cardBehind.get(print);
    const text = (key: string) => (typeof print.attributes[key] === "string" ? (print.attributes[key] as string) : undefined);
    const colors = print.attributes.colors;
    const typeLine = card?.type_line ?? text("type_line");
    return {
        name: print.name,
        set: print.set || undefined,
        number: print.number || undefined,
        lang: print.lang,
        colors: card?.colors ?? (Array.isArray(colors) ? [...colors] : undefined),
        cmc: card?.cmc ?? (typeof print.attributes.cmc === "number" ? print.attributes.cmc : undefined),
        type_line: typeLine,
        rarity: print.rarity,
        mana_cost: card?.mana_cost ?? text("mana_cost"),
        token_parts: card?.token_parts,
        needs_token: card?.needs_token,
        isToken: typeLine?.toLowerCase().includes("token") || undefined,
        game: MTG,
        source: SCRYFALL,
        // Set and number alone mean the English card; other languages need a reference such as "sta/1/ja"
        ref: print.lang && print.lang !== PRINTINGS_LANGUAGE && print.set && print.number ? `${print.ref.id}/${print.lang}` : undefined,
    };
}

const list: ListFormat = {
    placeholder: "1x Sol Ring\n2x Swamp\nFor a specific art use set code and collector number:\nSol Ring (C19) 221",
    formats: [
        { label: "Quantity and name", examples: ["4 Lightning Bolt", "4x Lightning Bolt"] },
        { label: "Set and collector number", examples: ["Sol Ring (C21) 263", "Sol Ring [C21] {263}"] },
        { label: "Token", examples: ["t:Treasure"] },
        { label: "Language, also after a set", examples: ["Sol Ring lang:fr", "Sol Ring (C21) 263 l:ja"] },
    ],
    sections: ["Mainboard", "Sideboard", "Maybeboard", "Commander", "Companion", "Tokens"],
    read: readForgiving,
};

interface DeckCard {
    name: string;
    set?: string;
    number?: string;
    quantity: number;
    category: string;
    isToken?: boolean;
}

function sectionOf(category: string): string {
    return category ? category.charAt(0).toUpperCase() + category.slice(1).toLowerCase() : "Mainboard";
}

function deckReading(cards: readonly DeckCard[]): ListReading {
    return {
        lines: cards.map(({ name, set, number, quantity, category, isToken }) => ({
            raw: name, asked: name, quantity, name, set, number, section: sectionOf(category), ...(isToken ? { token: true } : {}),
        })),
        leftOut: [],
    };
}

function deckId(url: string, extract: (url: string) => string | null, site: string): string {
    const id = extract(url);
    if (!id) throw new Error(`This is not a list link from ${site}.`);
    return id;
}

/** Both sites are fetched through the Deckcut server, not with the fetch tools passed to `read`. */
const listImporters: readonly ListImporter[] = [
    {
        id: "archidekt", name: "Archidekt", site: "https://archidekt.com", needsServer: true,
        matches: (url) => isArchidektUrl(url),
        read: async (url) => deckReading(cardsOfArchidektDeck(await fetchArchidektDeck(deckId(url, extractArchidektDeckId, "Archidekt")))),
    },
    {
        id: "moxfield", name: "Moxfield", site: "https://moxfield.com", needsServer: true,
        matches: (url) => isMoxfieldUrl(url),
        read: async (url) => deckReading(cardsOfMoxfieldDeck(await fetchMoxfieldDeck(deckId(url, extractMoxfieldDeckId, "Moxfield")))),
    },
];

function toCardInfo(line: ListLine): CardInfo {
    return {
        name: line.name,
        set: line.set,
        number: line.number,
        quantity: line.quantity,
        language: line.lang,
        isToken: line.token,
    };
}

function failureOf(message: string): { unavailable: boolean; reason: ResolveFailure } {
    if (message === RESOLVE_MESSAGES.network) return { unavailable: true, reason: { kind: "network", message } };
    if (message === RESOLVE_MESSAGES.rateLimited) return { unavailable: true, reason: { kind: "busy", message } };
    if (message === RESOLVE_MESSAGES.server) return { unavailable: true, reason: { kind: "server", message } };
    if (message === RESOLVE_MESSAGES.noImages) return { unavailable: false, reason: { kind: "no-picture", message } };
    if (message === RESOLVE_MESSAGES.notFound) return { unavailable: false, reason: { kind: "not-found", message } };
    return { unavailable: false, reason: { kind: "bad-language", message } };
}

/** Turns the per-card callbacks of resolveCards into an async iterable. */
async function* resolve(lines: readonly ListLine[], context: ResolveContext): AsyncIterable<Resolution> {
    const infos = lines.map(toCardInfo);
    const lineOf = new Map<CardInfo, ListLine>(infos.map((info, i) => [info, lines[i]]));
    const ready: Resolution[] = [];
    let wake: (() => void) | undefined;
    let finished = false;
    let crash: unknown;
    const push = (resolution: Resolution) => {
        ready.push(resolution);
        wake?.();
    };

    void resolveCards(infos, {
        language: context.lang,
        preferredSets: [...context.preferredSets],
        printing: {
            excludeDigital: context.options.excludeDigital ?? DEFAULT_PRINTING_PREFERENCES.excludeDigital,
            includePromos: context.options.includePromos ?? DEFAULT_PRINTING_PREFERENCES.includePromos,
        },
        signal: context.signal,
        onCard: (card, query, printingNotFound) => {
            const line = lineOf.get(query);
            if (line) push({ line, status: "found", print: toPrinting(card, context.lang), ...(printingNotFound ? { printingNotFound } : {}) });
        },
        onError: (query, message) => {
            const line = lineOf.get(query);
            if (!line) return;
            const { unavailable, reason } = failureOf(message);
            push({ line, status: unavailable ? "unavailable" : "not-found", reason });
        },
    }).then(
        () => { finished = true; wake?.(); },
        (error: unknown) => { crash = error; finished = true; wake?.(); },
    );

    for (; ;) {
        while (ready.length > 0) yield ready.shift() as Resolution;
        if (finished) break;
        await new Promise<void>((resolveWait) => { wake = resolveWait; });
        wake = undefined;
    }
    if (crash) throw crash;
}

const SEARCH_MODE = "prints";

/** Exact name first, then names that start with the text, then names with a word that does, then alphabetical. */
function byRelevance(typed: string): (a: ScryfallCard, b: ScryfallCard) => number {
    const wanted = typed.toLowerCase();
    const wordStart = new RegExp(`\\b${wanted.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i");
    return (a, b) => {
        const aName = a.name.toLowerCase();
        const bName = b.name.toLowerCase();

        const aExact = aName === wanted;
        const bExact = bName === wanted;
        if (aExact && !bExact) return -1;
        if (bExact && !aExact) return 1;

        const aStarts = aName.startsWith(wanted);
        const bStarts = bName.startsWith(wanted);
        if (aStarts && !bStarts) return -1;
        if (bStarts && !aStarts) return 1;

        const aWord = wordStart.test(aName);
        const bWord = wordStart.test(bName);
        if (aWord && !bWord) return -1;
        if (bWord && !aWord) return 1;

        return aName.localeCompare(bName);
    };
}

/** Null when the error is not an outage, which means "no such card". */
function unavailable(error: unknown): CatalogueUnavailable | null {
    const message = outageMessage(error);
    return message ? new CatalogueUnavailable(failureOf(message).reason) : null;
}

/**
 * Accepts a name, a name with a set, a set and number ("Sol Ring (C21) 263"), or Scryfall syntax.
 * Throws on abort and on outages; any other error gives an empty result.
 */
async function search(query: string, context: SearchContext): Promise<Printing[]> {
    const typed = query.trim();
    if (typed.length < 2) return [];
    const mode = context.choices?.mode ?? SEARCH_MODE;
    const { name, set, number } = extractCardInfo(typed);

    try {
        if (set && number) {
            const card = await getCardBySetAndNumber(set, number, { signal: context.signal });
            if (!card || (name && !card.name.toLowerCase().includes(name.toLowerCase()))) return [];
            // Faces are left out on purpose: the result is shown as a single card
            return [toPrinting({
                name: card.name, set: card.set, number: card.number, imageUrls: card.imageUrls, lang: card.lang,
                cmc: card.cmc, type_line: card.type_line, rarity: card.rarity,
            }, context.lang)];
        }
        const text = set && name ? `!"${name}" set:${set} unique:${mode}` : constructScryfallQuery(query, mode);
        if (!text) return [];
        const cards = await searchCards(text, { signal: context.signal });
        return cards.sort(byRelevance(name || typed)).map((card) => toPrinting(card, context.lang));
    } catch (error) {
        if (isAbortError(error)) throw error;
        const outage = unavailable(error);
        if (outage) throw outage;
        return [];
    }
}

async function printings(name: string, context: ResolveContext): Promise<Printing[]> {
    const prints = await getPrints(name, PRINTINGS_LANGUAGE, context.signal);
    return printingsOfPrints(name, prints, PRINTINGS_LANGUAGE);
}

/** Best match for a mistyped name: the first printing of the card with that exact name, else of the first card found. */
async function closest(name: string, context: ResolveContext): Promise<Printing | null> {
    const card = await fetchCardWithPrints(name, false, true);
    if (!card) return null;
    const first = card.prints?.[0];
    return first ? printingOfPrint(card.name, { ...first, faceName: undefined }, PRINTINGS_LANGUAGE) : toPrinting(card, context.lang);
}

/** Adds faces, colours, cost and tokens. The language must be passed: without one Scryfall returns the English card. */
async function complete(print: Printing, context: ResolveContext): Promise<Printing> {
    if (!print.set || !print.number) return print;
    try {
        const card = await getCardBySetAndNumber(print.set, print.number, {
            signal: context.signal,
            ...(print.lang && print.lang !== PRINTINGS_LANGUAGE ? { lang: print.lang } : {}),
        });
        if (!card) throw new Error(`Card not found: ${print.name}`);
        return toPrinting(print.lang ? { ...card, lang: print.lang } : card, context.lang);
    } catch (error) {
        throw unavailable(error) ?? error;
    }
}

/** Layouts with a second face, or a second part with its own card text */
const TWO_PART_LAYOUTS = ["transform", "modal_dfc", "mdfc", "double_faced_token", "flip", "adventure"];

async function enrich(cards: readonly { name: string; set?: string; number?: string }[], signal?: AbortSignal): Promise<(CardData | null)[]> {
    const found = await enrichCards(cards.map(({ name, set, number }) => ({ name, set, number })), signal);
    return cards.map((_card, index) => {
        const card = found[index];
        if (!card?.name) return null;
        const { name, set, number, lang, colors, cmc, type_line, rarity, mana_cost, token_parts, layout, card_faces } = card;
        return {
            name, set, number, lang, colors, cmc, type_line, rarity, mana_cost, token_parts,
            ...(card_faces && card_faces.length >= 2 && layout && TWO_PART_LAYOUTS.includes(layout) ? {
                faces: card_faces.slice(0, 2).map((face) => ({
                    name: face.name,
                    type_line: face.type_line,
                    mana_cost: face.mana_cost,
                    colors: face.colors,
                    picture: face.image_uris?.large || face.image_uris?.png || face.image_uris?.normal,
                })),
            } : {}),
        };
    });
}

/** Token addresses look like "…/cards/t2xm/4". */
function printOfTokenAddress(uri?: string): { set?: string; number?: string } {
    if (!uri) return {};
    try {
        const parts = new URL(uri).pathname.split("/").filter(Boolean);
        const at = parts.indexOf("cards");
        if (at >= 0 && parts[at + 1] && parts[at + 2]) return { set: parts[at + 1], number: parts[at + 2] };
    } catch {
        // Not a URL: the token is looked up by name
    }
    return {};
}

function tokenLine(token: TokenPart): ListLine {
    return { raw: token.name, quantity: 1, name: token.name, token: true, ...printOfTokenAddress(token.uri) };
}

const catalogue: Catalogue = {
    sharedNames: "first",
    offline: "cached-answers",
    forget: () => clearScryfallCache(),
    search,
    unfinished: (query) => hasIncompleteTagSyntax(query),
    searchHint: ["Supports ", { label: "Scryfall syntax", url: "https://scryfall.com/docs/syntax" }, "."],
    suggest: (prefix, signal) => autocomplete(prefix, signal),
    resolve,
    resolveList: (entries, options) => resolveCards(entries, {
        ...options,
        onError: (query, message) => options.onError(query, message, failureOf(message).unavailable),
    }),
    cardData: (...asked) => fetchCardsMetadata(...asked),
    enrich,
    printingId,
    tokens: (...asked) => fetchTokenParts(...asked),
    identify: (...asked) => getCardByName(...asked),
    printings,
    closest,
    complete,
    sets: async (_lang, signal) => (await fetchScryfallSets(signal)).map((set) => ({
        id: set.code,
        name: set.name,
        released: set.released_at,
        cardCount: set.card_count,
        digital: set.digital,
        icon: set.icon_svg_uri,
    })),
    related: async (cards, signal) => {
        const seen = new Set<string>();
        const lines: ListLine[] = [];
        for (const card of await fetchTokenParts(cards.map((c) => ({ name: c.name, set: c.set, number: c.number })), signal)) {
            for (const token of card.token_parts ?? []) {
                const key = token.name.toLowerCase();
                if (!token.name || seen.has(key)) continue;
                seen.add(key);
                lines.push(tokenLine(token));
            }
        }
        return lines;
    },
};

const scryfall: PictureSource = {
    ...scryfallInfo,
    pictureUrl: (print, size, face = 0) => {
        const picture = print.pictures?.[face];
        if (!picture) return null;
        return size === "thumb" ? picture.thumb ?? picture.full : picture.full;
    },
    filters: [
        { id: "set", label: "Set", field: "set", control: "set-list", options: "from-results", remembered: true },
        {
            id: "mode", label: "Mode", field: "mode", control: "choice", scope: "search", initial: SEARCH_MODE,
            options: [
                { value: "cards", label: "Cards", description: "Unique cards only" },
                { value: "prints", label: "Prints", description: "All prints/versions" },
            ],
            remembered: true,
        },
    ],
    sorts: [
        { id: "released", label: "Release Date", field: "released", firstDirection: "desc" },
        { id: "name", label: "Set Name", field: "setName", firstDirection: "asc" },
    ],
};

/** Searched separately (hooks/useMpcSearch.ts), so printings have no MPC picture. */
const mpc: PictureSource = {
    ...mpcInfo,
    pictureUrl: () => null,
    filters: [
        { id: "dpi", label: "DPI", field: "dpi", control: "range", options: "from-results", remembered: true },
        { id: "tags", label: "Tags", field: "tags", control: "chips", options: "from-results", remembered: true },
        { id: "source", label: "Source", field: "sourceName", control: "chips", options: "from-results", remembered: true },
    ],
    sorts: [
        { id: "name", label: "Name", field: "name", firstDirection: "asc" },
        { id: "dpi", label: "DPI", field: "dpi", firstDirection: "desc" },
        { id: "source", label: "Source", field: "sourceName", firstDirection: "asc" },
    ],
};

export const mtgModule: GameModule = {
    ...mtgIdentity,
    sources: [scryfall, mpc],
    list,
    catalogue,
    pageFilters: [
        { id: "cardTypes", label: "Card Types", field: "type_line", control: "chips", options: "from-results" },
        { id: "categories", label: "Deck Categories", field: "category", control: "chips", options: "from-results" },
        { id: "manaValue", label: "Mana Value", field: "cmc", control: "range", options: "from-results" },
        {
            id: "colors", label: "Colors", field: "colors", control: "icons",
            options: [
                { value: "W", label: "White" }, { value: "U", label: "Blue" }, { value: "B", label: "Black" },
                { value: "R", label: "Red" }, { value: "G", label: "Green" }, { value: "C", label: "Colorless" },
                { value: "M", label: "Multicolor" },
            ],
        },
        { id: "matchType", label: "Match Type", field: "matchType", control: "toggle", options: [{ value: "partial", label: "Partial" }, { value: "exact", label: "Exact" }] },
    ],
    pageSorts: [
        { id: "manual", label: "Manual", field: "order", firstDirection: "asc" },
        { id: "name", label: "Name", field: "name", firstDirection: "asc" },
        { id: "type", label: "Type", field: "type_line", firstDirection: "asc" },
        { id: "cmc", label: "Mana Value", field: "cmc", firstDirection: "asc" },
        { id: "color", label: "Color", field: "colors", firstDirection: "asc" },
        { id: "rarity", label: "Rarity", field: "rarity", firstDirection: "asc" },
    ],
    capabilities: {
        tokens: true,
        twoFaced: true,
        languages: Object.entries(SCRYFALL_LANGUAGES).map(([code, label]) => ({ code, label })),
        languageHelp: { label: "language code", url: "https://scryfall.com/docs/api/languages" },
        printingOptions: [
            {
                id: "excludeDigital",
                label: "Exclude digital printings",
                hint: "Skips printings made only for Arena or MTGO when a paper one exists. Lines with a set are never changed.",
                default: DEFAULT_PRINTING_PREFERENCES.excludeDigital,
            },
            {
                id: "includePromos",
                label: "Include promotional printings",
                hint: "When off, promo printings are avoided if another printing exists. Lines with a set are never changed.",
                default: DEFAULT_PRINTING_PREFERENCES.includePromos,
            },
        ],
        listImporters,
        pictureListImport: {
            label: "Import MPC XML",
            description: "A list of pictures saved from MPC Autofill",
            accept: ".xml,.txt,.csv,.log,text/xml,text/plain",
            needsServer: true,
        },
        tips: [
            {
                id: "community-pictures",
                needsServer: false,
                segments: ["Download images from ", { label: "MPC Autofill", url: "https://mpcfill.com" }],
            },
        ],
    },
    toCard,
};
