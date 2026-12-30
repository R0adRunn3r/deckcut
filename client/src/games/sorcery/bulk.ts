/**
 * One record per card (its usual printing first) and one per set.
 * The publisher's list has no pictures: data/pictures.json maps printings to files of its public folder.
 * Runs in a worker: keep the imports to types and this game's description.
 */
import type { BulkRules } from "../types";
import { CARD_LIST, SORCERY } from "./description";

export interface SorceryPrint {
    /** The publisher's id, "{set}-{card}-{product}-{finish}": "001-abundance-b-s" */
    id: string;
    /** "Booster", "BoxTopper"… */
    product: string;
    /** "Standard", "Foil", "Rainbow" */
    finish: string;
    /** Tells apart the pictures of a token: "blue", "2" */
    art?: string;
    date: string;
    artist?: string;
    /** File id of its picture. */
    file: string;
    back?: string;
    sharp?: true;
}

export interface SorceryCard {
    name: string;
    /** "Avatar", "Minion", "Magic", "Aura", "Artifact", "Site" */
    kind: string;
    sub?: string[];
    rarity?: string;
    /** Absent for avatars, sites, tokens and the few cards with a non-numeric cost. */
    cost?: number;
    elements: string[];
    keywords?: string[];
    token?: true;
    /** Names of the tokens it makes. */
    makes?: string[];
    prints: SorceryPrint[];
}

export interface SorcerySet {
    set: string;
    title: string;
    date: string;
}

export type SorceryRecord = SorceryCard | SorcerySet;

export const isSet = (record: SorceryRecord): record is SorcerySet => "set" in record;

interface Row {
    name: string;
    slug: string;
    engine: {
        type: string;
        category: string;
        rarity: string | null;
        rules: string | null;
        cost: number | null;
        elements: string[];
        subtypes: string[];
        keywords: string[];
    };
    printings: {
        slug: string;
        printedAt: string;
        set: { code: string; name: string };
        meta: { finish: string; product: string; artist: { name: string } | null; back: unknown };
    }[];
}

/** By printing id, with "-r" appended for a second face. Width in px. */
type Pictures = Record<string, [file: string, width: number]>;

/** In px, 275 DPI or more. The pictures below it have 200 DPI at most, nearly all 153. */
const SHARP_WIDTH = 680;
export const PROMOS = "999";
export const PRINTING = /^(\d{3})-([a-z0-9_]+)-([a-z]{1,3})-([a-z]{1,2})$/;

/** Tokens named on the printed card but not in the list's later wording. */
const NAMED_ON_THE_CARD: Record<string, string[]> = { Druid: ["Tawny", "Bruin"] };

const PRODUCTS = ["Booster", "PreconstructedDeck"];
const setOf = ({ id }: SorceryPrint) => id.slice(0, 3);
const placeOfProduct = ({ product }: SorceryPrint) => (PRODUCTS.indexOf(product) + 1 || PRODUCTS.length + 1);

/**
 * Default printing first: sharp picture, then non-foil, then non-promo, then newest.
 * Rainbow foils always go last: their pictures lack the rules text.
 */
function usualFirst(a: SorceryPrint, b: SorceryPrint): number {
    const last = (is: (print: SorceryPrint) => boolean | undefined) => Number(is(a) ?? false) - Number(is(b) ?? false);
    return last(({ finish }) => finish === "Rainbow")
        || last(({ sharp }) => !sharp)
        || last(({ finish }) => finish !== "Standard")
        || last((print) => setOf(print) === PROMOS)
        || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)
        || placeOfProduct(a) - placeOfProduct(b)
        || (a.id < b.id ? -1 : 1);
}

/** Tokens named in the rules, except those only sacrificed, or by a keyword. */
function tokensOf({ name, engine: { rules, keywords, category } }: Row, tokens: readonly string[]): string[] {
    if (category === "Token") return [];
    return tokens.filter((token) => keywords.includes(token) || NAMED_ON_THE_CARD[name]?.includes(token)
        || new RegExp(`(?<!sacrifice an? )\\b${token} tokens?\\b`, "i").test(rules ?? ""));
}

function read([listFile, picturesFile]: readonly string[], leaveOut?: (count: number) => void): SorceryRecord[] {
    const rows = JSON.parse(listFile) as Row[];
    const pictures = JSON.parse(picturesFile) as Pictures;
    if (!Array.isArray(rows)) throw new Error("Not the card list");

    const tokens = rows.filter(({ engine }) => engine.category === "Token").map(({ name }) => name).sort();
    const sets = new Map<string, SorcerySet>();
    const cards = rows.flatMap((row): SorceryCard[] => {
        const { name, slug, engine, printings } = row;
        const prints = printings.flatMap(({ slug: id, printedAt, set, meta }): SorceryPrint[] => {
            const [, code, card] = PRINTING.exec(id) ?? [];
            const [file, width] = pictures[id] ?? [];
            if (!code || code !== set.code || !file) return [];
            const date = printedAt.slice(0, 10);
            const known = sets.get(code);
            if (!known || date < known.date) sets.set(code, { set: code, title: set.name, date });
            const back = meta.back ? pictures[`${id}-r`]?.[0] : undefined;
            const art = card.startsWith(`${slug}_`) ? card.slice(slug.length + 1) : undefined;
            return [{
                id,
                product: meta.product,
                finish: meta.finish,
                ...(art ? { art } : {}),
                date,
                ...(meta.artist ? { artist: meta.artist.name } : {}),
                file,
                ...(back ? { back } : {}),
                ...(width! >= SHARP_WIDTH ? { sharp: true as const } : {}),
            }];
        }).sort(usualFirst);
        if (prints.length < printings.length) leaveOut?.(printings.length - prints.length);
        if (prints.length === 0) return [];
        const makes = tokensOf(row, tokens);
        return [{
            name,
            kind: engine.type,
            ...(engine.subtypes.length > 0 ? { sub: engine.subtypes } : {}),
            ...(engine.rarity ? { rarity: engine.rarity } : {}),
            ...(engine.cost !== null ? { cost: engine.cost } : {}),
            elements: engine.elements,
            ...(engine.keywords.length > 0 ? { keywords: engine.keywords } : {}),
            ...(engine.category === "Token" ? { token: true as const } : {}),
            ...(makes.length > 0 ? { makes } : {}),
            prints,
        }];
    });
    return [...cards, ...[...sets.values()].sort((a, b) => (a.set < b.set ? -1 : 1))];
}

const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.length > 0 && value.every(isText);
const isPrint = (print: Partial<SorceryPrint> | null) => !!print && PRINTING.test(print.id ?? "") && [print.product, print.finish, print.date, print.file].every(isText);

export const bulk: BulkRules<SorceryRecord> = {
    game: SORCERY,
    shape: 1,
    // New sets come every few months
    version: { days: 7 },
    addresses: () => [CARD_LIST, new URL("./data/pictures.json", import.meta.url).href],
    bytes: 1_900_000,
    read,
    isRecord: (record): record is SorceryRecord => {
        const { set, title, date, name, kind, elements, prints } = (record ?? {}) as Partial<SorcerySet & SorceryCard>;
        if (set !== undefined) return [set, title, date].every(isText);
        return isText(name) && isText(kind) && isTexts(elements) && Array.isArray(prints) && prints.length > 0 && prints.every(isPrint);
    },
    minRecords: 1_100,
    maxBytes: 2_000_000,
};
