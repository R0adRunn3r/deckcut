/**
 * One Altered name is up to four cards with different rules: common, rare, rare in another faction, exalted.
 * Card names include the version when there are several: "Kelon Elemental (R1)".
 * Unique cards (single copies) are not in the list; the common and rares of the same card are offered instead.
 */
import type { TokenPart } from "../../../../shared/types";
import type { Facet, FacetOption, GameModule, ListLine, PictureSource, Printing, SetInfo } from "../types";
import { bulkCardFields, bulkCatalogue, type CatalogueCard } from "../shared/bulkCatalogue";
import { bulk, isSet, type AlteredCard, type AlteredPrint, type AlteredRecord, type Language, type Version } from "./bulk";
import { ALTERED, EQUINOX, alteredIdentity, pictureAddress } from "./description";
import { alteredDb, line, list } from "./list";

interface VersionedCard extends CatalogueCard {
    version: Version;
}

const LANGUAGES: readonly Language[] = ["fr", "de", "es", "it"];
const FOLDERS = { en: "en_US", fr: "fr_FR", de: "de_DE", es: "es_ES", it: "it_IT" } as const;
const RARITIES: Record<Version, string> = { C: "Common", R1: "Rare", R2: "Rare", E: "Exalted" };
const KINDS = { A: "Alternate art", P: "Promo", S: "Numbered" } as const;

/** Kickstarter print of the first set: same cards and numbers as the retail one, apart from a small mark at the foot */
const FOUNDERS_SET = "COREKS";
const FOUNDERS = "Kickstarter edition";

interface Known {
    card: AlteredCard;
    print: AlteredPrint;
    isAlone: boolean;
    makes: TokenPart[];
}
/** By printing id; filled by build() */
let known = new Map<string, Known>();
/** All versions of a card, by printing id without the version: "ALT_CORE_B_YZ_07"; filled by build() */
let byPlace = new Map<string, VersionedCard[]>();

const placeOf = (id: string) => /^ALT_[A-Z0-9]+_[A-Z]_[A-Z]{2}_\d+(?=_)/i.exec(id)?.[0].toUpperCase();

const withVersion = (name: string, { v }: AlteredCard, isAlone: boolean) => (isAlone ? name : `${name} (${v})`);

function picturesOf({ id, dir, pics }: AlteredPrint, lang: keyof typeof FOLDERS): Printing["pictures"] {
    const set = id.split("_")[1];
    return [{ full: pictureAddress(`${set}/CARDS/${dir ?? placeOf(id)}/${FOLDERS[lang]}/${pics[lang]}`, id) }];
}

function toPrinting(card: AlteredCard, print: AlteredPrint, isAlone: boolean, sets: ReadonlyMap<string, string>): Printing {
    const { id, no, kind } = print;
    const [, set, , faction, place, version, copy] = id.split("_");
    return {
        ref: { game: ALTERED, source: EQUINOX, id },
        name: withVersion(card.name, card, isAlone),
        set,
        setName: sets.get(set),
        // The first promos have no printed number
        number: no ?? `${faction}-${place}-${version}`,
        lang: "en",
        rarity: RARITIES[card.v],
        ...(kind ? { variant: copy ? `${KINDS[kind]} ${copy}/030` : KINDS[kind] } : set === FOUNDERS_SET ? { variant: FOUNDERS } : {}),
        ...(kind === "P" || kind === "S" ? { promo: true } : {}),
        pictures: picturesOf(print, "en"),
        attributes: {
            type: card.sub ? `${card.type} - ${card.sub.join(", ")}` : card.type,
            kind: card.type,
            subtype: card.sub,
            faction: card.faction,
            version: card.v,
            cost: card.cost,
            edition: kind ? KINDS[kind] : "Standard",
            token: card.token,
        },
    };
}

function aliasesOf(card: AlteredCard, isAlone: boolean): { text: string; lang: string }[] {
    return LANGUAGES.flatMap((lang) => {
        const names = new Set([card.names?.[lang], ...card.prints.map((print) => print.names?.[lang])].filter((name) => name !== undefined));
        return [...names].flatMap((name) => [name, ...(isAlone ? [] : [withVersion(name, card, false)])].map((text) => ({ text, lang })));
    });
}

export function build(records: readonly AlteredRecord[]): { cards: VersionedCard[]; sets: SetInfo[] } {
    const sets = records.filter(isSet).map(({ set, title }): SetInfo => ({ id: set, name: title }));
    const titles = new Map(sets.map(({ id, name }) => [id, name]));
    const sources = records.filter((record): record is AlteredCard => !isSet(record));
    const versions = new Map<string, number>();
    for (const { name } of sources) versions.set(name, (versions.get(name) ?? 0) + 1);
    const types = new Map(sources.filter(({ token }) => token).map(({ name, type }) => [name, type]));

    known = new Map();
    byPlace = new Map();
    const cards = sources.map((card): VersionedCard => {
        const isAlone = versions.get(card.name) === 1;
        const makes = card.makes ?? [];
        const parts = makes.map((name): TokenPart => ({ name, type_line: types.get(name) }));
        const made: VersionedCard = {
            name: withVersion(card.name, card, isAlone),
            ...(isAlone ? {} : { shared: card.name }),
            aliases: aliasesOf(card, isAlone),
            printings: card.prints.map((print) => toPrinting(card, print, isAlone, titles)),
            makes,
            version: card.v,
        };
        for (const print of card.prints) {
            known.set(print.id, { card, print, isAlone, makes: parts });
            const place = placeOf(print.id)!;
            const there = byPlace.get(place) ?? [];
            if (!there.includes(made)) byPlace.set(place, [...there, made]);
        }
        return made;
    });
    return { cards, sets };
}

