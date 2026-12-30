import type { TokenPart } from "../../../../shared/types";
import type { AttributeValue, Facet, FacetOption, GameModule, ListLine, PictureSource, Printing, SetInfo } from "../types";
import { bulkCardFields, bulkCatalogue, type CatalogueCard } from "../shared/bulkCatalogue";
import type { NameIndex } from "../shared/names";
import { ASPECTS, bulk, fullName, isSet, isSmall, KINDS, TYPES, type SwuCard, type SwuPrint, type SwuRecord } from "./bulk";
import { pictureAddress, SWU, swuapi, SWUAPI, swuIdentity } from "./description";
import { line, list, writeLine } from "./list";

/** Tokens each card makes, by card name; filled by `build`. */
let made = new Map<string, TokenPart[]>();
/** Ref of the printing a bare name resolves to, with that name; filled by `build`. */
let usual = new Map<string, string>();

const isToken = ({ type }: SwuCard) => type.includes("Token");

/** Faces read sideways: a leader's first, and all of a base or of the Force token. */
function sidewaysOf({ type }: SwuCard, faces: number): boolean[] | undefined {
    if (type === "Leader") return [true, false].slice(0, faces);
    return type === "Base" || type === "Force Token" ? Array.from({ length: faces }, () => true) : undefined;
}

/** Decodes `SwuPrint.pics`: a small copy has its height in its file name. */
function picturesOf({ id, pics }: SwuPrint): NonNullable<Printing["pictures"]> {
    return pics.map((pic, face) => {
        if (isSmall(pic)) return { full: pictureAddress(pic, id, face, "small") };
        const [file, height = "559"] = pic.split("@");
        const thumb = height === "0" ? {} : { thumb: pictureAddress(`${file}-400x${height}.webp`, id, face, "large") };
        return { full: pictureAddress(`${file}.png`, id, face, "large"), ...thumb };
    });
}

function toPrinting(card: SwuCard, print: SwuPrint, attributes: Record<string, AttributeValue | undefined>, sets: ReadonlyMap<string, SetInfo>): Printing {
    const name = fullName(card);
    const [set, number] = print.id.split(/[_-]/);
    const pictures = picturesOf(print);
    const sideways = sidewaysOf(card, pictures.length);
    return {
        ref: { game: SWU, source: SWUAPI, id: print.id },
        name,
        set,
        setName: sets.get(set)?.name,
        number,
        lang: "en",
        released: sets.get(set)?.released,
        rarity: print.rarity,
        ...(print.variant ? { variant: print.variant } : {}),
        ...(print.kind === "Promo" ? { promo: true } : {}),
        ...(pictures.length > 1 ? { faces: [{ name }, { name: `${card.type === "Leader" ? "Leader Unit" : "Other side"}: ${name}` }] } : {}),
        ...(sideways ? { landscape: sideways } : {}),
        pictures,
        attributes: { ...attributes, version: print.kind },
    };
}

export function build(records: readonly SwuRecord[]): { cards: CatalogueCard[]; sets: SetInfo[] } {
    const day = ({ released }: SetInfo) => released ?? "9999";
    const sets = records.filter(isSet)
        .map(({ set, title, date }): SetInfo => ({ id: set, name: title, ...(date ? { released: date } : {}) }))
        .sort((a, b) => (day(a) < day(b) ? -1 : day(a) > day(b) ? 1 : a.id < b.id ? -1 : 1));
    const setsById = new Map(sets.map((set) => [set.id, set]));
    const sources = records.filter((record): record is SwuCard => !isSet(record));

    const cards = sources.map((card): CatalogueCard => {
        const { name, subtitle, type, aspects, arena, traits, cost, power, hp, makes = [] } = card;
        const attributes = {
            type: traits ? `${type} - ${traits.join(", ")}` : type,
            kind: isToken(card) ? "Token" : type,
            aspect: aspects ?? ["None"],
            arena, cost, power, hp,
            trait: traits,
            token: isToken(card) || undefined,
        };
        return {
            name: fullName(card),
            ...(subtitle ? { shared: name } : {}),
            aliases: aliasesOf(card),
            printings: card.prints.map((print) => toPrinting(card, print, attributes, setsById)),
            makes,
        };
    });

    const types = new Map(cards.map(({ name, printings }) => [name, String(printings[0].attributes.type)]));
    made = new Map(cards.map(({ name, makes }) => [name, makes!.map((token) => ({ name: token, type_line: types.get(token) }))]));
    // "The Darksaber" is a card and also the name of two others: alone it resolves to none of them
    const shared = new Set(cards.map((card) => card.shared));
    usual = new Map(cards.filter(({ name }) => !shared.has(name)).map(({ name, printings }) => [printings[0].ref.id, name]));
    return { cards, sets };
}

