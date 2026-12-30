/**
 * The invented game's catalogue: one download, given in pages (fixtures/), and
 * how its records become cards.
 */
import type { BulkRules, Printing, SetInfo } from "../types";
import type { CatalogueCard } from "../shared/bulkCatalogue";
import { INVENTED, LANTERN_INDEX } from "./description.testutil";

export interface InventedRecord {
    /** The printing: "HB1-004-A". Not always unique by set and number. */
    id: string;
    /** The card, for a name that several cards have with no colour to tell them apart */
    card?: string;
    name: string;
    color?: "red" | "yellow" | "blue";
    set: string;
    number: string;
    rarity: string;
    type: string;
    image: string;
    back?: { name: string; image: string };
    /** Whether each face is read sideways */
    sideways?: boolean[];
    /** The name in other languages, each with pictures of its own */
    names?: Partial<Record<"de" | "fr", string>>;
    makes?: string[];
    token?: boolean;
}

interface Page {
    version: string;
    page: number;
    pages: number;
    cards: InventedRecord[];
}

const FIRST_PAGE = "https://data.lantern-tide.example/cards.json?page=1";
export const VERSION_ADDRESS = "https://data.lantern-tide.example/version.json";

export const inventedBulk: BulkRules<InventedRecord> = {
    game: INVENTED,
    shape: 1,
    version: { ask: async (fetchText) => (JSON.parse(await fetchText(VERSION_ADDRESS)) as { version: string }).version },
    addresses: () => [FIRST_PAGE],
    more: (first) => {
        const { pages } = JSON.parse(first) as Page;
        return Array.from({ length: pages - 1 }, (_, i) => FIRST_PAGE.replace(/1$/, String(i + 2)));
    },
    bytes: 6_000,
    read: (texts, leaveOut) => texts.flatMap((text, i) => {
        const { page, cards } = JSON.parse(text) as Page;
        if (page !== i + 1 || !Array.isArray(cards)) throw new Error("Not a page of the catalogue");
        // One card has no picture yet
        const shown = cards.filter(({ image }) => image);
        leaveOut?.(cards.length - shown.length);
        return shown;
    }),
    isRecord: (record): record is InventedRecord => {
        const { id, name, set, number, image } = (record ?? {}) as Partial<InventedRecord>;
        return [id, name, set, number, image].every((value) => typeof value === "string" && value.length > 0);
    },
    minRecords: 25,
    maxBytes: 100_000,
};

/** A card with its printings, the usual one first. */
export type InventedCard = CatalogueCard;

const tellingName = (record: InventedRecord) => {
    const told = record.color ?? record.card;
    return told ? `${record.name} (${told})` : record.name;
};

function toPrinting(record: InventedRecord): Printing {
    const { color, back, type } = record;
    return {
        ref: { game: INVENTED, source: LANTERN_INDEX, id: record.id },
        name: tellingName(record),
        set: record.set,
        number: record.number,
        lang: "en",
        rarity: record.rarity,
        ...(color ? { variant: color } : {}),
        ...(back ? { faces: [{ name: record.name }, { name: back.name }] } : {}),
        ...(record.sideways ? { landscape: record.sideways } : {}),
        pictures: [{ full: record.image }, ...(back ? [{ full: back.image }] : [])],
        attributes: { type, ...(color ? { color } : {}), ...(record.token ? { token: true } : {}) },
    };
}

/** The records as cards, in the order they stand. */
export function buildInvented(records: readonly InventedRecord[]): { cards: InventedCard[]; sets: SetInfo[] } {
    const cards = new Map<string, InventedCard & { printings: Printing[] }>();
    for (const record of records) {
        const name = tellingName(record);
        const card = cards.get(name) ?? {
            name,
            ...(name !== record.name ? { shared: record.name } : {}),
            aliases: [
                ...(record.back ? [record.back.name] : []),
                ...Object.entries(record.names ?? {}).map(([lang, text]) => ({ text, lang })),
            ],
            printings: [],
            ...(record.makes ? { makes: record.makes } : {}),
        };
        card.printings.push(toPrinting(record));
        cards.set(name, card);
    }
    const sets = [...new Set(records.map((record) => record.set))].map((id) => ({ id, name: `Set ${id}` }));
    return { cards: [...cards.values()], sets };
}

/** A printing in another language: its name and its pictures in it, or the same printing when it has none. */
export function inventedInLanguage(record: InventedRecord | undefined, print: Printing, lang: string): Printing {
    const name = record?.names?.[lang as "de" | "fr"];
    if (!name) return print;
    return { ...print, name, lang, pictures: print.pictures?.map(({ full }) => ({ full: full.replace("/cards/", `/cards/${lang}/`) })) };
}
