import type { AttributeValue, GameModule, PictureSource, Printing, SetInfo } from "../types";
import { bulkCardFields, bulkCatalogue, type CatalogueCard } from "../shared/bulkCatalogue";
import { bulk, DON, type OnePieceRecord } from "./bulk";
import { ONE_PIECE, onePieceIdentity, optcgApi, OPTCG_API, PICTURES } from "./description";
import { line, list } from "./list";

const DON_CARD = "DON!! Card";

function toPrinting(record: OnePieceRecord, name: string): Printing {
    const { id, file, number, set, setName, rarity, variant, promo, type, version, color, cost, power, counter, life, attribute } = record;
    const attributes: Record<string, AttributeValue | undefined> = { type, version, color, cost, power, counter, life, attribute };
    return {
        ref: { game: ONE_PIECE, source: OPTCG_API, id },
        name,
        set,
        setName,
        number,
        lang: "en",
        rarity,
        ...(variant ? { variant } : {}),
        ...(promo ? { promo } : {}),
        pictures: [{ full: `${PICTURES}${file ?? `${id}.jpg`}` }],
        attributes,
    };
}

/** Expects the records grouped by card, the usual printing of each first. Names include the number, since many cards share a name. */
export function build(records: readonly OnePieceRecord[]): { cards: CatalogueCard[]; sets: SetInfo[] } {
    const cards: (CatalogueCard & { printings: Printing[] })[] = [];
    const sets = new Map<string, SetInfo>();
    let number: string | undefined;
    for (const record of records) {
        if (!sets.has(record.set)) sets.set(record.set, { id: record.set, name: record.setName });
        const isDon = record.type === DON;
        if (record.number !== number) {
            number = record.number;
            cards.push({
                name: isDon ? record.name : `${record.name} (${number})`,
                shared: isDon ? DON_CARD : record.name,
                ...(isDon ? { aliases: [DON, ...(record.short && record.short !== DON_CARD ? [record.short] : [])] } : {}),
                printings: [],
            });
        }
        const card = cards[cards.length - 1];
        card.printings.push(toPrinting(record, card.name));
    }
    return { cards, sets: [...sets.values()] };
}

const options = (values: readonly (string | number)[]) => values.map((value) => ({ value: String(value), label: String(value) }));

const COLOR = { id: "color", label: "Color", field: "color", control: "chips", options: options(["Red", "Green", "Blue", "Purple", "Black", "Yellow"]) } as const;
const TYPE = { id: "cardType", label: "Type", field: "type", control: "chips", options: options(["Leader", "Character", "Event", "Stage", DON]) } as const;
const RARITY = {
    id: "cardRarity", label: "Rarity", field: "rarity", control: "chips",
    options: [
        { value: "L", label: "Leader" }, { value: "C", label: "Common" }, { value: "UC", label: "Uncommon" }, { value: "R", label: "Rare" },
        { value: "SR", label: "Super rare" }, { value: "SEC", label: "Secret rare" }, { value: "TR", label: "Treasure rare" },
        { value: "PR", label: "Promotion" }, { value: DON, label: DON },
    ],
} as const;

const source: PictureSource = {
    ...optcgApi,
    pictureUrl: (print, _size, face = 0) => print.pictures?.[face]?.full ?? null,
    filters: [
        { id: "set", label: "Set", field: "set", control: "set-list", options: "from-results", remembered: true },
        { id: "version", label: "Version", field: "version", control: "chips", options: options(["Standard", "Alternate art", "SP", "Manga", "Foil", "Reprint", "Promotion", "Other"]) },
        COLOR,
        TYPE,
    ],
    // The source has no release dates
    sorts: [{ id: "name", label: "Set Name", field: "name", firstDirection: "asc" }],
};

export const onePieceModule: GameModule = {
    ...onePieceIdentity,
    sources: [source],
    list,
    catalogue: bulkCatalogue({ rules: bulk, source, build, line }),
    pageFilters: [
        COLOR,
        TYPE,
        { id: "cost", label: "Cost", field: "cost", control: "chips", options: "from-results" },
        { id: "power", label: "Power", field: "power", control: "chips", options: "from-results" },
        { id: "counter", label: "Counter", field: "counter", control: "chips", options: "from-results" },
        { id: "attribute", label: "Attribute", field: "attribute", control: "chips", options: options(["Slash", "Strike", "Ranged", "Special", "Wisdom"]) },
        RARITY,
        { id: "categories", label: "Section", field: "category", control: "chips", options: "from-results" },
    ],
    pageSorts: [
        { id: "manual", label: "Manual", field: "order", firstDirection: "asc" },
        { id: "name", label: "Name", field: "name", firstDirection: "asc" },
        { id: "cardType", label: "Type", field: "type", firstDirection: "asc" },
        { id: "cardColor", label: "Color", field: "color", firstDirection: "asc" },
        { id: "cost", label: "Cost", field: "cost", firstDirection: "asc" },
        { id: "power", label: "Power", field: "power", firstDirection: "asc" },
        { id: "cardRarity", label: "Rarity", field: "rarity", firstDirection: "asc" },
    ],
    capabilities: {
        tokens: false,
        twoFaced: false,
        languages: [],
        printingOptions: [],
        listImporters: [],
        pictureListImport: null,
        tips: [
            { id: "onepiece-sample", needsServer: false, segments: ["The pictures the publisher gives out carry the word SAMPLE, and print with it. You can put your own scan on any card from its picture window."] },
            { id: "onepiece-numbers", needsServer: false, segments: ["Cards are found by their number (OP01-016). A name alone often fits dozens of cards: you then choose from their pictures."] },
            { id: "onepiece-don", needsServer: false, segments: ["Deck lists leave out DON!! cards. To print them, add a line like “10x DON!! Card” and choose a picture."] },
            { id: "onepiece-link", needsServer: false, segments: ["A deck link from ", { label: "One Piece Top Decks", url: "https://onepiecetopdecks.com" }, " can be pasted as it is: the list is in the link."] },
        ],
    },
    toCard: (print) => bulkCardFields(print),
};