function narrow({ variant }: ListLine, among: readonly CatalogueCard[]): readonly CatalogueCard[] {
    return variant ? among.filter((card) => (card as VersionedCard).version === variant) : among;
}

/** For the id of a unique card or of a missing version: the versions that exist of the same card. */
export function offers({ ref }: ListLine): readonly CatalogueCard[] {
    return byPlace.get(placeOf(ref ?? "") ?? "") ?? [];
}

/** The printing unchanged when it has no picture in that language. */
export function inLanguage(print: Printing, lang: string): Printing {
    const of = known.get(print.ref.id);
    const wanted = LANGUAGES.find((one) => one === lang);
    if (!of || !wanted || !of.print.pics[wanted]) return print;
    const name = of.print.names?.[wanted] ?? of.card.names?.[wanted] ?? of.card.name;
    return { ...print, name: withVersion(name, of.card, of.isAlone), lang, pictures: picturesOf(of.print, wanted) };
}

const options = (...values: string[]): FacetOption[] => values.map((value) => ({ value, label: value }));

const version: Facet = {
    id: "card-version", label: "Version", field: "version", control: "chips",
    options: [
        { value: "C", label: "Common (C)" }, { value: "R1", label: "Rare (R1)" },
        { value: "R2", label: "Rare, other faction (R2)" }, { value: "E", label: "Exalted (E)" },
    ],
};
const faction: Facet = {
    id: "card-faction", label: "Faction", field: "faction", control: "chips",
    options: options("Axiom", "Bravos", "Lyra", "Muna", "Ordis", "Yzmir", "Neutral"),
};
const kind: Facet = {
    id: "card-kind", label: "Type", field: "kind", control: "chips",
    options: options(
        "Hero", "Character", "Spell", "Permanent", "Landmark Permanent", "Expedition Permanent",
        "Token Character", "Token Landmark Permanent", "Mana",
    ),
};

const source: PictureSource = {
    ...alteredIdentity.sources[0],
    pictureUrl: (print) => print.pictures?.[0]?.full ?? null,
    filters: [
        { id: "set", label: "Set", field: "set", control: "set-list", options: "from-results", remembered: true },
        version,
        faction,
        { id: "edition", label: "Edition", field: "edition", control: "chips", options: options("Standard", ...Object.values(KINDS)) },
    ],
    sorts: [{ id: "name", label: "Set Name", field: "setName", firstDirection: "asc" }],
};

export const alteredModule: GameModule = {
    ...alteredIdentity,
    sources: [source],
    list,
    catalogue: bulkCatalogue({ rules: bulk, source, build, line, narrow, offers, inLanguage, tokens: true }),
    pageFilters: [
        { id: "categories", label: "Deck Sections", field: "category", control: "chips", options: "from-results" },
        faction,
        version,
        kind,
        { id: "card-cost", label: "Hand Cost", field: "cost", control: "chips", options: "from-results" },
    ],
    pageSorts: [
        { id: "manual", label: "Manual", field: "order", firstDirection: "asc" },
        { id: "name", label: "Name", field: "name", firstDirection: "asc" },
        { id: "card-faction", label: "Faction", field: "faction", firstDirection: "asc" },
        { id: "card-version", label: "Version", field: "version", firstDirection: "asc" },
        { id: "card-kind", label: "Type", field: "kind", firstDirection: "asc" },
        { id: "card-cost", label: "Hand Cost", field: "cost", firstDirection: "asc" },
    ],
    capabilities: {
        tokens: true,
        twoFaced: false,
        languages: [
            { code: "en", label: "English" }, { code: "fr", label: "French" }, { code: "de", label: "German" },
            { code: "es", label: "Spanish" }, { code: "it", label: "Italian" },
        ],
        printingOptions: [],
        listImporters: [alteredDb],
        pictureListImport: null,
        tips: [
            { id: "uniques", needsServer: false, segments: ["Unique cards can't be fetched. For one in your list you are offered the common and the rares of the same card."] },
            { id: "versions", needsServer: false, segments: ["A name can be a common (C), a rare (R1), a rare in another faction (R2) and an exalted card (E). Without a version you are asked which one you mean."] },
            { id: "languages", needsServer: false, segments: ["Full-art promos exist in English only, and the last set, Neverending Journey, in English and French."] },
        ],
    },
    toCard: (print) => bulkCardFields(print, known.get(print.ref.id)?.makes ?? []),
};
