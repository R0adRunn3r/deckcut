/**
 * Up to four Flesh and Blood cards share a name and differ by colour, so names include it: "Snatch (red)".
 * The back of a two-faced card is an alias of the card.
 */
import type { AttributeValue, Facet, FacetOption, GameModule, ListLine, PictureSource, Printing, SetInfo } from "../types";
import type { TokenPart } from "../../../../shared/types";
import { bulkCardFields, bulkCatalogue, type CatalogueCard } from "../shared/bulkCatalogue";
import { nameKey, type NameIndex } from "../shared/names";
import { bulk, isSet, type FabCard, type FabPrint, type FabRecord } from "./bulk";
import { FAB, FABRARY, PICTURES, fabIdentity } from "./description";
import { COLORS, line, list, writeLine } from "./list";

type Color = (typeof COLORS)[number];

interface ColoredCard extends CatalogueCard {
    /** Of the front and of the back */
    colors: readonly Color[];
}

interface Colored { name: string; pitch?: number }

const colorOf = ({ pitch }: Colored): Color | undefined => (pitch ? COLORS[pitch - 1] : undefined);
const called = (card: Colored) => (card.pitch ? `${card.name} (${colorOf(card)})` : card.name);
const capital = (word: string) => word[0].toUpperCase() + word.slice(1);

const LANGUAGES: Record<string, string> = { JA: "ja", ZH: "zh", KO: "ko", MI: "mi" };
const picture = (image: string) => ({ full: `${PICTURES}${image}.webp` });

/** Created cards by card name; filled by build() */
let made = new Map<string, TokenPart[]>();
/** Id of the printing a bare name resolves to → that name; filled by build() */
let usual = new Map<string, string>();

function toPrinting(card: FabCard, print: FabPrint, name: string, shared: Record<string, AttributeValue | undefined>, sets: ReadonlyMap<string, SetInfo>): Printing {
    const { c, i: image = c, rarity, foil, treat, ed, back } = print;
    const set = sets.get(c.slice(0, 3));
    const variant = [foil && `${foil} foil`, ...(treat ?? []), ed && `${ed} edition`].filter(Boolean).join(", ");
    return {
        ref: { game: FAB, source: FABRARY, id: image },
        name,
        set: c.slice(0, 3),
        setName: set?.name,
        number: c.slice(3),
        lang: (image[2] === "_" && LANGUAGES[image.slice(0, 2)]) || "en",
        released: set?.released,
        rarity,
        ...(variant ? { variant } : {}),
        ...(rarity === "Promo" ? { promo: true } : {}),
        ...(back && card.back ? { faces: [{ name }, { name: called(card.back) }] } : {}),
        // The picture files are upright even for sideways cards
        ...(card.side ? { landscape: back ? [true, false] : [true] } : {}),
        pictures: [picture(image), ...(back ? [picture(back)] : [])],
        attributes: { ...shared, finish: foil ?? "Normal", treatment: treat, edition: ed },
    };
}

export function build(records: readonly FabRecord[]): { cards: ColoredCard[]; sets: SetInfo[] } {
    const sets = records.filter(isSet).map(({ set, title, date }): SetInfo => ({ id: set, name: title, ...(date ? { released: date } : {}) }));
    const setsById = new Map(sets.map((set) => [set.id, set]));
    const sources = records.filter((record): record is FabCard => !isSet(record));
    const types = new Map(sources.map((card) => [called(card), card.line]));
    const cards = sources.map((card): ColoredCard => {
        const { pitch, back, nick = [], line: type, types: kind, sub, classes, talents, cost } = card;
        const name = called(card);
        const shared = {
            type, kind, subtype: sub, class: classes, talent: talents, cost,
            color: capital(colorOf(card) ?? "none"),
            token: kind.includes("Token") || undefined,
        };
        // Cardmarket lists name both sides, followed by the front's colour
        const both = back ? [back.name, `${card.name} // ${back.name}`, ...(pitch ? [`${card.name} // ${back.name} (${colorOf(card)})`] : [])] : [];
        return {
            name,
            ...(pitch ? { shared: card.name } : {}),
            aliases: [...both, ...nick],
            printings: card.prints.map((print) => toPrinting(card, print, name, shared, setsById)),
            makes: (card.makes ?? []).map(called),
            colors: [colorOf(card), back && colorOf(back)].filter((color) => color !== undefined),
        };
    });

    made = new Map(cards.map((card) => [card.name, card.makes!.map((name) => ({ name, type_line: types.get(name) }))]));
    // "Hyper Driver" is both a token and the name of three coloured cards, so the bare name is ambiguous
    const shared = new Set(cards.map((card) => card.shared));
    usual = new Map(cards.filter((card) => !shared.has(card.name)).map((card) => [card.printings[0].ref.id, card.name]));
    return { cards, sets };
}

