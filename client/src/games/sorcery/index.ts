/**
 * Sorcery printings have no collector numbers. The publisher's id is set, card, product and finish
 * ("001-abundance-b-s"); the part after the set is used as the number.
 */
import type { AttributeValue, Facet, GameModule, ListLine, PictureSource, Printing, SetInfo } from "../types";
import type { TokenPart } from "../../../../shared/types";
import { bulkCardFields, bulkCatalogue, type CatalogueCard } from "../shared/bulkCatalogue";
import { bulk, isSet, PROMOS, type SorceryCard, type SorceryPrint, type SorceryRecord } from "./bulk";
import { CURIOSA, curiosa, pictureAddress, SMALL_WIDTH, SORCERY, sorceryIdentity } from "./description";
import { line, list, writeLine } from "./list";

/** Exceptions to `productName`, which turns "BoxTopper" into "Box topper". */
const PRODUCTS: Record<string, string> = {
    AlphaInvestments: "Alpha Investments", TeamCovenant: "Team Covenant", StarCityGames: "Star City Games", PreconstructedDeck: "Preconstructed deck",
};
const productName = (product: string) => PRODUCTS[product] ?? product.replace(/(?<=[a-z])[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
const pictures = (file: string) => ({ full: pictureAddress("full", file), thumb: pictureAddress("thumb", file) });

const typeLine = ({ kind, sub = [] }: SorceryCard) => [kind, sub.join(" ")].filter(Boolean).join(" - ");

/** Tokens each card makes, by card name; filled by `build`. */
let made = new Map<string, TokenPart[]>();
/** Ref of the printing a bare name resolves to, with that name; filled by `build`. */
let usual = new Map<string, string>();

/** "Alpha, Booster", "Promo, Dust foil", "Beta, Box topper, blue": most printings' pictures differ only by a small symbol. */
function variantOf({ product, finish, art }: SorceryPrint, setName: string): string {
    const made = productName(product) + (finish === "Standard" ? "" : ` ${finish.toLowerCase()}${finish === "Foil" ? "" : " foil"}`);
    return [setName, made, art].filter(Boolean).join(", ");
}

function toPrinting(card: SorceryCard, print: SorceryPrint, setName: string, shared: Record<string, AttributeValue | undefined>): Printing {
    const { id, product, finish, date, artist, file, back, sharp } = print;
    const set = id.slice(0, 3);
    return {
        ref: { game: SORCERY, source: CURIOSA, id },
        name: card.name,
        set,
        setName,
        number: id.slice(4),
        lang: "en",
        released: date,
        rarity: card.rarity,
        variant: variantOf(print, setName),
        ...(set === PROMOS ? { promo: true } : {}),
        ...(back ? { faces: [{ name: card.name }, { name: card.name }] } : {}),
        // Sites are read sideways, though their files are upright
        ...(card.kind === "Site" ? { landscape: [true] } : {}),
        pictures: [file, ...(back ? [back] : [])].map(pictures),
        attributes: { ...shared, product: productName(product), finish, artist, picture: sharp ? "Sharp" : "Soft" },
    };
}

export function build(records: readonly SorceryRecord[]): { cards: CatalogueCard[]; sets: SetInfo[] } {
    const sets = records.filter(isSet).map(({ set, title, date }): SetInfo => ({ id: set, name: title, released: date }));
    const names = new Map(sets.map(({ id, name }) => [id, name]));
    const sources = records.filter((record): record is SorceryCard => !isSet(record));
    const cards = sources.map((card): CatalogueCard => {
        const { name, kind, sub, cost, elements, keywords, rarity, token, makes = [], prints } = card;
        const shared = { type: typeLine(card), kind, subtype: sub, cost, element: elements, keyword: keywords, rarity, token };
        return { name, printings: prints.map((print) => toPrinting(card, print, names.get(print.id.slice(0, 3)) ?? print.id.slice(0, 3), shared)), makes };
    });
    const types = new Map(sources.map((card) => [card.name, typeLine(card)]));
    made = new Map(cards.map(({ name, makes = [] }) => [name, makes.map((token) => ({ name: token, type_line: types.get(token) }))]));
    usual = new Map(cards.map(({ name, printings }) => [printings[0].ref.id, name]));
    return { cards, sets: sets.sort((a, b) => (a.released! < b.released! ? -1 : 1)) };
}

/** A line's `variant` is a finish: keeps only the printings that have it. */
export function narrow({ variant }: ListLine, among: readonly CatalogueCard[]): readonly CatalogueCard[] {
    if (!variant) return among;
    return among.flatMap((card) => {
        const printings = card.printings.filter(({ attributes }) => String(attributes.finish).toLowerCase() === variant);
        return printings.length > 0 ? [{ ...card, printings }] : [];
    });
}

const options = (values: readonly string[]) => values.map((value) => ({ value, label: value }));

const KIND: Facet = { id: "card-kind", label: "Type", field: "kind", control: "chips", options: options(["Avatar", "Minion", "Magic", "Aura", "Artifact", "Site"]) };
const ELEMENT: Facet = {
    id: "card-element", label: "Element", field: "element", control: "chips",
    options: [...options(["Air", "Earth", "Fire", "Water"]), { value: "None", label: "No element" }],
};
const RARITY: Facet = { id: "card-rarity", label: "Rarity", field: "rarity", control: "chips", options: options(["Ordinary", "Exceptional", "Elite", "Unique"]) };

const source: PictureSource = {
    ...curiosa,
    pictureUrl: (print, size, face = 0) => print.pictures?.[face]?.[size] ?? null,
    tileWidthPx: SMALL_WIDTH,
    filters: [
        { id: "set", label: "Set", field: "set", control: "set-list", options: "from-results", remembered: true },
        { id: "finish", label: "Finish", field: "finish", control: "chips", options: options(["Standard", "Foil", "Rainbow"]) },
        { id: "product", label: "Product", field: "product", control: "chips", options: "from-results" },
        { id: "picture", label: "Print quality", field: "picture", control: "chips", options: options(["Sharp", "Soft"]) },
        KIND,
        ELEMENT,
    ],
    sorts: [
        { id: "released", label: "Release Date", field: "released", firstDirection: "desc" },
        { id: "name", label: "Set Name", field: "setName", firstDirection: "asc" },
    ],
};

export const sorceryModule: GameModule = {
    ...sorceryIdentity,
    sources: [source],
    list: { ...list, write: (card, quantity) => writeLine(card, quantity, usual.get(card.ref ?? "") === card.name) },
    catalogue: bulkCatalogue({ rules: bulk, source, build, line, narrow, tokens: true }),
    pageFilters: [
        { id: "categories", label: "Deck Sections", field: "category", control: "chips", options: "from-results" },
        KIND,
        ELEMENT,
        { id: "card-cost", label: "Cost", field: "cost", control: "chips", options: "from-results" },
        RARITY,
        { id: "card-subtype", label: "Subtype", field: "subtype", control: "chips", options: "from-results" },
        { id: "card-keyword", label: "Keyword", field: "keyword", control: "chips", options: "from-results" },
    ],
    pageSorts: [
        { id: "manual", label: "Manual", field: "order", firstDirection: "asc" },
        { id: "name", label: "Name", field: "name", firstDirection: "asc" },
        { id: "card-kind", label: "Type", field: "kind", firstDirection: "asc" },
        { id: "card-element", label: "Element", field: "element", firstDirection: "asc" },
        { id: "card-cost", label: "Cost", field: "cost", firstDirection: "asc" },
        { id: "card-rarity", label: "Rarity", field: "rarity", firstDirection: "asc" },
    ],
    capabilities: {
        tokens: true,
        twoFaced: true,
        languages: [],
        printingOptions: [],
        listImporters: [],
        pictureListImport: null,
        tips: [
            { id: "sorcery-resolution", needsServer: false, segments: ["The pictures of some older sets are small, about 150 DPI, and print softer than the others. A card comes with a printing that has a large picture, when there is one."] },
            { id: "sorcery-printings", needsServer: false, segments: ["For a certain printing add a set, a finish or both, for example (Alpha) [foil], or the printing’s own name, for example [006-begone-b-f]. You can also choose it from the card’s pictures."] },
            { id: "sorcery-sites", needsServer: false, segments: ["Sites are read sideways and print upright, like every other card."] },
            { id: "sorcery-backs", needsServer: false, segments: ["Sites have another card back than the other cards. Select them on the page to give them a back of their own."] },
        ],
    },
    toCard: (print) => bulkCardFields(print, made.get(print.name) ?? []),
};
