import type { AttributeValue, GameModule, ListLine, PictureSource, Printing, SetInfo } from "../types";
import type { TokenPart } from "../../../../shared/types";
import { bulkCardFields, bulkCatalogue, type BulkCatalogueOptions, type CatalogueCard } from "../shared/bulkCatalogue";
import { bulk, DOMAINS, RARITIES, TYPES, VERSIONS, type RiftboundRecord } from "./bulk";
import { pictureAddress, RIFTBOUND, riftboundIdentity, RIFTCODEX, riftcodex, SMALL_WIDTH } from "./description";
import { line, list, SECTIONS, writeLine } from "./list";

const STANDARD = "Standard";
const TOKEN = "Token";

/** Tokens each card makes, by card name; filled by `build`. */
let made = new Map<string, TokenPart[]>();
/** Ref of the printing a bare name resolves to, with that name; filled by `build`. */
let usual = new Map<string, string>();

const fullName = ({ name, title }: RiftboundRecord) => (title ? `${name}, ${title}` : name);
const typeLine = ({ type, supertype }: RiftboundRecord) => (supertype ? `${supertype} ${type}` : type);

function toPrinting(record: RiftboundRecord): Printing {
    const { code, set, setName, number, released, rarity, variant, type, supertype, domain, energy, might, file, lies } = record;
    const attributes: Record<string, AttributeValue | undefined> = {
        type: typeLine(record),
        kind: supertype ? [type, supertype] : [type],
        version: variant && (VERSIONS as readonly string[]).includes(variant) ? variant : STANDARD,
        domain,
        energy,
        might,
        token: supertype === TOKEN ? true : undefined,
    };
    return {
        ref: { game: RIFTBOUND, source: RIFTCODEX, id: code },
        name: fullName(record),
        set,
        setName,
        number,
        lang: "en",
        ...(released ? { released } : {}),
        rarity,
        ...(variant ? { variant } : {}),
        ...(lies ? { landscape: [true] } : {}),
        pictures: [{ full: pictureAddress("full", file), thumb: pictureAddress("thumb", file, lies) }],
        attributes,
    };
}

/** Relies on the records' order: grouped by card, the usual printing first. */
export function build(records: readonly RiftboundRecord[]): { cards: CatalogueCard[]; sets: SetInfo[] } {
    const cards: (CatalogueCard & { printings: Printing[] })[] = [];
    const sets = new Map<string, SetInfo>();
    for (const record of records) {
        const { set, setName, released, title, type, makes, also } = record;
        if (!sets.has(set)) sets.set(set, { id: set, name: setName, ...(released ? { released } : {}) });
        const print = toPrinting(record);
        const card = cards[cards.length - 1];
        if (card?.name === print.name) {
            card.printings.push(print);
            continue;
        }
        cards.push({
            name: print.name,
            ...(title ? { shared: record.name } : {}),
            // A legend's card shows only the title
            ...(title && type === "Legend" ? { aliases: [title] } : {}),
            printings: [print],
            // Printings merged into this one because they share its picture
            ...(also ? { codes: also } : {}),
            ...(makes ? { makes } : {}),
        });
    }

    const types = new Map(cards.map(({ name, printings: [first] }) => [name, first.attributes.type as string]));
    made = new Map(cards.map(({ name, makes = [] }) => [name, makes.map((token) => ({ name: token, type_line: types.get(token) }))]));
    // A name that several titled cards share resolves to none of them
    const shared = new Set(cards.map((card) => card.shared));
    usual = new Map(cards.filter(({ name }) => !shared.has(name)).map(({ name, printings: [first] }) => [first.ref.id, name]));

    const bySet = (a: SetInfo, b: SetInfo) => (a.released ?? "").localeCompare(b.released ?? "") || a.id.localeCompare(b.id);
    return { cards, sets: [...sets.values()].sort(bySet) };
}

/** Keeps the cards that have the requested version ("Alternate art") and puts those printings first. */
export function narrow({ variant }: ListLine, among: readonly CatalogueCard[]): readonly CatalogueCard[] {
    if (!variant) return among;
    return among.flatMap((card) => {
        const wanted = card.printings.filter((print) => print.variant === variant);
        return wanted.length > 0 ? [{ ...card, printings: [...wanted, ...card.printings.filter((print) => !wanted.includes(print))] }] : [];
    });
}

