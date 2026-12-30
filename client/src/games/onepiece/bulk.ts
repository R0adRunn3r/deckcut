/**
 * One record per printing with a picture, grouped by card with the usual printing first.
 * Works around the source's data: versions are written into card names, replaced files get a new name,
 * and values are sometimes in the wrong column.
 */
import type { BulkRules } from "../types";
import { CARD_LISTS, NUMBER, ONE_PIECE, PICTURES } from "./description";
import { looseKey } from "../shared/names";

export interface OnePieceRecord {
    /** "OP01-016", "OP01-016_p1", or the picture's file name when the printing has no unique code */
    id: string;
    /** Picture file, when it is not `${id}.jpg` */
    file?: string;
    /** Without the number: "Nami" */
    name: string;
    /** Name of a DON!! card without its set */
    short?: string;
    /** "OP01-016"; DON!! cards have none printed, so theirs is the source's id */
    number: string;
    set: string;
    setName: string;
    rarity?: string;
    /** "Alternate Art", "Judge Pack Vol. 4" */
    variant?: string;
    /** A kind from VERSIONS, or "Standard", "Promotion", "Other" */
    version: string;
    type: string;
    color?: string[];
    cost?: number;
    power?: number;
    counter?: number;
    life?: number;
    attribute?: string[];
    promo?: true;
}

/** The fields used from the source's lists. Numbers come as text, as numbers, or not at all. */
interface Row {
    card_name: string;
    set_id: string | null;
    set_name: string | null;
    rarity: string | null;
    card_type: string;
    card_image_id: string;
    card_image: string | null;
    card_set_id?: string;
    card_color?: string | null;
    life?: string | null;
    card_cost?: string | null;
    card_power?: string | null;
    counter_amount?: number | null;
    attribute?: string | null;
    optcg_don_name?: string;
}

interface Draft {
    row: Row;
    number: string;
    /** Version part of the code: "_p1"; "" for the base printing */
    suffix: string;
    promo: boolean;
    set: string;
    /** Bracketed parts of the name, except numbers */
    tags: string[];
    /** The lowest is the card's usual printing */
    rank: number;
}

export const DON = "DON!!";
/** The source files promos under the set of their number, though they were never part of it. */
const PROMOTION = { id: "P", name: "Promotion Cards" };
const TYPES = ["Leader", "Character", "Event", "Stage"];
const COLORS = ["Red", "Green", "Blue", "Purple", "Black", "Yellow"];
const ATTRIBUTES = ["Slash", "Strike", "Ranged", "Special", "Wisdom"];

const CODE = new RegExp(`^(${NUMBER})(_[a-z]+\\d{1,2})?$`, "i");
/** A number at the end of a name, including short forms ("OP14-34") */
const LAST_NUMBER = /\s*-?\s*\b[A-Z]+\d*-\d{2,3}$/;
/** A file name made of a code, plus the seven-character suffix a replacement file gets */
const CODE_FILE = new RegExp(`^(${NUMBER})(_[a-z]+\\d{1,2})?(_[A-Za-z0-9]{7})?$`, "i");
/** Brackets after a space or the number; not those of "Mr.3(Galdino)" */
const IN_BRACKETS = new RegExp(`(?:\\s|(?<=${NUMBER}))(?:\\(((?:[^()]|\\([^()]*\\))*)\\)|\\[([^\\]]*)\\])`, "g");
/** Tags that only identify the card or set: "(001)", "(OP01-016)", "(OP08)" */
const NO_VERSION = new RegExp(`^(?:\\d{3,4}|${NUMBER}|[A-Z]{2,4}-?\\d{2})$`);
/** Tags that are a version even when every printing of a card has them */
const VERSION = /^(?:SP|SPR|TR|Manga|Reprint|Parallel|Full Art|Dash Pack|.* Foil|.*Alternate Art)$/;

