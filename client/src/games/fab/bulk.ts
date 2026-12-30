/**
 * Flesh and Blood's card list. The source publishes it as JavaScript; it is parsed as text and never executed.
 * Runs in a worker: import only types, this game's description and the shared readers.
 */
import type { BulkRules } from "../types";
import { readEnumLabels, readLiterals } from "../shared/literals";
import { FAB } from "./description";

export interface FabPrint {
    /** Printed number: "WTR167", three characters for the set and three digits */
    c: string;
    /** Picture name, unique to the printing, when it is not just the number: "U-WTR167-RF" */
    i?: string;
    rarity: string;
    /** "Rainbow", "Cold", "Gold"; absent when not foil */
    foil?: string;
    /** "Alternate Art", "Extended Art"… */
    treat?: string[];
    /** "Alpha", "First", "Unlimited" */
    ed?: string;
    /** Picture name of the back of a two-faced card */
    back?: string;
}

/** A card in one colour. The back of a two-faced card has no record of its own. */
export interface FabCard {
    name: string;
    /** 1 red, 2 yellow, 3 blue, 4 purple; absent when colourless */
    pitch?: number;
    /** Printed type line: "Generic Action - Attack" */
    line: string;
    types: string[];
    sub?: string[];
    classes: string[];
    talents?: string[];
    /** A string for costs with an X */
    cost?: number | string;
    /** The card is read sideways */
    side?: true;
    back?: { name: string; pitch?: number };
    nick?: string[];
    /** Cards it creates in play */
    makes?: { name: string; pitch?: number }[];
    /** Printings with a front picture, the usual one first */
    prints: FabPrint[];
}

/** One record per code: a release with several codes gives several sets. */
export interface FabSet {
    set: string;
    title: string;
    /** "2019-10-11"; absent for promos */
    date?: string;
}

export type FabRecord = FabCard | FabSet;

export const isSet = (record: FabRecord): record is FabSet => "set" in record;

interface SourceCard {
    cardIdentifier: string;
    name: string;
    pitch?: number;
    typeText: string;
    types: string[];
    subtypes?: string[];
    classes: string[];
    talents?: string[];
    keywords?: string[];
    cost?: number;
    specialCost?: string;
    defaultImage: string;
    isCardBack?: boolean;
    nicknames?: string[];
    createdExtras?: string[];
    printings: {
        identifier: string;
        image?: string;
        oppositeImage?: string;
        rarity: string;
        foiling?: string;
        treatments?: string[];
        edition?: string;
    }[];
}

interface SourceRelease {
    release: string;
    releaseDate?: string;
    releaseType?: string;
    setIdentifiers: string[];
}

const PACKAGES = "https://cdn.jsdelivr.net/npm/@flesh-and-blood";
export const VERSION_ADDRESS = "https://data.jsdelivr.com/v1/packages/npm/@flesh-and-blood/cards/resolved?specifier=latest";

/** Enums whose labels are not in the downloaded file: the member name is used instead */
const NAMED_BY_MEMBER = new Set(["Language", "ReleaseType"]);

const isOfBack = (image: string) => image.endsWith("_BACK");
/** Promos in another language ("JA_…"): never the usual printing */
const isForeign = (image: string) => /^[A-Z]{2}_/.test(image);

function listOf<T>(values: Map<string, unknown>, name: string): T[] {
    const list = values.get(name);
    if (!Array.isArray(list) || list.length === 0) throw new Error(`No list of ${name}`);
    return list as T[];
}

function setsOf(releases: readonly SourceRelease[]): Map<string, FabSet> {
    const sets = new Map<string, FabSet>();
    for (const { release, releaseDate, setIdentifiers } of releases) {
        for (const code of setIdentifiers) {
            const set = code.toUpperCase();
            const title = setIdentifiers.length > 1 ? `${release} (${set})` : release;
            if (!sets.has(set)) sets.set(set, { set, title, ...(releaseDate ? { date: releaseDate.slice(0, 10) } : {}) });
        }
    }
    return sets;
}

/**
 * Puts first the printing used when a list line names none: the source's default if it is plain, else the newest
 * plain one, else the default. Plain: not foil, no treatment, not foreign, not a white-bordered reprint.
 */
function usualFirst(prints: FabPrint[], shown: string, sets: ReadonlyMap<string, FabSet>, whiteBordered: ReadonlySet<string>): FabPrint[] {
    const imageOf = (print: FabPrint) => print.i ?? print.c;
    const setOf = (print: FabPrint) => print.c.slice(0, 3);
    const dateOf = (print: FabPrint) => sets.get(setOf(print))?.date ?? "";
    const isPlain = (print: FabPrint) => !print.foil && !print.treat && !isForeign(imageOf(print)) && !whiteBordered.has(setOf(print));
    const theirs = prints.find((print) => imageOf(print) === shown);
    const plain = prints.filter(isPlain);
    const newest = plain.reduce<FabPrint | undefined>((latest, print) => (!latest || dateOf(print) > dateOf(latest) ? print : latest), undefined);
    const usual = (theirs && isPlain(theirs) ? theirs : newest) ?? theirs ?? prints.find((print) => !isForeign(imageOf(print))) ?? prints[0];
    return [usual, ...prints.filter((print) => print !== usual)];
}