/** For an unknown title: the same title without "the" ("Ornn, the Fire Below the Mountain"), else every card of that champion. */
const offers: BulkCatalogueOptions<RiftboundRecord>["offers"] = ({ name }, names) => {
    const [, champion, title] = /^(.+?)(?:,\s+|\s+[-\u2013\u2014]\s+)(.+)$/.exec(name) ?? [];
    if (!champion) return [];
    const bare = names.exact(`${champion}, ${title.replace(/^the\s+/i, "")}`);
    return bare.length > 0 ? bare : names.exact(champion);
};

const options = (values: readonly string[]) => values.map((value) => ({ value, label: value }));

const DOMAIN = { id: "domain", label: "Domain", field: "domain", control: "chips", options: options(DOMAINS) } as const;
const TYPE = { id: "cardType", label: "Type", field: "kind", control: "chips", options: options([...TYPES, "Champion", TOKEN]) } as const;

const source: PictureSource = {
    ...riftcodex,
    pictureUrl: (print, size) => print.pictures?.[0]?.[size] ?? null,
    tileWidthPx: SMALL_WIDTH,
    filters: [
        { id: "set", label: "Set", field: "set", control: "set-list", options: "from-results", remembered: true },
        { id: "version", label: "Version", field: "version", control: "chips", options: options([STANDARD, ...VERSIONS]) },
        DOMAIN,
        TYPE,
    ],
    sorts: [
        { id: "released", label: "Release Date", field: "released", firstDirection: "desc" },
        { id: "name", label: "Set Name", field: "setName", firstDirection: "asc" },
    ],
};

export const riftboundModule: GameModule = {
    ...riftboundIdentity,
    sources: [source],
    list: { ...list, write: (card, quantity) => writeLine(card, quantity, usual.get(card.ref ?? "") === card.name) },
    catalogue: bulkCatalogue({ rules: bulk, source, build, line, narrow, offers, tokens: true }),
    pageFilters: [
        TYPE,
        DOMAIN,
        { id: "energy", label: "Energy", field: "energy", control: "chips", options: "from-results" },
        { id: "might", label: "Might", field: "might", control: "chips", options: "from-results" },
        { id: "cardRarity", label: "Rarity", field: "rarity", control: "chips", options: options(RARITIES) },
        { id: "categories", label: "Section", field: "category", control: "chips", options: options(SECTIONS) },
    ],
    pageSorts: [
        { id: "manual", label: "Manual", field: "order", firstDirection: "asc" },
        { id: "name", label: "Name", field: "name", firstDirection: "asc" },
        { id: "cardType", label: "Type", field: "type", firstDirection: "asc" },
        { id: "domain", label: "Domain", field: "domain", firstDirection: "asc" },
        { id: "energy", label: "Energy", field: "energy", firstDirection: "asc" },
        { id: "might", label: "Might", field: "might", firstDirection: "asc" },
        { id: "cardRarity", label: "Rarity", field: "rarity", firstDirection: "asc" },
    ],
    capabilities: {
        tokens: true,
        twoFaced: false,
        languages: [],
        printingOptions: [],
        listImporters: [],
        pictureListImport: null,
        tips: [
            { id: "riftbound-names", needsServer: false, segments: ["Write champions and legends with their title, for example Jinx, Rebel. With the name alone you choose among its cards."] },
            { id: "riftbound-deck-code", needsServer: false, segments: ["A deck code from ", { label: "Piltover Archive", url: "https://piltoverarchive.com" }, " can be pasted as it is: there, Export and then Deck code."] },
            { id: "riftbound-new-set", needsServer: false, segments: ["The cards of a new set are missing until RiftCodex adds them. Until then, add your own pictures of them."] },
            { id: "riftbound-promos", needsServer: false, segments: ["Promo and metal printings have the same picture as the normal one, so they are not listed on their own."] },
            { id: "riftbound-battlefields", needsServer: false, segments: ["Battlefields are read sideways and are turned to print upright, like every other card."] },
        ],
    },
    toCard: (print) => bulkCardFields(print, made.get(print.name) ?? []),
};
