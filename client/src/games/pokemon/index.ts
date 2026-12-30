import type {
    CardFields, Catalogue, GameModule, ListFormat, ListLine, ListReading, PictureSource, Printing, ReadLine, Resolution, ResolveContext, SetInfo,
} from "../types";
import { CatalogueUnavailable, failure, failureKindOfError } from "../shared/failures";
import { readForgiving } from "../shared/forgivingList";
import { splitLanguage, splitQuantity } from "../shared/listLine";
import { CatalogueError, isAbortError } from "../shared/pacedClient";
import { POKEMON, TCGDEX, pokemonIdentity } from "./description";
import {
    NAMES_PER_REQUEST, TCGDEX_LANGUAGES, allSets, cardDetail, cardsNamed, setsAbbreviated, tcgdexLanguage,
    type AskSession, type NamedCards, type TcgdexCard, type TcgdexSet,
} from "./tcgdex";

const SOURCE_NAME = pokemonIdentity.sources[0].name;

const DIGITAL_SERIES = "tcgp";

const printingId = (set: string, number: string) => `${set}-${number}`;

/** A TCGdex id is "<set>-<number>". */
function setAndNumber(card: Pick<TcgdexCard, "id" | "localId">): { set: string; number: string } {
    const dash = card.id.lastIndexOf("-");
    return dash >= 0
        ? { set: card.id.slice(0, dash), number: card.id.slice(dash + 1) }
        : { set: card.id, number: card.localId };
}

export function toPrinting(card: TcgdexCard, lang: string, digitalSets?: ReadonlySet<string>): Printing {
    const { set, number } = setAndNumber(card);
    return {
        ref: { game: POKEMON, source: TCGDEX, id: card.id },
        name: card.name,
        set,
        setName: card.set?.name ?? undefined,
        number,
        lang,
        rarity: card.rarity ?? undefined,
        digital: digitalSets ? digitalSets.has(set) : undefined,
        pictures: card.image ? [{ full: `${card.image}/high.webp`, thumb: `${card.image}/low.webp` }] : undefined,
        attributes: {
            category: card.category ?? undefined,
            types: card.types ?? undefined,
        },
    };
}

function toCard(print: Printing): CardFields {
    const types = print.attributes.types;
    const category = print.attributes.category;
    return {
        name: print.name,
        set: print.set,
        number: print.number,
        lang: print.lang,
        rarity: print.rarity,
        // The page's filters read the category and energy types from these two fields
        type_line: typeof category === "string" ? category : undefined,
        colors: Array.isArray(types) ? [...types] : undefined,
        game: POKEMON,
        source: TCGDEX,
        ref: print.ref.id,
    };
}

function comparable(name: string): string {
    return name
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/[‘’ʼ]/g, "'")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
}

/** "059" equals "59"; "SV59" equals only itself. */
function sameNumber(a: string, b: string): boolean {
    const strip = (value: string) => value.trim().toLowerCase().replace(/^0+(?=\d)/, "");
    return strip(a) === strip(b);
}

type NamedCard = Pick<ListLine, "name" | "set" | "number">;

/** "Mewtwo 059" or "Mewtwo 059/159". */
function withPrintedNumber(text: string): NamedCard {
    const match = text.match(/^(.+?)\s+(\d{1,4})\/\d+\s*$/) ?? text.match(/^(.+?)\s+(\d{3,4})\s*$/);
    return match ? { name: match[1].trim(), number: match[2] } : { name: text };
}

/** Capitals that end card names ("Charizard VMAX 020"); none of them is a set code. */
const ENDS_A_NAME: ReadonlySet<string> = new Set(["EX", "GX", "V", "VMAX", "VSTAR", "BREAK", "LEGEND", "GL", "FB"]);

/** The game's own export format: "Charmander MEW 4", "Pikachu PR-SV 27". */
function withSetCode(text: string): Required<NamedCard> | null {
    const match = text.match(/^(.+?)\s+((?=[\dA-Z-]*[A-Z])[\dA-Z]{2,5}(?:-[\dA-Z]+)?)\s+([A-Z]{0,5}\d{1,4}[a-z]?)$/);
    return match && !ENDS_A_NAME.has(match[2]) ? { name: match[1], set: match[2], number: match[3] } : null;
}

/** This app's own export format: "Mew ex (sv03.5) 151", "Unown (exu) !". */
function withSetId(text: string): Required<NamedCard> | null {
    const match = text.match(/^(.+?)\s+\(([a-z0-9][a-z0-9.-]{1,13})\)\s+(\S{1,8})$/i);
    return match ? { name: match[1], set: match[2].toLowerCase(), number: match[3] } : null;
}

