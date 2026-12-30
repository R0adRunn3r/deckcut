import type { AttributeValue, GameModule, PictureSource, Printing, SetInfo } from "../types";
import { bulkCardFields, bulkCatalogue, type BulkCatalogueOptions, type CatalogueCard } from "../shared/bulkCatalogue";
import { bulk, fullName, INKS, KINDS, TYPES, type LorcanaRecord } from "./bulk";
import { LORCANA, lorcanaIdentity, LORCAST, lorcast, pictureAddress } from "./description";
import { dreamborn, line, list } from "./list";

function toPrinting(record: LorcanaRecord): Printing {
    const { id, changed, onlyLarge, set, setName, number, released, rarity, variant, kind, type, ink, cost, inkable, classes, landscape } = record;
    const attributes: Record<string, AttributeValue | undefined> = { type, kind, ink, cost, inkable: inkable ? "Yes" : "No", classification: classes };
    return {
        ref: { game: LORCANA, source: LORCAST, id },
        name: fullName(record),
        set,
        setName,
        number,
        lang: "en",
        released,
        rarity,
        ...(variant ? { variant } : {}),
        ...(/^\d+$/.test(set) ? {} : { promo: true }),
        // The picture file is upright even for sideways cards
        ...(landscape ? { landscape: [true] } : {}),
        pictures: [{ full: pictureAddress("full", id, changed), thumb: pictureAddress(onlyLarge ? "large" : "normal", id, changed) }],
        attributes,
    };
}

/** Expects the records grouped by card, the usual printing of each first. */
export function build(records: readonly LorcanaRecord[]): { cards: CatalogueCard[]; sets: SetInfo[] } {
    const cards: (CatalogueCard & { printings: Printing[] })[] = [];
    const sets = new Map<string, SetInfo>();
    for (const record of records) {
        if (!sets.has(record.set)) sets.set(record.set, { id: record.set, name: record.setName, released: record.released });
        const print = toPrinting(record);
        const card = cards[cards.length - 1];
        if (card?.name === print.name) card.printings.push(print);
        else cards.push({ name: print.name, ...(record.version ? { shared: record.name } : {}), printings: [print] });
    }
    const bySet = (a: SetInfo, b: SetInfo) => (a.released! < b.released! ? -1 : a.released! > b.released! ? 1 : a.id < b.id ? -1 : 1);
    return { cards, sets: [...sets.values()].sort(bySet) };
}

/** For an unknown version: the existing versions of the same name. */
const offers: BulkCatalogueOptions<LorcanaRecord>["offers"] = ({ name }, names) => {
    const dash = /\s+[-\u2013\u2014]\s+/.exec(name);
    return dash ? names.exact(name.slice(0, dash.index)) : [];
};

const options = (values: readonly string[]) => values.map((value) => ({ value, label: value }));

const INK = { id: "ink", label: "Ink", field: "ink", control: "chips", options: options(INKS) } as const;
const TYPE = { id: "cardType", label: "Type", field: "type", control: "chips", options: options(TYPES) } as const;
const RARITY = {
    id: "cardRarity", label: "Rarity", field: "rarity", control: "chips",
    options: options(["Common", "Uncommon", "Rare", "Super Rare", "Legendary", "Epic", "Enchanted", "Iconic", "Promo"]),
} as const;

const source: PictureSource = {
    ...lorcast,
    pictureUrl: (print, size, face = 0) => print.pictures?.[face]?.[size] ?? print.pictures?.[face]?.full ?? null,
    tileWidthPx: 488,
    filters: [
        { id: "set", label: "Set", field: "set", control: "set-list", options: "from-results", remembered: true },
        { id: "version", label: "Version", field: "kind", control: "chips", options: options(KINDS) },
        INK,
        TYPE,
    ],
    sorts: [
        { id: "released", label: "Release Date", field: "released", firstDirection: "desc" },
        { id: "name", label: "Set Name", field: "setName", firstDirection: "asc" },
    ],
};

export const lorcanaModule: GameModule = {
    ...lorcanaIdentity,
    sources: [source],
    list,
    catalogue: bulkCatalogue({ rules: bulk, source, build, line, offers }),
    pageFilters: [
        INK,
        TYPE,
        { id: "cost", label: "Cost", field: "cost", control: "chips", options: "from-results" },
        { id: "inkable", label: "Inkable", field: "inkable", control: "chips", options: options(["Yes", "No"]) },
        { id: "classification", label: "Classification", field: "classification", control: "chips", options: "from-results" },
        RARITY,
        { id: "categories", label: "Section", field: "category", control: "chips", options: "from-results" },
    ],
    pageSorts: [
        { id: "manual", label: "Manual", field: "order", firstDirection: "asc" },
        { id: "name", label: "Name", field: "name", firstDirection: "asc" },
        { id: "cardType", label: "Type", field: "type", firstDirection: "asc" },
        { id: "ink", label: "Ink", field: "ink", firstDirection: "asc" },
        { id: "cost", label: "Cost", field: "cost", firstDirection: "asc" },
        { id: "cardRarity", label: "Rarity", field: "rarity", firstDirection: "asc" },
    ],
    capabilities: {
        tokens: false,
        twoFaced: false,
        languages: [],
        printingOptions: [],
        listImporters: [dreamborn],
        pictureListImport: null,
        tips: [
            { id: "lorcana-names", needsServer: false, segments: ["Write cards as Name - Version, for example Elsa - Snow Queen. With the name alone you choose among its versions."] },
            { id: "lorcana-printings", needsServer: false, segments: ["Words such as (Enchanted) after a name are not read. For a certain printing add its set and number, for example (9-210), or choose it from the card's pictures."] },
            { id: "lorcana-link", needsServer: false, segments: ["A deck link from ", { label: "Dreamborn", url: "https://dreamborn.ink" }, " can be pasted as it is, and so can the links it makes to play a deck elsewhere."] },
            { id: "lorcana-locations", needsServer: false, segments: ["Locations are read sideways and print upright, like every other card."] },
        ],
    },
    toCard: (print) => bulkCardFields(print),
};