/** Matches the colour of either side: a card found by its back may be written with the back's colour. */
function narrow({ variant }: ListLine, among: readonly CatalogueCard[]): readonly CatalogueCard[] {
    return variant ? among.filter((card) => (card as ColoredCard).colors.includes(variant as Color)) : among;
}

const LAST_WORD = /\s+(?:red|yellow|blue|purple)$/i;

/** The name in its other colours when the one asked for does not exist ("Snatch purple"), else split cards with the name on one half ("Burn Up (red)"). */
export function offers({ name, variant }: ListLine, names: NameIndex<CatalogueCard>): readonly CatalogueCard[] {
    const color = LAST_WORD.exec(name)?.[0].trim().toLowerCase();
    const bare = name.replace(LAST_WORD, "");
    if (color) {
        const known = names.exact(bare).length > 0 ? names.exact(bare) : names.loose(bare);
        if (known.length > 0) return known;
    }
    const half = nameKey(bare);
    const halves = names.containing(bare, 200).filter((card) => (card.shared ?? "").split(" // ").some((side, _, sides) => sides.length > 1 && nameKey(side) === half));
    const colored = narrow({ raw: name, name, quantity: 1, variant: variant ?? color }, halves);
    return colored.length > 0 ? colored : halves;
}

const option = (value: string, label = value): FacetOption => ({ value, label });

const color: Facet = {
    id: "card-color", label: "Color", field: "color", control: "chips",
    options: [option("Red"), option("Yellow"), option("Blue"), option("Purple"), option("None", "No color")],
};
const rarity: Facet = {
    id: "card-rarity", label: "Rarity", field: "rarity", control: "chips",
    options: ["Basic", "Token", "Common", "Rare", "Super Rare", "Majestic", "Marvel", "Legendary", "Fabled", "Promo"].map((value) => option(value)),
};

const source: PictureSource = {
    ...fabIdentity.sources[0],
    pictureUrl: (print, _size, face = 0) => print.pictures?.[face]?.full ?? null,
    filters: [
        { id: "set", label: "Set", field: "set", control: "set-list", options: "from-results", remembered: true },
        color,
        {
            id: "finish", label: "Finish", field: "finish", control: "chips",
            options: [option("Normal"), option("Rainbow", "Rainbow foil"), option("Cold", "Cold foil"), option("Gold", "Gold foil")],
        },
        { id: "treatment", label: "Treatment", field: "treatment", control: "chips", options: "from-results" },
        { id: "edition", label: "Edition", field: "edition", control: "chips", options: ["Alpha", "First", "Unlimited"].map((value) => option(value)) },
        rarity,
    ],
    sorts: [
        { id: "released", label: "Release Date", field: "released", firstDirection: "desc" },
        { id: "name", label: "Set Name", field: "setName", firstDirection: "asc" },
    ],
};

export const fabModule: GameModule = {
    ...fabIdentity,
    sources: [source],
    list: { ...list, write: (card, quantity) => writeLine(card, quantity, usual.get(card.ref ?? "") === card.name) },
    catalogue: bulkCatalogue({ rules: bulk, source, build, line, narrow, offers, tokens: true }),
    pageFilters: [
        { id: "categories", label: "Deck Sections", field: "category", control: "chips", options: "from-results" },
        color,
        { id: "card-cost", label: "Cost", field: "cost", control: "chips", options: "from-results" },
        { id: "card-kind", label: "Type", field: "kind", control: "chips", options: "from-results" },
        { id: "card-class", label: "Class", field: "class", control: "chips", options: "from-results" },
        { id: "card-talent", label: "Talent", field: "talent", control: "chips", options: "from-results" },
        rarity,
    ],
    pageSorts: [
        { id: "manual", label: "Manual", field: "order", firstDirection: "asc" },
        { id: "name", label: "Name", field: "name", firstDirection: "asc" },
        { id: "card-color", label: "Color", field: "color", firstDirection: "asc" },
        { id: "card-cost", label: "Cost", field: "cost", firstDirection: "asc" },
        { id: "card-kind", label: "Type", field: "kind", firstDirection: "asc" },
        { id: "card-class", label: "Class", field: "class", firstDirection: "asc" },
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
            { id: "colors", needsServer: false, segments: ["A color in brackets picks the card: “Snatch (red)”. Without one you are asked which of its colors you mean."] },
            { id: "sideways", needsServer: false, segments: ["Meld and landmark cards are read sideways. On the sheet they lie like every other card."] },
            { id: "foils", needsServer: false, segments: ["A foil printing usually has the same picture as the normal one."] },
        ],
    },
    toCard: (print) => bulkCardFields(print, made.get(print.name) ?? []),
};
