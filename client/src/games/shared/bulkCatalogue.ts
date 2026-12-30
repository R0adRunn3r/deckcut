/**
 * The Catalogue of a game that is downloaded whole, shared by all of them. It never picks one of several cards: when a
 * name, number or code is shared, or a line's name and number are of different cards, the answer is all of them.
 */
import type { CardOption, TokenPart } from "../../../../shared/types";
import type { AttributeValue, BulkRules, Catalogue, KnownCard, ListLine, PictureSourceInfo, Printing, Resolution, ResolveContext, SetInfo } from "../types";
import { CatalogueUnavailable, failure } from "./failures";
import type { LineRead } from "./listReader";
import { indexNames, looseKey, nameKey, type NameIndex } from "./names";
import { openBulk } from "./openBulk";

/** A card as a module describes it. */
export interface CatalogueCard {
    /** The full name (Printing.name), unique in the game except for true twins, which the user chooses between */
    name: string;
    /** The name without the part that makes it unique, even if only one card has it. Absent when it equals `name`. */
    shared?: string;
    /** Other names it is found by. A card found by one with a language is given in that language. */
    aliases?: readonly (string | { text: string; lang: string })[];
    /** Every printing that has a picture, the usual one first; at least one */
    printings: readonly Printing[];
    /** Other codes a line can name it by, as `ref` or as `number`; several cards may share one */
    codes?: readonly string[];
    /** The names (CatalogueCard.name) of the tokens it makes */
    makes?: readonly string[];
}

export interface BulkCatalogueOptions<R> {
    rules: BulkRules<R>;
    /** The game's catalogue source */
    source: PictureSourceInfo;
    /** Turns the records into cards and sets. Runs once per copy, on the main thread. */
    build(records: readonly R[]): { cards: readonly CatalogueCard[]; sets: readonly SetInfo[] };
    /** The module's line reader, used to read a card's original text again */
    line(text: string): LineRead | null;
    /** Of the cards that share a line's name, those its variant means; all of them when it has none */
    narrow?(line: ListLine, among: readonly CatalogueCard[]): readonly CatalogueCard[];
    /** Cards to offer for a line that nothing matches */
    offers?(line: ListLine, names: NameIndex<CatalogueCard>): readonly CatalogueCard[];
    /** The printing with its name and pictures in another language; unchanged when it has none */
    inLanguage?(print: Printing, lang: string): Printing;
    /** Cards make tokens (CatalogueCard.makes). Declared here because it must be known before the records are loaded. */
    tokens?: boolean;
}

const MOST_FOUND = 400;
const MOST_SUGGESTED = 20;

interface Place {
    card: CatalogueCard;
    print: Printing;
}

interface Index {
    cards: readonly CatalogueCard[];
    sets: readonly SetInfo[];
    names: NameIndex<CatalogueCard>;
    byId: Map<string, Place>;
    byCode: Map<string, CatalogueCard[]>;
    /** Keyed both by number alone and by set and number */
    byNumber: Map<string, Place[]>;
    byPicture: Map<string, Place>;
}

/** The result of looking up a line's name. */
interface NamedCards {
    /** The cards it can mean */
    cards: readonly CatalogueCard[];
    /** Every card of that name, when the rest of the line fits none of them */
    known: readonly CatalogueCard[];
    /** A typing slip was corrected */
    corrected: boolean;
    /** The name as found; `key` is how it was compared */
    name: string;
    key: (name: string) => string;
}

const small = (text: string) => text.trim().toLowerCase();
const inSet = (set: string, number: string) => `${small(set)}/${small(number)}`;
const aliasText = (alias: string | { text: string }) => (typeof alias === "string" ? alias : alias.text);
const isToken = (card: CatalogueCard) => card.printings[0].attributes.token === true;

function indexOf(cards: readonly CatalogueCard[], sets: readonly SetInfo[], pictureId: (url: string) => string): Index {
    const byId = new Map<string, Place>();
    const byCode = new Map<string, CatalogueCard[]>();
    const byNumber = new Map<string, Place[]>();
    const byPicture = new Map<string, Place>();
    const add = <T>(to: Map<string, T[]>, key: string, one: T) => {
        const there = to.get(key);
        if (there) there.push(one);
        else to.set(key, [one]);
    };
    const backs: [string, Place][] = [];
    for (const card of cards) {
        for (const code of new Set((card.codes ?? []).map(small))) add(byCode, code, card);
        for (const print of card.printings) {
            const place = { card, print };
            const id = small(print.ref.id);
            if (!byId.has(id)) byId.set(id, place);
            add(byNumber, small(print.number), place);
            add(byNumber, inSet(print.set, print.number), place);
            print.pictures?.forEach(({ full }, face) => {
                const picture = pictureId(full);
                if (face > 0) backs.push([picture, place]);
                else if (!byPicture.has(picture)) byPicture.set(picture, place);
            });
        }
    }
    for (const [picture, place] of backs) if (!byPicture.has(picture)) byPicture.set(picture, place);
    const names = indexNames(cards.map((card) => ({
        item: card,
        names: [card.name, ...(card.shared ? [card.shared] : []), ...(card.aliases ?? []).map(aliasText)],
    })));
    return { cards, sets, names, byId, byCode, byNumber, byPicture };
}