/** Headings of exported lists: "Pokémon: 12", "Trainer Cards (30)", "Energy", "Total Cards: 60". No card has such a name. */
const HEADING = /^(?:(?:pok[eé]mon|trainers?|energy)(?:\s+cards?)?|total\s+cards?)\s*(?::\s*\d*|\(\d+\))?$/i;

/**
 * The common reader plus this game's ways of naming a printing.
 * Set ids are matched on the raw line: they contain dots, and names contain brackets.
 */
function read(text: string): ListReading {
    const { lines, leftOut } = readForgiving(text.split(/\r?\n/).filter((line) => !HEADING.test(line.trim().normalize("NFC"))).join("\n"));
    return {
        leftOut,
        lines: lines.map((line): ReadLine => {
            const byId = withSetId(splitLanguage(splitQuantity(line.raw).rest).rest);
            if (byId) return { ...line, ...byId, asked: byId.name };
            const asked = line.name || line.asked;
            if (line.set || line.number) return { ...line, asked };
            const words = splitLanguage(asked).rest;
            return { ...line, asked, ...(withSetCode(words) ?? withPrintedNumber(words)) };
        }),
    };
}

const list: ListFormat = {
    placeholder: "1x Gengar\n2x Pikachu\nFor a specific art use number:\nMewtwo 059/159",
    formats: [
        { label: "Quantity and name", examples: ["2 Pikachu", "2x Pikachu"] },
        { label: "Number printed on the card", examples: ["Mewtwo 059/159", "Mewtwo 059"] },
    ],
    read,
};

/** Undefined when the sets could not be read. */
async function digitalSetIds(lang: string, signal?: AbortSignal, session?: AskSession): Promise<ReadonlySet<string> | undefined> {
    try {
        const sets = await allSets(lang, signal, session);
        return new Set(sets.filter((set) => set.serie?.id === DIGITAL_SERIES).map((set) => set.id));
    } catch (error) {
        if (isAbortError(error)) throw error;
        return undefined;
    }
}

/**
 * Prefers, in order: the exact name, the requested set and number, paper over digital.
 * Each step narrows only if something is left, so a name with any picture always gets a card.
 * `isAnother`: the requested printing was not among them.
 */
function choose(line: ListLine, cards: readonly TcgdexCard[], excludeDigital: boolean, digitalSets?: ReadonlySet<string>): { card?: TcgdexCard; isAnother: boolean } {
    const narrow = (pool: readonly TcgdexCard[], keep: (card: TcgdexCard) => boolean) => {
        const kept = pool.filter(keep);
        return kept.length > 0 ? kept : pool;
    };
    const wanted = comparable(line.name);
    let pool: readonly TcgdexCard[] = cards.filter((card) => !!card.image);
    pool = narrow(pool, (card) => comparable(card.name) === wanted);
    const isAsked = (card: TcgdexCard) => (!line.number || sameNumber(card.localId, line.number))
        && (!line.set || setAndNumber(card).set.toLowerCase() === line.set.toLowerCase());
    const isAnother = !pool.some(isAsked);
    pool = narrow(pool, isAsked);
    if (excludeDigital && digitalSets) pool = narrow(pool, (card) => !digitalSets.has(setAndNumber(card).set));
    return { card: pool[0], isAnother };
}

function isPrinting(card: TcgdexCard, sets: readonly string[], number: string | undefined): boolean {
    return sets.includes(setAndNumber(card).set.toLowerCase()) && (!number || sameNumber(card.localId, number));
}

/** How ambiguous lines are to be read. */
interface Readings {
    meant: Map<ListLine, NamedCard>;
    /** The error that kept a line from being resolved. */
    untold: Map<ListLine, unknown>;
    answers: Map<string, NamedCards>;
}

/**
 * Resolves the set of lines that name one, by id or abbreviation, to its id.
 * An exported list's code has no brackets, so it counts as a set only if that set has a card of
 * that name and number. Otherwise it is read as part of the name; if that finds nothing, the
 * line stays a request for a printing its card does not have.
 */