/** The source has both "C-3P0" and "C-3PO". */
function aliasesOf({ name, subtitle }: SwuCard): string[] {
    const other = name.replace(/^([A-Z]-\d[A-Z])([0O])$/, (_, droid: string, last: string) => droid + (last === "0" ? "O" : "0"));
    return other === name ? [] : [other, fullName({ name: other, subtitle })];
}

/** A partial name that matches more cards than this offers none. */
const MOST_OFFERED = 60;

/** For an unknown subtitle, the cards of the name before it; for a partial name ("Vader"), the cards that contain it. */
export function offers({ name }: ListLine, names: NameIndex<CatalogueCard>): readonly CatalogueCard[] {
    for (const { index } of name.matchAll(/\s*(?:\||:|,|\s[-\u2013\u2014]\s|\()\s*/g)) {
        const known = names.exact(name.slice(0, index));
        if (known.length > 0) return known;
    }
    const near = names.containing(name, MOST_OFFERED + 1);
    return near.length > MOST_OFFERED ? [] : near;
}

const options = (values: readonly string[]): FacetOption[] => values.map((value) => ({ value, label: value }));

const aspect: Facet = { id: "aspect", label: "Aspect", field: "aspect", control: "chips", options: [...options(ASPECTS), { value: "None", label: "No aspect" }] };
const kind: Facet = { id: "kind", label: "Type", field: "kind", control: "chips", options: options(TYPES) };

const source: PictureSource = {
    ...swuapi,
    pictureUrl: (print, size, face = 0) => print.pictures?.[face]?.[size] ?? print.pictures?.[face]?.full ?? null,
    tileWidthPx: 400,
    filters: [
        { id: "set", label: "Set", field: "set", control: "set-list", options: "from-results", remembered: true },
        { id: "version", label: "Version", field: "version", control: "chips", options: options(KINDS) },
        kind,
        aspect,
    ],
    sorts: [
        { id: "released", label: "Release Date", field: "released", firstDirection: "desc" },
        { id: "name", label: "Set Name", field: "setName", firstDirection: "asc" },
    ],
};

export const swuModule: GameModule = {
    ...swuIdentity,
    sources: [source],
    list: { ...list, write: (card, quantity) => writeLine(card, quantity, usual.get(card.ref ?? "") === card.name) },
    catalogue: bulkCatalogue({ rules: bulk, source, build, line, offers, tokens: true }),
    pageFilters: [
        { id: "categories", label: "Deck Sections", field: "category", control: "chips", options: "from-results" },
        kind,
        aspect,
        { id: "arena", label: "Arena", field: "arena", control: "chips", options: options(["Ground", "Space"]) },
        { id: "cost", label: "Cost", field: "cost", control: "chips", options: "from-results" },
        { id: "trait", label: "Trait", field: "trait", control: "chips", options: "from-results" },
        { id: "card-rarity", label: "Rarity", field: "rarity", control: "chips", options: options(["Common", "Uncommon", "Rare", "Legendary", "Special"]) },
    ],
    pageSorts: [
        { id: "manual", label: "Manual", field: "order", firstDirection: "asc" },
        { id: "name", label: "Name", field: "name", firstDirection: "asc" },
        { id: "kind", label: "Type", field: "kind", firstDirection: "asc" },
        { id: "aspect", label: "Aspect", field: "aspect", firstDirection: "asc" },
        { id: "cost", label: "Cost", field: "cost", firstDirection: "asc" },
        { id: "power", label: "Power", field: "power", firstDirection: "desc" },
        { id: "hp", label: "HP", field: "hp", firstDirection: "desc" },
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
            { id: "swu-subtitles", needsServer: false, segments: ["Write the subtitle after the name: “Darth Vader | Might of the Empire”. With the name alone you choose among the character's cards."] },
            { id: "swu-lists", needsServer: false, segments: ["A deck copied from a deck builder can be pasted as text, as a picklist or as JSON."] },
            { id: "swu-leaders", needsServer: false, segments: ["A leader's second face is its back: print two-sided to get both on one card. Leaders and bases are read sideways and lie on the sheet like every other card."] },
            { id: "swu-tokens", needsServer: false, segments: ["Tokens have small pictures only (286 × 400): they print softer than the other cards."] },
        ],
    },
    toCard: (print) => bulkCardFields(print, made.get(print.name) ?? []),
};
