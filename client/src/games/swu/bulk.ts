/**
 * Every printing from one SWUAPI answer. Large pictures come from data/pictures.json, made by
 * data/build-index.mjs; a printing missing there gets the small picture named in the answer.
 * Runs in a worker: keep the imports minimal.
 */
import type { BulkRules } from "../types";
import { LARGE, SMALL, SWU } from "./description";
import { nameKey } from "../shared/names";

export const CARD_LIST = "https://api.swuapi.com/export/all";
export const PICTURE_LIST = new URL("./data/pictures.json", import.meta.url).href;

/** "Promo": a card from an event, a shop or a gift, whatever its frame. */
export const KINDS = ["Standard", "Foil", "Hyperspace", "Hyperspace Foil", "Showcase", "Prestige", "Promo"] as const;
export type Kind = (typeof KINDS)[number];
export const TYPES = ["Leader", "Base", "Unit", "Event", "Upgrade", "Token"] as const;
export const ASPECTS = ["Vigilance", "Command", "Aggression", "Cunning", "Heroism", "Villainy"];

export interface SwuPrint {
    /**
     * "SOR_005" for the standard printing, "SOR_270-Hyperspace" for any other: a foil shares its set
     * and number with the plain card, and a promo with a different card.
     */
    id: string;
    kind: Kind;
    /** The source's name for it: "Prerelease Judge". Absent for the standard printing. */
    variant?: string;
    rarity: string;
    /**
     * One per face. Large: file name without extension, plus "@height" of its small copy unless that is 559.
     * Small, when there is no large one: file name with extension.
     */
    pics: string[];
}

/** The usual printing comes first. */
export interface SwuCard {
    name: string;
    /** "Faithful Friend"; only unique cards have one. */
    subtitle?: string;
    /** "Leader", "Unit", "Token Upgrade" */
    type: string;
    aspects?: string[];
    arena?: string;
    traits?: string[];
    cost?: number;
    power?: number;
    hp?: number;
    /** Names of the tokens it makes. */
    makes?: string[];
    prints: SwuPrint[];
}

export interface SwuSet {
    set: string;
    title: string;
    date?: string;
}

export type SwuRecord = SwuCard | SwuSet;

export const isSet = (record: SwuRecord): record is SwuSet => "set" in record;

interface Row {
    id: string;
    externalId: number;
    externalUid: string | null;
    name: string;
    subtitle: string | null;
    type: string;
    rarity: string;
    cost: number | null;
    power: number | null;
    hp: number | null;
    arena: string | null;
    aspects: string[];
    traits: string[];
    keywords: string[];
    frontText: string | null;
    backText: string | null;
    epicAction: string | null;
    variantType: string;
    frontImageUrl: string | null;
    backImageUrl: string | null;
}

interface PictureList {
    /** Release date by set code. */
    dates: Record<string, string>;
    /** By the publisher's printing id: one file, or one per face. */
    pictures: Record<string, string | string[]>;
}

/** "P25", "J24", "GG", and "SORP", the weekly events of a set. */
const isPromoSet = (set: string) => /^(?:(?:[PCJG]|MV)\d{2}|GG|CST|[A-Z]{3}P)$/.test(set);
const setOf = (id: string) => id.slice(0, id.indexOf("_"));

function kindOf({ id, variantType: variant }: Row): Kind {
    if (isPromoSet(setOf(id))) return "Promo";
    if (variant === "Standard Foil") return "Foil";
    if (/ Prestige$/.test(variant)) return "Prestige";
    return KINDS.find((kind) => kind === variant) ?? "Promo";
}

/** The source mixes straight and curly quotes. */
const plain = (text: string) => text.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, "\"").replace(/\s+/g, " ").trim();
export const fullName = ({ name, subtitle }: Pick<SwuCard, "name" | "subtitle">) => (subtitle ? `${name} | ${subtitle}` : name);

/** Only small pictures keep their extension; see `SwuPrint.pics`. */
export const isSmall = (pic: string) => /\.(?:png|jpe?g|webp)$/.test(pic);
const fileAt = (place: string, address: string) => (address.startsWith(place) ? decodeURIComponent(address.slice(place.length)) : null);

function picturesOf({ frontImageUrl, backImageUrl, externalUid }: Row, { pictures }: PictureList): string[] | null {
    const listed = [pictures[externalUid ?? ""] ?? []].flat();
    const pics = [frontImageUrl, backImageUrl].map((address, face) => {
        if (!address) return null;
        const large = fileAt(LARGE, address);
        // "@0": no small copy, as the answer does not give its name
        return large ? large.replace(/\.png$/, "@0") : listed[face] ?? fileAt(SMALL, address);
    });
    return pics[0] ? pics.filter((pic) => pic !== null) : null;
}

const isToken = ({ type }: Pick<SwuCard, "type">) => type.includes("Token");

/** Matches card text: "Create 2 Spy tokens", "give a Shield token to it", "the Force is with you". */
function tokensOf({ name, frontText, backText, epicAction, keywords }: Row, tokens: readonly string[]): string[] {
    const text = [frontText, backText, epicAction].join("\n");
    const given = [...text.matchAll(/\b(?:creates?|gives?)\b[^.:\n]*/gi)].map(([words]) => words).join("\n");
    return tokens.filter((token) => token !== name && (
        new RegExp(`\\b${token} tokens?\\b`, "i").test(given)
        || (token === "Shield" && keywords.includes("Shielded"))
        || (token === "The Force" && /\bthe Force is with you\b/i.test(text))));
}