async function readSets(lines: readonly ListLine[], named: Map<string, NamedCards>, lang: string, signal: AbortSignal | undefined, session: AskSession): Promise<Readings> {
    const readings: Readings = { meant: new Map(), untold: new Map(), answers: new Map() };
    const otherwise = new Map<ListLine, NamedCard>();
    for (const line of lines) {
        const answer = named.get(line.name);
        if (!line.set || !answer || "error" in answer) continue;

        const { name, set, number } = line;
        const cards = answer.cards.filter((card) => comparable(card.name) === comparable(name));
        const taken = (sets: readonly string[]) => cards.find((card) => isPrinting(card, sets, number));
        let printing = taken([set.toLowerCase()]);
        // An abbreviation costs a request: only where it can lead to a card
        if (!printing && cards.some((card) => !number || sameNumber(card.localId, number))) {
            try {
                printing = taken((await setsAbbreviated(set.toUpperCase(), signal, session)).map((id) => id.toLowerCase()));
            } catch (error) {
                if (isAbortError(error)) throw error;
                if (error instanceof CatalogueError && error.isOutage) {
                    readings.untold.set(line, error);
                    continue;
                }
            }
        }
        const words = line.asked ? splitLanguage(line.asked).rest : "";
        if (printing) readings.meant.set(line, { name, set: setAndNumber(printing).set, number });
        else if (withSetCode(words)?.set === set) otherwise.set(line, withPrintedNumber(words));
    }
    const names = [...otherwise.values()].map(({ name }) => name).filter((name) => !named.has(name));
    if (names.length > 0) readings.answers = await cardsNamed(names, lang, signal, session);
    for (const [line, plain] of otherwise) {
        const answer = named.get(plain.name) ?? readings.answers.get(plain.name);
        const ofFirst = named.get(line.name)!;
        const isKnown = "cards" in ofFirst && ofFirst.cards.some((card) => !!card.image && comparable(card.name) === comparable(line.name));
        if (isKnown && answer && "cards" in answer && answer.cards.length === 0) continue;
        readings.meant.set(line, { name: plain.name, set: undefined, number: plain.number });
    }
    return readings;
}

async function* resolve(lines: readonly ListLine[], context: ResolveContext): AsyncIterable<Resolution> {
    const { signal } = context;
    const excludeDigital = context.options.excludeDigital ?? true;
    const digitalByLang = new Map<string, ReadonlySet<string> | undefined>();
    const session: AskSession = {};

    try {
        for (let start = 0; start < lines.length; start += NAMES_PER_REQUEST) {
            if (signal?.aborted) return;
            const group = lines.slice(start, start + NAMES_PER_REQUEST);

            const answers = new Map<string, Map<string, NamedCards>>();
            const meant = new Map<ListLine, NamedCard>();
            const untold = new Map<ListLine, unknown>();
            for (const lang of new Set(group.map((line) => tcgdexLanguage(line.lang ?? context.lang)))) {
                const inLang = group.filter((line) => tcgdexLanguage(line.lang ?? context.lang) === lang);
                const named = await cardsNamed(inLang.map((line) => line.name), lang, signal, session);
                const readings = await readSets(inLang, named, lang, signal, session);
                for (const [line, reading] of readings.meant) meant.set(line, reading);
                for (const [line, error] of readings.untold) untold.set(line, error);
                const all = new Map([...named, ...readings.answers]);
                answers.set(lang, all);
                const anyCards = [...all.values()].some((answer) => "cards" in answer && answer.cards.length > 0);
                if (excludeDigital && anyCards && !digitalByLang.has(lang)) digitalByLang.set(lang, await digitalSetIds(lang, signal, session));
            }

            for (const line of group) {
                if (signal?.aborted) return;
                const lang = tcgdexLanguage(line.lang ?? context.lang);
                const card = { ...line, ...meant.get(line) };
                const answer = untold.has(line) ? { error: untold.get(line) } : answers.get(lang)?.get(card.name);
                if (!answer || "error" in answer) {
                    yield { line, status: "unavailable", reason: failure(answer ? unavailableKind(answer.error) : "network", SOURCE_NAME) };
                    continue;
                }
                if (answer.cards.length === 0) {
                    yield { line, status: "not-found", reason: failure("not-found", SOURCE_NAME) };
                    continue;
                }
                const digitalSets = digitalByLang.get(lang);
                const { card: found, isAnother } = choose(card, answer.cards, excludeDigital, digitalSets);
                let chosen = found;
                if (!chosen) {
                    yield { line, status: "not-found", reason: failure("no-picture", SOURCE_NAME) };
                    continue;
                }
                if (chosen.short) {
                    // The plain list endpoint gives no category, types or rarity
                    try {
                        chosen = { ...(await cardDetail(chosen.id, lang, signal, session)), image: chosen.image };
                    } catch (error) {
                        if (isAbortError(error)) throw error;
                    }
                }
                const wanted = comparable(chosen.name);
                const others = answer.cards
                    .filter((card) => !!card.image && comparable(card.name) === wanted)
                    .map((card) => toPrinting(card, lang, digitalSets));
                yield { line, status: "found", print: toPrinting(chosen, lang, digitalSets), others, ...(isAnother ? { printingNotFound: true } : {}) };
            }
        }
    } catch (error) {
        if (isAbortError(error)) return;
        throw error;
    }
}