function toRecord(card: SourceCard, byId: ReadonlyMap<string, SourceCard>, backs: ReadonlyMap<string, SourceCard>, sets: ReadonlyMap<string, FabSet>, whiteBordered: ReadonlySet<string>): FabCard | null {
    const { name, pitch, typeText, types, subtypes = [], classes, talents = [], keywords = [], nicknames = [] } = card;
    const prints = card.printings.flatMap(({ identifier, image, oppositeImage, rarity, foiling, treatments, edition }): FabPrint[] => (!image || isOfBack(image) ? [] : [{
        c: identifier,
        ...(image !== identifier ? { i: image } : {}),
        rarity,
        ...(foiling ? { foil: foiling } : {}),
        ...(treatments?.length ? { treat: treatments } : {}),
        ...(edition ? { ed: edition } : {}),
        ...(oppositeImage ? { back: oppositeImage } : {}),
    }]));
    if (prints.length === 0) return null;
    const colored = (other: SourceCard) => ({ name: other.name, ...(other.pitch ? { pitch: other.pitch } : {}) });
    const back = backs.get(prints.find((print) => print.back)?.back ?? "");
    // Card backs are skipped: they come with their front
    const makes = (card.createdExtras ?? []).flatMap((id) => { const made = byId.get(id); return made && !made.isCardBack ? [colored(made)] : []; });
    const cost = card.cost ?? card.specialCost;
    return {
        name,
        ...(pitch ? { pitch } : {}),
        line: typeText,
        types,
        ...(subtypes.length ? { sub: subtypes } : {}),
        classes,
        ...(talents.length ? { talents } : {}),
        ...(cost !== undefined ? { cost } : {}),
        ...(keywords.includes("Meld") || (subtypes.includes("Landmark") && !types.includes("Macro")) ? { side: true as const } : {}),
        ...(back ? { back: colored(back) } : {}),
        ...(nicknames.length ? { nick: nicknames } : {}),
        ...(makes.length ? { makes } : {}),
        prints: usualFirst(prints, card.defaultImage, sets, whiteBordered),
    };
}

const inOrder = (a: FabCard, b: FabCard) => (a.name === b.name ? (a.pitch ?? 0) - (b.pitch ?? 0) : a.name < b.name ? -1 : 1);

const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);

export const bulk: BulkRules<FabRecord> = {
    game: FAB,
    shape: 1,
    version: { ask: async (fetchText) => (JSON.parse(await fetchText(VERSION_ADDRESS)) as { version: string }).version },
    // Both packages are always published under the same version
    addresses: (version) => [
        `${PACKAGES}/cards@${version}/dist/cards.js`,
        `${PACKAGES}/cards@${version}/dist/releases.js`,
        `${PACKAGES}/types@${version}/dist/interfaces.js`,
    ],
    bytes: 11_500_000,
    read: ([cardsFile, releasesFile, labelsFile]) => {
        const labels = readEnumLabels(labelsFile);
        const member = (enumeration: string, name: string): string => {
            if (NAMED_BY_MEMBER.has(enumeration)) return name;
            const label = labels.get(`${enumeration}.${name}`);
            if (label === undefined) throw new Error(`No label for ${enumeration}.${name}`);
            return label;
        };
        const cards = listOf<SourceCard>(readLiterals(cardsFile, member), "cards");
        const releases = listOf<SourceRelease>(readLiterals(releasesFile, member), "releases");
        const sets = setsOf(releases);
        const whiteBordered = new Set(releases.filter(({ releaseType }) => releaseType === "HistoryPack").flatMap(({ setIdentifiers }) => setIdentifiers.map((code) => code.toUpperCase())));
        const byId = new Map(cards.map((card) => [card.cardIdentifier, card]));
        const backs = new Map(cards.flatMap((card) => card.printings.flatMap(({ image }) => (image && isOfBack(image) ? [[image, card] as const] : []))));
        const records = cards.flatMap((card) => (card.isCardBack ? [] : toRecord(card, byId, backs, sets, whiteBordered) ?? [])).sort(inOrder);
        const used = new Set(records.flatMap((card) => card.prints.map((print) => print.c.slice(0, 3))));
        return [...records, ...[...sets.values()].filter(({ set }) => used.has(set))];
    },
    isRecord: (record): record is FabRecord => {
        if (typeof record !== "object" || record === null) return false;
        if ("set" in record) return isText(record.set) && isText((record as Partial<FabSet>).title);
        const { name, pitch, line, types, classes, prints } = record as Partial<FabCard>;
        return isText(name) && (pitch === undefined || [1, 2, 3, 4].includes(pitch)) && isText(line) && isTexts(types) && isTexts(classes)
            && Array.isArray(prints) && prints.length > 0 && prints.every((print) => /^[A-Z0-9]{3}\d{3}$/.test(print.c) && (print.i === undefined || isText(print.i)) && isText(print.rarity));
    },
    minRecords: 5_000,
    maxBytes: 6_000_000,
};