/** One place per card, its usual printing when that is among them. */
function oneForEachCard(places: readonly Place[]): Place[] {
    const byCard = new Map<CatalogueCard, Place>();
    for (const place of places) {
        if (!byCard.has(place.card) || place.card.printings[0] === place.print) byCard.set(place.card, place);
    }
    return [...byCard.values()];
}

/** Looks a name up as written, then by its letters alone, then with a typing slip corrected. Within each, full names come before shared names and aliases. */
function byName(index: Index, line: Pick<ListLine, "name" | "variant" | "token">, narrow: (among: readonly CatalogueCard[]) => readonly CatalogueCard[]): NamedCards {
    const nothing: NamedCards = { cards: [], known: [], corrected: false, name: line.name, key: nameKey };
    if (!line.name.trim()) return nothing;
    const tiers: (() => { name: string; items: readonly CatalogueCard[]; key: NamedCards["key"]; corrected: boolean } | null)[] = [
        () => ({ name: line.name, items: index.names.exact(line.name), key: nameKey, corrected: false }),
        () => ({ name: line.name, items: index.names.loose(line.name), key: looseKey, corrected: false }),
        () => {
            const slip = index.names.corrected(line.name);
            return slip && { ...slip, key: nameKey, corrected: true };
        },
    ];
    for (const tier of tiers) {
        const found = tier();
        if (!found || found.items.length === 0) continue;
        const { name, items, key, corrected } = found;
        const telling = items.filter((card) => key(card.name) === key(name));
        const others = items.filter((card) => !telling.includes(card));
        // A card's full name can also be the shared name of others: without a variant or token the line may mean any of them
        const says = !!line.variant || !!line.token;
        const told = says ? narrow(telling) : telling;
        const sharing = says ? [] : others.filter((card) => card.shared !== undefined && key(card.shared) === key(name));
        const cards = told.length > 0 ? [...told, ...sharing] : others.length > 0 ? narrow(others) : [];
        return { cards, known: cards.length > 0 ? [] : items, corrected, name, key };
    }
    return nothing;
}

/** The language of the name a card was found by; undefined unless that is only its name in another language. */
function languageOf(card: CatalogueCard, { name, key }: NamedCards, wanted: string): string | undefined {
    const isIt = (text: string) => key(text) === key(name);
    if (isIt(card.name) || (card.shared && isIt(card.shared))) return undefined;
    const matching = (card.aliases ?? []).filter((alias) => isIt(aliasText(alias)));
    if (matching.length === 0 || matching.some((alias) => typeof alias === "string" || alias.lang === wanted)) return undefined;
    return (matching[0] as { lang: string }).lang;
}

/** Whether an unknown id is just the printing's set and number written together ("ABC-012", "ABC 12") */
function isItsNumber(ref: string, { set, number }: Printing): boolean {
    const plain = (text: string) => looseKey(text).replace(/(?<!\d)0+(?=\d)/g, "");
    return [number, `${set}${number}`].some((written) => plain(written) === plain(ref));
}

const cardsOf = new WeakMap<Catalogue, () => Promise<readonly CatalogueCard[]>>();

/** Test helper: the cards built from a module's records; empty for a catalogue not made by bulkCatalogue. */
export async function cardsForTests(catalogue: Catalogue): Promise<readonly CatalogueCard[]> {
    return await cardsOf.get(catalogue)?.() ?? [];
}