const RANKS: Record<Kind, number> = { Standard: 0, Foil: 1, Hyperspace: 2, "Hyperspace Foil": 3, Showcase: 4, Prestige: 5, Promo: 6 };
/** A set without a date is newer than data/pictures.json, so it counts as the newest. */
const LAST = "9999";

function read([cardsText, picturesText]: readonly string[]): SwuRecord[] {
    const { cards: rows, sets } = JSON.parse(cardsText) as { cards: Row[]; sets: { code: string; name: string }[] };
    const list = JSON.parse(picturesText) as PictureList;
    if (!Array.isArray(rows) || !Array.isArray(sets) || !list.pictures || !list.dates) throw new Error("Not the card data");

    // A fixed order keeps the "-2" suffixes of duplicate ids stable between answers
    const inOrder = [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : a.externalId - b.externalId));
    const ids = new Set<string>();
    const cards = new Map<string, { row: Row; print: SwuPrint }[]>();
    for (const row of inOrder) {
        const pics = picturesOf(row, list);
        if (!pics) continue;
        const kind = kindOf(row);
        const wanted = row.variantType === "Standard" ? row.id : `${row.id}-${row.variantType.replace(/[^A-Za-z0-9]+/g, "-")}`;
        let id = wanted;
        for (let copy = 2; ids.has(id); copy++) id = `${wanted}-${copy}`;
        ids.add(id);
        const print: SwuPrint = {
            id,
            kind,
            ...(kind === "Standard" ? {} : { variant: row.variantType === "Standard Foil" ? "Foil" : row.variantType === "Standard" ? "Promo" : row.variantType }),
            rarity: row.rarity,
            pics,
        };
        const key = nameKey(fullName({ name: row.name, subtitle: row.subtitle ?? undefined }));
        const card = cards.get(key);
        if (card) card.push({ row, print });
        else cards.set(key, [{ row, print }]);
    }

    const dateOf = (id: string) => list.dates[setOf(id)] ?? LAST;
    const tokens = [...new Set(rows.filter(isToken).map(({ name }) => name))];
    const records = [...cards.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, printings]): SwuCard => {
        // Usual printing: plain, then with a large picture, then from the newest set
        printings.sort(({ print: a }, { print: b }) => RANKS[a.kind] - RANKS[b.kind]
            || Number(isSmall(a.pics[0])) - Number(isSmall(b.pics[0]))
            || (dateOf(a.id) > dateOf(b.id) ? -1 : dateOf(a.id) < dateOf(b.id) ? 1 : 0)
            || (a.id < b.id ? -1 : 1));
        const [{ row }] = printings;
        const makes = tokensOf(row, tokens);
        return {
            name: plain(row.name),
            ...(row.subtitle ? { subtitle: plain(row.subtitle) } : {}),
            type: row.type,
            ...(row.aspects.length > 0 ? { aspects: ASPECTS.filter((aspect) => row.aspects.includes(aspect)) } : {}),
            ...(row.arena ? { arena: row.arena } : {}),
            ...(row.traits.length > 0 ? { traits: row.traits } : {}),
            // The source gives tokens a cost of 0
            ...(row.cost !== null && !isToken(row) ? { cost: row.cost } : {}),
            ...(row.power !== null ? { power: row.power } : {}),
            ...(row.hp !== null ? { hp: row.hp } : {}),
            ...(makes.length > 0 ? { makes } : {}),
            prints: printings.map(({ print }) => print),
        };
    });
    const used = new Set([...ids].map(setOf));
    return [
        ...sets.filter(({ code }) => used.has(code)).map(({ code, name }): SwuSet => ({ set: code, title: name, ...(list.dates[code] ? { date: list.dates[code] } : {}) })),
        ...records,
    ];
}

const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isPrint = ({ id, kind, rarity, pics }: Partial<SwuPrint>) =>
    isText(id) && /^[A-Z0-9]+_T?\d+(?:-[A-Za-z0-9-]+)?$/.test(id) && KINDS.includes(kind!) && isText(rarity)
    && Array.isArray(pics) && pics.length > 0 && pics.every(isText);

export const bulk: BulkRules<SwuRecord> = {
    game: SWU,
    shape: 1,
    // The source updates daily, but new cards come with a set every few months, previewed some weeks before
    version: { days: 7 },
    addresses: () => [CARD_LIST, PICTURE_LIST],
    bytes: 12_650_000,
    read,
    isRecord: (record): record is SwuRecord => {
        const { set, title, name, type, prints } = (record ?? {}) as Partial<SwuSet & SwuCard>;
        if (set !== undefined) return isText(set) && isText(title);
        return isText(name) && TYPES.some((kind) => type?.includes(kind)) && Array.isArray(prints) && prints.length > 0 && prints.every(isPrint);
    },
    minRecords: 2_450,
    maxBytes: 5_000_000,
};