/** The first match wins */
const VERSIONS: readonly [kind: string, words: RegExp][] = [
    ["Manga", /\bManga\b/],
    ["SP", /^SPR?\b|, SPR?\b/],
    ["Alternate art", /Alternate Art|Super-Alt Art|Parallel|Full Art/],
    ["Foil", /Foil/],
    ["Reprint", /^Reprint/],
];
const versionOf = (variant: string | undefined, promo: boolean) =>
    promo ? "Promotion" : !variant ? "Standard" : VERSIONS.find(([, words]) => words.test(variant))?.[0] ?? "Other";

const tagsOf = (name: string) => [...name.matchAll(IN_BRACKETS)].map((found) => (found[1] ?? found[2]).trim()).filter((tag) => tag && !NO_VERSION.test(tag));

/** Cuts a printing's name at its number or at the first tag that is not part of the card's name. */
function plainName(name: string, isPartOfName: (tag: string) => boolean): string {
    let end = name.length;
    for (const found of name.matchAll(IN_BRACKETS)) {
        if (isPartOfName((found[1] ?? found[2]).trim())) continue;
        end = found.index;
        break;
    }
    return name.slice(0, end).replace(LAST_NUMBER, "").replace(/\s+-$/, "").trim();
}

const wholeNumber = (value: unknown) => (/^\d{1,5}$/.test(String(value ?? "")) ? Number(value) : undefined);
const wordsAmong = (value: string | null | undefined, known: readonly string[]) => (value ?? "").split(/[\s/]+/).filter((word) => known.includes(word));

function firstOf<T>(drafts: readonly Draft[], read: (row: Row) => T | undefined): T | undefined {
    for (const { row } of drafts) {
        const value = read(row);
        if (value !== undefined) return value;
    }
    return undefined;
}

/** The values that all printings of a card share; null when no row has a valid type. */
function printedOn(drafts: readonly Draft[]): Pick<OnePieceRecord, "type" | "color" | "cost" | "power" | "counter" | "life" | "attribute"> | null {
    const type = firstOf(drafts, ({ card_type }) => (TYPES.includes(card_type) ? card_type : undefined));
    if (!type) return null;
    const some = (words: string[]) => (words.length > 0 ? words : undefined);
    const fights = type === "Leader" || type === "Character";
    // Counters never exceed 2000: a larger value is the card's power in the wrong column
    const counterOf = (row: Row) => (Number(row.counter_amount) <= 2000 ? wholeNumber(row.counter_amount) : undefined);
    return {
        type,
        color: firstOf(drafts, (row) => some(wordsAmong(row.card_color, COLORS))),
        cost: type === "Leader" ? undefined : firstOf(drafts, (row) => wholeNumber(row.card_cost)),
        power: fights ? firstOf(drafts, (row) => wholeNumber(row.card_power)) : undefined,
        counter: type === "Character" ? firstOf(drafts, counterOf) ?? 0 : undefined,
        life: type === "Leader" ? firstOf(drafts, (row) => wholeNumber(row.life)) : undefined,
        attribute: fights ? firstOf(drafts, (row) => some(wordsAmong(row.attribute, ATTRIBUTES))) : undefined,
    };
}

const fileOf = (row: Row) => row.card_image!.slice(PICTURES.length);
const withoutEnding = (file: string) => file.replace(/\.[a-z]+$/, "");
const codeOfFile = (row: Row) => CODE_FILE.exec(withoutEnding(fileOf(row)));
const compact = (set: string) => set.replace(/-/g, "");

/** The most frequent name of each set, in its longest spelling: the source drops apostrophes and sometimes gives another set's name. */
function namesOfSets(rows: readonly Row[]): Map<string, string> {
    const spellings = new Map<string, Map<string, { times: number; longest: string }>>();
    for (const { set_id: set, set_name: name } of rows) {
        if (!set || !name) continue;
        const ofSet = spellings.get(set) ?? new Map<string, { times: number; longest: string }>();
        const { times, longest } = ofSet.get(looseKey(name)) ?? { times: 0, longest: "" };
        ofSet.set(looseKey(name), { times: times + 1, longest: name.length > longest.length ? name : longest });
        spellings.set(set, ofSet);
    }
    return new Map([...spellings].map(([set, names]) => [set, [...names.values()].reduce((most, one) => (one.times > most.times ? one : most)).longest]));
}