function unavailableKind(error: unknown): "network" | "busy" | "server" {
    const kind = failureKindOfError(error);
    return kind === "not-found" ? "server" : kind;
}

async function search(query: string, context: ResolveContext): Promise<Printing[]> {
    const name = query.trim();
    if (name.length < 2) return [];
    const lang = tcgdexLanguage(context.lang);
    const answer = (await cardsNamed([name], lang, context.signal)).get(name);
    if (!answer) return [];
    if ("error" in answer) {
        const error = answer.error;
        throw error instanceof CatalogueError && error.isOutage
            ? new CatalogueUnavailable(failure(unavailableKind(error), SOURCE_NAME))
            : error;
    }
    return answer.cards.filter((card) => !!card.image).map((card) => toPrinting(card, lang));
}

async function closest(name: string, context: ResolveContext): Promise<Printing | null> {
    try {
        const found = await search(name, context);
        const wanted = comparable(name);
        return found.find((print) => comparable(print.name) === wanted) ?? found[0] ?? null;
    } catch (error) {
        if (isAbortError(error)) throw error;
        return null;
    }
}

/** Search results can lack category, types and rarity. Returns the printing unchanged when its details cannot be fetched. */
async function complete(print: Printing, context: ResolveContext): Promise<Printing> {
    if (print.attributes.category !== undefined || print.rarity !== undefined) return print;
    try {
        const detail = await cardDetail(print.ref.id, tcgdexLanguage(print.lang), context.signal);
        const full = toPrinting(detail, print.lang);
        return { ...full, digital: print.digital, pictures: print.pictures ?? full.pictures };
    } catch (error) {
        if (isAbortError(error)) throw error;
        return print;
    }
}

async function printings(name: string, context: ResolveContext): Promise<Printing[]> {
    const wanted = comparable(name);
    return (await search(name, context)).filter((print) => comparable(print.name) === wanted);
}

function toSetInfo(set: TcgdexSet): SetInfo {
    return {
        id: set.id,
        name: set.name,
        released: set.releaseDate ?? undefined,
        cardCount: set.cardCount?.total ?? undefined,
        digital: set.serie ? set.serie.id === DIGITAL_SERIES : undefined,
    };
}

const catalogue: Catalogue = {
    // Hundreds of cards can share a name
    sharedNames: "first",
    offline: "cached-answers",
    search,
    // Related cards share a name ("Pikachu", "Pikachu V"): offer the pictures of all of them
    cardPictures: "name-search",
    resolve,
    printings,
    closest,
    complete,
    printingId,
    sets: async (lang, signal) => (await allSets(tcgdexLanguage(lang), signal)).map(toSetInfo),
};

const source: PictureSource = {
    ...pokemonIdentity.sources[0],
    pictureUrl: (print, size, face = 0) => {
        const picture = print.pictures?.[face];
        if (!picture) return null;
        return size === "thumb" ? picture.thumb ?? picture.full : picture.full;
    },
    // "low.webp" is 245 x 337 px, about 18 KB; "high.webp" is 600 x 825 px, four times as heavy
    tileWidthPx: 245,
    filters: [
        { id: "set", label: "Set", field: "set", control: "set-list", options: "from-results", remembered: true },
        {
            id: "exact", label: "Exact name", field: "name", control: "toggle",
            options: [
                { value: "off", label: "Fuzzy", description: "Exact match off — all substring matches shown" },
                { value: "on", label: "Exact", description: "Exact match on — only exact name matches shown" },
            ],
            keeps: (print, query) => print.name.toLowerCase() === query.trim().toLowerCase(),
        },
    ],
    sorts: [{ id: "name", label: "Set Name", field: "setName", firstDirection: "asc" }],
};

export const pokemonModule: GameModule = {
    ...pokemonIdentity,
    sources: [source],
    list,
    catalogue,
    pageFilters: [
        { id: "cardTypes", label: "Card Types", field: "category", control: "chips", options: "from-results" },
        { id: "energyType", label: "Energy Type", field: "types", control: "chips", options: "from-results" },
    ],
    pageSorts: [
        { id: "manual", label: "Manual", field: "order", firstDirection: "asc" },
        { id: "name", label: "Name", field: "name", firstDirection: "asc" },
        { id: "type", label: "Type", field: "category", firstDirection: "asc" },
    ],
    capabilities: {
        tokens: false,
        twoFaced: false,
        languages: TCGDEX_LANGUAGES,
        printingOptions: [
            {
                id: "excludeDigital",
                label: "Exclude digital printings",
                hint: "Skips printings that exist only in the digital game when a paper one exists. Lines with a number are never changed.",
                default: true,
            },
        ],
        listImporters: [],
        pictureListImport: null,
        tips: [],
    },
    toCard,
};