export function bulkCatalogue<R>(options: BulkCatalogueOptions<R>): Catalogue {
    const { rules, source } = options;
    const opened = openBulk(rules, source.name);
    let built: { records: readonly R[]; index: Index } | undefined;

    const indexOfRecords = (records: readonly R[]): Index => {
        if (built?.records !== records) {
            const { cards, sets } = options.build(records);
            built = { records, index: indexOf(cards, sets, source.pictureId) };
        }
        return built.index;
    };
    const indexed = async (signal?: AbortSignal): Promise<Index> => indexOfRecords(await opened.records(signal));

    const named = (index: Index, line: ListLine) => byName(index, line, (among) => {
        const meant = options.narrow?.(line, among) ?? among;
        return line.token && meant.some(isToken) ? meant.filter(isToken) : meant;
    });
    const inLanguage = (print: Printing, lang: string) => options.inLanguage?.(print, lang) ?? print;

    /** The printing for a line that names none: from the line's set, else from a preferred one, else the usual one. */
    const usual = (card: CatalogueCard, line: ListLine, context: ResolveContext): Printing => {
        for (const set of line.set ? [line.set] : context.preferredSets) {
            const print = card.printings.find((one) => small(one.set) === small(set));
            if (print) return print;
        }
        return card.printings[0];
    };

    const resolveLine = (index: Index, line: ListLine, context: ResolveContext): Resolution => {
        const names = named(index, line);
        const languageFor = (card: CatalogueCard) => line.lang ?? languageOf(card, names, context.lang) ?? context.lang;
        const candidate = (card: CatalogueCard) => inLanguage(usual(card, line, context), languageFor(card));
        const found = (card: CatalogueCard, print: Printing, isAnother = false): Resolution =>
            ({ line, status: "found", print: inLanguage(print, languageFor(card)), ...(isAnother ? { printingNotFound: true } : {}) });

        // A picture (from a share link) identifies the card even if its name was edited
        const pictured = line.picture ? index.byPicture.get(source.pictureId(line.picture)) : undefined;
        if (pictured) return found(pictured.card, pictured.print);

        const coded = (code: string): Place[] => (index.byCode.get(small(code)) ?? []).map((card) => ({ card, print: usual(card, line, context) }));
        const withRef = (ref: string): Place[] => {
            const place = index.byId.get(small(ref));
            return place ? [place] : coded(ref);
        };
        const withNumber = (number: string): Place[] => {
            const inTheSet = line.set ? index.byNumber.get(inSet(line.set, number)) : undefined;
            if (inTheSet) return inTheSet;
            return [...(line.set ? [] : index.byNumber.get(small(number)) ?? []), ...coded(number)];
        };
        let pointed = line.ref ? oneForEachCard(withRef(line.ref)) : [];
        const isRefUnknown = !!line.ref && pointed.length === 0;
        if (pointed.length === 0 && line.number) pointed = oneForEachCard(withNumber(line.number));

        if (pointed.length > 0) {
            const others = names.cards.length > 0 ? names.cards : names.known;
            const meant = others.length > 0 ? pointed.filter(({ card }) => others.includes(card)) : pointed;
            if (meant.length === 1) return found(meant[0].card, meant[0].print, isRefUnknown && !isItsNumber(line.ref!, meant[0].print));
            if (meant.length > 1) return { line, status: "ambiguous", why: "same-number", candidates: meant.map(({ card, print }) => inLanguage(print, languageFor(card))) };
            return { line, status: "ambiguous", why: "none-exact", candidates: [...pointed.map(({ print }) => inLanguage(print, line.lang ?? context.lang)), ...others.map(candidate)] };
        }
        if (names.cards.length === 1) {
            const [card] = names.cards;
            // A ref or number on the line matched nothing, or this point would not be reached
            const result = found(card, usual(card, line, context), !!line.ref || !!line.number);
            return names.corrected && result.status === "found" ? { ...result, readAs: result.print.name } : result;
        }
        if (names.cards.length > 1) return { line, status: "ambiguous", why: "same-name", candidates: names.cards.map(candidate) };
        const nearest = names.known.length > 0 ? names.known : [...new Set(options.offers?.(line, index.names) ?? [])];
        if (nearest.length > 0) return { line, status: "ambiguous", why: "none-exact", candidates: nearest.map(candidate) };
        return { line, status: "not-found", reason: failure("not-found", source.name) };
    };

    /** Undefined when there is no such card, or when it can be several. */
    const cardOf = (index: Index, name: string, { ref, set, number }: KnownCard, names = named(index, { raw: name, name, quantity: 1 })): CatalogueCard | undefined => {
        const byRef = ref ? index.byId.get(small(ref)) : undefined;
        if (byRef) return byRef.card;
        const numbered = set && number ? oneForEachCard(index.byNumber.get(inSet(set, number)) ?? []).map(({ card }) => card) : [];
        const ofName = numbered.filter((card) => names.cards.includes(card));
        const meant = ofName.length > 0 ? ofName : names.corrected || names.cards.length === 0 ? numbered : [];
        if (meant.length > 0) return meant.length === 1 ? meant[0] : undefined;
        return names.cards.length === 1 ? names.cards[0] : undefined;
    };

    const catalogue: Catalogue = {
        sharedNames: "ask",
        offline: "whole-catalogue",
        bulk: opened,
        forget: async () => {
            built = undefined;
            await opened.forget();
        },
        recall: async () => {
            const records = await opened.recordsHere();
            if (records) indexOfRecords(records);
        },

        async *resolve(lines, context) {
            const { signal } = context;
            if (signal?.aborted || lines.length === 0) return;
            let index: Index;
            try {
                index = await indexed(signal);
            } catch (error) {
                if (signal?.aborted) return;
                if (!(error instanceof CatalogueUnavailable)) throw error;
                for (const line of lines) yield { line, status: "unavailable", reason: { kind: error.kind, message: error.message } };
                return;
            }
            for (const line of lines) {
                if (signal?.aborted) return;
                yield resolveLine(index, line, context);
            }
        },

        choices: async (asked, context) => {
            const read = options.line(asked);
            if (!read) return { why: "same-name", candidates: [] };
            const result = resolveLine(await indexed(context.signal), { raw: asked, quantity: 1, name: "", ...read, asked }, context);
            if (result.status === "ambiguous") return { why: result.why, candidates: result.candidates };
            return { why: "same-name", candidates: result.status === "found" ? [result.print] : [] };
        },

        printings: async (name, context, known = {}) => {
            const index = await indexed(context.signal);
            const names = named(index, { raw: name, name, quantity: 1 });
            const card = cardOf(index, name, known, names);
            if (!card) return [];
            const lang = languageOf(card, names, context.lang) ?? context.lang;
            return card.printings.map((print) => inLanguage(print, lang));
        },

        search: async (query, context) => {
            if (query.trim().length < 2) return [];
            const cards = (await indexed(context.signal)).names.containing(query, MOST_FOUND);
            // Each card once, then the other printings, so that the limit does not drop whole cards
            return [...cards.map((card) => card.printings[0]), ...cards.flatMap((card) => card.printings.slice(1))]
                .slice(0, MOST_FOUND)
                .map((print) => inLanguage(print, context.lang));
        },

        suggest: async (prefix, signal) => (prefix.trim() ? [...(await indexed(signal)).names.startingWith(prefix, MOST_SUGGESTED)] : []),

        sets: async (_lang, signal) => [...(await indexed(signal)).sets],

        // Synchronous: before the records are in memory it returns an id no printing has, and the set and number find the card
        printingId: (set, number) => {
            const places = built?.index.byNumber.get(inSet(set, number)) ?? [];
            return (places.find(({ card, print }) => card.printings[0] === print) ?? places[0])?.print.ref.id ?? `${set}/${number}`;
        },
    };
    const cards = async () => (await indexed()).cards;
    cardsOf.set(catalogue, cards);
    if (!options.tokens) return catalogue;

    const partOf = (index: Index, name: string): TokenPart => {
        const called = index.names.exact(name);
        const print = (called.find(isToken) ?? called[0])?.printings[0];
        const type = print?.attributes.type;
        return { name, ...(typeof type === "string" ? { type_line: type } : {}) };
    };
    const withTokens: Catalogue = {
        ...catalogue,
        // Answers keep the name that was asked with: callers match them by it
        tokens: async (cards, signal) => {
            const index = await indexed(signal);
            return cards.flatMap(({ name, set, number }) => {
                const card = cardOf(index, name, { set, number });
                return card ? [{ name, token_parts: (card.makes ?? []).map((token) => partOf(index, token)) }] : [];
            });
        },
        related: async (cards, signal) => {
            const index = await indexed(signal);
            const made = cards.flatMap(({ name, set, number }) => cardOf(index, name, { set, number })?.makes ?? []);
            return [...new Set(made)].map((token) => ({ raw: token, asked: token, quantity: 1, name: token, token: true }));
        },
    };
    cardsOf.set(withTokens, cards);
    return withTokens;
}

/** Card fields for a module's `toCard`. Reads the attributes `type` (as `type_line`) and `token`. */
export function bulkCardFields(print: Printing, makes?: readonly TokenPart[]): Pick<CardOption,
    "name" | "set" | "number" | "lang" | "rarity" | "type_line" | "ref" | "variant" | "game" | "source" | "token_parts" | "needs_token" | "isToken" | "attributes"> {
    const { type, token } = print.attributes;
    const isToken = token === true;
    return {
        name: print.name,
        set: print.set,
        number: print.number,
        lang: print.lang,
        rarity: print.rarity,
        type_line: typeof type === "string" ? type : undefined,
        ref: print.ref.id,
        variant: print.variant,
        game: print.ref.game,
        source: print.ref.source,
        ...(isToken ? { isToken: true } : {}),
        ...(makes ? { token_parts: [...makes], needs_token: makes.length > 0 && !isToken } : {}),
        attributes: Object.fromEntries(Object.entries(print.attributes).filter((entry): entry is [string, AttributeValue] => entry[1] !== undefined)),
    };
}