/** Display order: boosters, extra boosters, premium boosters, starter decks, promos */
const KINDS = ["OP", "EB", "PRB", "ST", "P"];
function inOrder(a: string, b: string): number {
    const kind = (code: string) => KINDS.indexOf(/^[A-Z]+/.exec(code)?.[0] ?? "");
    return kind(a) - kind(b) || (a < b ? -1 : a > b ? 1 : 0);
}

function read(texts: readonly string[], leaveOut?: (count: number) => void): OnePieceRecord[] {
    const lists = texts.map((text) => JSON.parse(text) as Row[]);
    const isList = (list: Row[], i: number) => Array.isArray(list) && list.some((row) => (i < 3 ? row?.card_set_id : row?.optcg_don_name));
    if (lists.length !== CARD_LISTS.length || !lists.every(isList)) throw new Error("Not the lists of the catalogue");
    const [boosters, decks, promos, dons] = lists;

    // Sets released together are filed under both codes ("OP14-EB04"), but their DON!! cards under one
    const setIds = [...new Set([...boosters, ...decks].map((row) => row.set_id))];
    const setOfDon = ({ set_id }: Row) => (set_id === null ? PROMOTION.id : setIds.find((id) => id === set_id || id?.split("-").includes(compact(set_id))) ?? set_id);
    const names = namesOfSets([...boosters, ...decks, ...dons.map((row) => ({ ...row, set_id: setOfDon(row) }))]);
    names.set(PROMOTION.id, PROMOTION.name);

    const isUsable = (row: Row) => !!row.card_image?.startsWith(PICTURES) && !!row.card_name && !!row.card_image_id && !!row.set_id;
    const draft = (promo: boolean) => (row: Row): Draft[] => {
        const [, filed, inNumber = ""] = CODE.exec(row.card_set_id ?? "") ?? [];
        // Some pictures are filed under another card's number; the file name is right
        const number = filed && (codeOfFile(row)?.[1] ?? filed);
        if (!number || !row.set_id) return [];
        const suffix = (CODE.exec(row.card_image_id)?.[2] ?? inNumber).toLowerCase();
        const tags = tagsOf(row.card_name);
        const atHome = promo ? number.startsWith("P-") : compact(row.set_id).includes(number.split("-")[0]);
        const plain = suffix === "" && row.card_image_id === number;
        return [{ row, number, suffix, promo, set: promo ? PROMOTION.id : row.set_id, tags, rank: atHome && plain ? 0 : promo ? 3 : plain ? 1 : 2 }];
    };
    const drafts = [...boosters, ...decks].filter(isUsable).flatMap(draft(false)).concat(promos.filter(isUsable).flatMap(draft(true)));

    const cards = new Map<string, Draft[]>();
    for (const one of drafts) {
        const card = cards.get(one.number);
        if (card) card.push(one);
        else cards.set(one.number, [one]);
    }
    const version = ({ suffix }: Draft) => Number(/\d+$/.exec(suffix)?.[0] ?? 0);
    for (const card of cards.values()) card.sort((a, b) => a.rank - b.rank || version(a) - version(b));

    // "Mr.3 (Galdino)": a tag on every printing of a card is part of its name
    const parts = new Set<string>();
    for (const [number, card] of cards) {
        if (number.startsWith("P-")) continue;
        for (const tag of card[0].tags) if (!VERSION.test(tag) && card.every(({ tags }) => tags.includes(tag))) parts.add(tag);
    }
    const isPart = (tag: string) => parts.has(tag);

    // "Mr.3 (Galdino)" and "Mr.3(Galdino)" are one name: the most frequent spelling is used
    const written = new Map<string, Map<string, number>>();
    const nameOf = new Map<string, string>();
    for (const [number, card] of cards) {
        const name = plainName(card[0].row.card_name, isPart);
        nameOf.set(number, name);
        const ways = written.get(looseKey(name)) ?? new Map<string, number>();
        written.set(looseKey(name), ways.set(name, (ways.get(name) ?? 0) + 1));
    }
    const usualWay = (name: string) => [...written.get(looseKey(name))!].reduce((most, one) => (one[1] > most[1] ? one : most))[0];

    const taken = new Set<string>();
    const ids = new Map<Draft, string>();
    const claim = (one: Draft, id: string | undefined) => {
        if (!id || ids.has(one) || taken.has(id.toLowerCase())) return;
        taken.add(id.toLowerCase());
        ids.set(one, id);
    };
    const ordered = [...cards.entries()].sort(([a], [b]) => inOrder(a, b)).map(([, card]) => card);
    const everyDraft = ordered.flat();
    // Ids are claimed in order of preference: the number for the usual printing, then the code in the file name,
    // then the source's code, then the file name
    for (const [usual] of ordered) claim(usual, usual.number);
    const codeOf = (one: Draft) => {
        const code = codeOfFile(one.row);
        return code?.[1] === one.number ? { id: code[1] + (code[2] ?? ""), isWhole: !code[3] } : undefined;
    };
    for (const one of everyDraft) if (codeOf(one)?.isWhole) claim(one, codeOf(one)?.id);
    for (const one of everyDraft) claim(one, codeOf(one)?.id);
    for (const one of everyDraft) claim(one, one.suffix ? one.number + one.suffix : undefined);
    for (const one of everyDraft) claim(one, withoutEnding(fileOf(one.row)));

    const records = ordered.flatMap((card): OnePieceRecord[] => {
        const printed = printedOn(card);
        if (!printed) return [];
        const name = usualWay(nameOf.get(card[0].number)!);
        return card.map((one) => {
            const id = ids.get(one)!;
            const tags = one.tags.filter((tag) => !isPart(tag));
            const variant = tags.join(", ") || (/^_r\d/.test(one.suffix) ? "Reprint" : /^_p\d/.test(one.suffix) ? "Parallel" : undefined);
            return {
                id,
                ...(fileOf(one.row) === `${id}.jpg` ? {} : { file: fileOf(one.row) }),
                name,
                number: one.number,
                set: one.set,
                setName: names.get(one.set) ?? one.set,
                // One promo has "P" instead of "PR" in the source
                ...(one.row.rarity ? { rarity: one.row.rarity === "P" ? "PR" : one.row.rarity } : {}),
                ...(variant ? { variant } : {}),
                version: versionOf(variant, one.promo),
                ...printed,
                ...(one.promo ? { promo: true as const } : {}),
            };
        });
    });

    const donRecords = dons.filter((row) => row.optcg_don_name && isUsable({ ...row, set_id: setOfDon(row) })).map((row): OnePieceRecord => {
        const set = setOfDon(row);
        return {
            id: withoutEnding(fileOf(row)),
            ...(fileOf(row).endsWith(".jpg") ? {} : { file: fileOf(row) }),
            name: row.optcg_don_name!,
            short: row.card_name,
            number: row.card_image_id,
            set,
            setName: names.get(set) ?? set,
            rarity: DON,
            version: versionOf(undefined, set === PROMOTION.id),
            type: DON,
            ...(set === PROMOTION.id ? { promo: true as const } : {}),
        };
    });
    leaveOut?.(lists.flat().length - records.length - donRecords.length);
    return [...records, ...donRecords];
}

export const bulk: BulkRules<OnePieceRecord> = {
    game: ONE_PIECE,
    shape: 1,
    version: { days: 1 },
    addresses: () => CARD_LISTS,
    bytes: 3_920_000,
    read,
    isRecord: (record): record is OnePieceRecord => {
        const { id, name, number, set, setName, version, type } = (record ?? {}) as Partial<OnePieceRecord>;
        return [id, name, number, set, setName, version].every((value) => typeof value === "string" && value.trim() !== "") && [...TYPES, DON].includes(type ?? "");
    },
    minRecords: 5_400,
    maxBytes: 4_000_000,
};
