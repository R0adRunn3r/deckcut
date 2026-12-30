/**
 * Yu-Gi-Oh! names are unique. A card's printings here are its artworks, each with its own passcode.
 * A set code identifies the card, never the artwork, and a few codes are shared by two cards.
 */
import type { TokenPart } from "../../../../shared/types";
import type { AttributeValue, Facet, GameModule, Printing, SetInfo } from "../types";
import { bulkCardFields, bulkCatalogue, type CatalogueCard } from "../shared/bulkCatalogue";
import { bulk, type YugiohRecord } from "./bulk";
import { YGOPRODECK, YUGIOH, yugiohIdentity } from "./description";
import { deckPages, line, list } from "./list";

const PICTURES = "https://images.ygoprodeck.com/images";
/** Most tokens, and cards released only in Japan. */
const NO_SET: SetInfo = { id: "none", name: "No set" };

/** Labels by the source's frame name, in the order a deck is listed in. */
const KINDS: Record<string, string> = {
    normal: "Normal", effect: "Effect", pendulum: "Pendulum", ritual: "Ritual",
    spell: "Spell", trap: "Trap",
    fusion: "Fusion", synchro: "Synchro", xyz: "Xyz", link: "Link",
    token: "Token", skill: "Skill",
};
const ATTRIBUTES = ["DARK", "LIGHT", "EARTH", "WATER", "FIRE", "WIND", "DIVINE"];

function attributesOf({ frame, type, race, attribute, stars, atk, def, archetype, set }: YugiohRecord): Record<string, AttributeValue | undefined> {
    const isSpellOrTrap = frame === "spell" || frame === "trap";
    const isLink = frame === "link";
    const isXyz = frame.startsWith("xyz");
    return {
        type,
        kind: frame.split("_").map((word) => KINDS[word] ?? word),
        attribute,
        monsterType: isSpellOrTrap ? undefined : race,
        spellTrapType: isSpellOrTrap ? race : undefined,
        level: isXyz || isLink ? undefined : stars,
        rank: isXyz ? stars : undefined,
        link: isLink ? stars : undefined,
        atk,
        def,
        archetype,
        released: set?.[2],
        token: frame === "token" ? true : undefined,
    };
}

function toCatalogueCard(record: YugiohRecord): CatalogueCard {
    const { ids, name, codes, makes } = record;
    const [set, setName, released] = record.set ?? [NO_SET.id, NO_SET.name];
    const attributes = attributesOf(record);
    return {
        name,
        printings: ids.map((id, i): Printing => ({
            ref: { game: YUGIOH, source: YGOPRODECK, id: String(id) },
            name,
            set,
            setName,
            number: String(id),
            lang: "en",
            ...(released ? { released } : {}),
            ...(i > 0 ? { variant: `Artwork ${i + 1}` } : {}),
            pictures: [{ full: `${PICTURES}/cards/${id}.jpg`, thumb: `${PICTURES}/cards_small/${id}.jpg` }],
            attributes,
        })),
        ...(codes ? { codes } : {}),
        ...(makes ? { makes } : {}),
    };
}

/** Several names can share a set code: the shortest is the set's own, the others are its events. */
function setsOf(records: readonly YugiohRecord[]): SetInfo[] {
    const sets = new Map<string, SetInfo>([[NO_SET.id, NO_SET]]);
    for (const { set } of records) {
        if (!set) continue;
        const [id, name, released] = set;
        const known = sets.get(id);
        if (!known || name.length < known.name.length) sets.set(id, { id, name, ...(released ? { released } : {}) });
    }
    return [...sets.values()];
}

/** Tokens each card makes, by card name; filled by `build`. */
let tokensMade: ReadonlyMap<string, TokenPart[]> = new Map();

export function build(records: readonly YugiohRecord[]): { cards: CatalogueCard[]; sets: SetInfo[] } {
    const types = new Map(records.filter(({ frame }) => frame === "token").map(({ name, type }) => [name, type]));
    tokensMade = new Map(records.flatMap(({ name, makes }) => (makes ? [[name, makes.map((token) => ({ name: token, type_line: types.get(token) }))]] : [])));
    return { cards: records.map(toCatalogueCard), sets: setsOf(records) };
}

/** A partial name that matches more cards than this offers none. */
const MOST_OFFERED = 60;

const [info] = yugiohIdentity.sources;

const chips = (id: string, label: string, values?: readonly string[]): Facet =>
    ({ id, label, field: id, control: "chips", options: values?.map((value) => ({ value, label: value })) ?? "from-results" });
const kind = chips("kind", "Card Type", Object.values(KINDS));
const attribute = chips("attribute", "Attribute", ATTRIBUTES);
const monsterType = chips("monsterType", "Monster Type");

export const yugiohModule: GameModule = {
    ...yugiohIdentity,
    sources: [{
        ...info,
        pictureUrl: (print, size) => print.pictures?.[0]?.[size] ?? null,
        tileWidthPx: 268,
        filters: [
            // A card is in many sets and its picture belongs to none: only the first set is kept
            { id: "set", label: "First Set", field: "set", control: "set-list", options: "from-results", remembered: true },
            kind,
            attribute,
            monsterType,
        ],
        sorts: [
            { id: "released", label: "Release Date", field: "released", firstDirection: "desc" },
            { id: "name", label: "Set Name", field: "name", firstDirection: "asc" },
        ],
    }],
    list,
    catalogue: bulkCatalogue({
        rules: bulk,
        source: info,
        build,
        line,
        offers: ({ name }, names) => {
            const near = names.containing(name, MOST_OFFERED + 1);
            return near.length > MOST_OFFERED ? [] : near;
        },
        tokens: true,
    }),
    pageFilters: [
        { ...chips("categories", "Deck Section"), field: "category" },
        kind,
        attribute,
        monsterType,
        chips("spellTrapType", "Spell & Trap Type"),
        chips("level", "Level"),
        chips("rank", "Rank"),
        chips("link", "Link"),
        chips("archetype", "Archetype"),
    ],
    pageSorts: [
        { id: "manual", label: "Manual", field: "order", firstDirection: "asc" },
        { id: "name", label: "Name", field: "name", firstDirection: "asc" },
        { id: "kind", label: "Card Type", field: "kind", firstDirection: "asc" },
        { id: "level", label: "Level", field: "level", firstDirection: "desc" },
        { id: "atk", label: "ATK", field: "atk", firstDirection: "desc" },
        { id: "def", label: "DEF", field: "def", firstDirection: "desc" },
        { id: "released", label: "Release Date", field: "released", firstDirection: "desc" },
    ],
    capabilities: {
        tokens: true,
        twoFaced: false,
        languages: [],
        printingOptions: [],
        listImporters: [deckPages],
        pictureListImport: null,
        tips: [
            { id: "yugioh-artwork", needsServer: false, segments: ["Passcodes, .ydk files and YDKe links keep the artwork of each card; a name gets the first one."] },
            { id: "yugioh-replica", needsServer: false, segments: ["The pictures are redrawn cards: “Replica - Not For Use in Sanctioned Tournaments.” is printed small at the bottom."] },
        ],
    },
    toCard: (print) => bulkCardFields(print, tokensMade.get(print.name) ?? []),
};
