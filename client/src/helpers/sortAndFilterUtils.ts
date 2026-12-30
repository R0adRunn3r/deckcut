import type { AttributeValue, CardOption } from "../../../shared/types";
import type { Facet, GameId, GameModule } from "@/games/types";
import { extractCardInfo } from "./cardInfoHelper";

export type FilterMatchType = "partial" | "exact";
export type SortBy = "manual" | "name" | "type" | "cmc" | "color" | "rarity";
export type SortOrder = "asc" | "desc";

export interface FilterCriteria {
    manaCost: number[];
    colors: string[];
    types: string[];
    categories: string[];
    matchType: FilterMatchType;
}

export interface SortCriteria {
    /** A SortBy, or the id of a sort the game declares */
    by: string;
    order: SortOrder;
    /** For a sort the game declares (sortOfGame) */
    own?: OwnValues;
}

/** The card field a game's filter or sort reads, and the order of its values. */
export type OwnValues = Pick<Facet, "field" | "options">;

/** A card, or a printing from a catalogue. */
export type HasValues = Pick<CardOption, "set" | "rarity" | "lang"> & { attributes?: Readonly<Record<string, AttributeValue | undefined>> };

export interface ChosenFilter {
    filter: OwnValues;
    chosen: readonly string[];
}

const COLOR_ORDER: string[] = ['g', 'u', 'r', 'w', 'b', 'c'];
const WUBRG_ORDER: Record<string, number> = { w: 1, u: 2, b: 3, r: 4, g: 5 };
const RARITY_MAP: Record<string, number> = {
    common: 1,
    uncommon: 2,
    rare: 3,
    mythic: 4,
    special: 5,
    bonus: 6,
};
const BASIC_LANDS = ["plains", "island", "swamp", "mountain", "forest"];
const PRIMARY_TYPES = ["Creature", "Instant", "Sorcery", "Artifact", "Enchantment", "Planeswalker", "Land", "Battle", "Token", "Dual Faced"];

/** Filters with a dedicated control and setting. Any other filter a game declares is drawn as chips and stored in `filterByFacet`. */
const FILTERS_OF_THEIR_OWN = ["manaValue", "colors", "cardTypes", "categories", "energyType", "matchType"];
/** Sorts with a dedicated rule. Any other sort a game declares compares the card's values for its field. */
const SORTS_OF_THEIR_OWN: readonly string[] = ["manual", "name", "type", "cmc", "color", "rarity"] satisfies SortBy[];
/** Filter fields that are on the card itself; the others are in its attributes. */
const CARD_FIELDS = ["set", "rarity", "lang"] as const;

/** Key of a game's filter in `filterByFacet`. */
export function filterKey(game: GameId, filterId: string): string {
    return `${game}.${filterId}`;
}

/** The game's filters without a dedicated control. */
export function ownFilters(game: Pick<GameModule, "pageFilters">): readonly Facet[] {
    return game.pageFilters.filter((filter) => !FILTERS_OF_THEIR_OWN.includes(filter.id));
}

/** The game's filters that have something chosen. */
export function chosenOfGame(game: Pick<GameModule, "id" | "pageFilters">, filterByFacet: Readonly<Record<string, readonly string[]>> | undefined): ChosenFilter[] {
    return ownFilters(game).flatMap((filter) => {
        const chosen = filterByFacet?.[filterKey(game.id, filter.id)] ?? [];
        return chosen.length > 0 ? [{ filter, chosen }] : [];
    });
}

/** `filterByFacet` without this game's filters. */
export function withoutChosenOf(game: Pick<GameModule, "id" | "pageFilters">, filterByFacet: Readonly<Record<string, string[]>>): Record<string, string[]> {
    const mine = ownFilters(game).map((filter) => filterKey(game.id, filter.id));
    return Object.fromEntries(Object.entries(filterByFacet).filter(([key]) => !mine.includes(key)));
}

export function ownValuesOf(card: HasValues, { field }: Pick<OwnValues, "field">): string[] {
    const own = CARD_FIELDS.find((name) => name === field);
    const value: AttributeValue | undefined = (own && card[own]) ?? card.attributes?.[field];
    if (value === undefined || value === null) return [];
    return (typeof value === "object" ? [...value] : [String(value)]).filter((text) => text !== "");
}

/** Declared options first, in their order; the others numerically, else alphabetically. */
export function byDeclaredOrder({ options }: Pick<OwnValues, "options">): (a: string, b: string) => number {
    const declared = options === "from-results" ? [] : options.map((option) => option.value);
    return (a, b) => {
        const [placeA, placeB] = [declared.indexOf(a), declared.indexOf(b)];
        if (placeA !== placeB) return placeA < 0 ? 1 : placeB < 0 ? -1 : placeA - placeB;
        const difference = Number(a) - Number(b);
        return Number.isNaN(difference) ? a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }) : difference;
    };
}

/** Undefined for the sorts with a dedicated rule. The order of the values comes from the game's filter on the same field. */
export function sortOfGame(game: Pick<GameModule, "pageFilters" | "pageSorts">, sortBy: string): OwnValues | undefined {
    if (SORTS_OF_THEIR_OWN.includes(sortBy)) return undefined;
    const sort = game.pageSorts.find(({ id }) => id === sortBy);
    if (!sort) return undefined;
    return { field: sort.field, options: game.pageFilters.find((filter) => filter.field === sort.field)?.options ?? "from-results" };
}

/** "manual" when the stored sort belongs to another game. */
export function sortInUse(game: Pick<GameModule, "pageFilters" | "pageSorts">, sortBy: string): string {
    return SORTS_OF_THEIR_OWN.includes(sortBy) || sortOfGame(game, sortBy) ? sortBy : "manual";
}

/** Cards without a value come last in both directions. */
function compareOwnValues(own: OwnValues, order: SortOrder): (a: CardOption, b: CardOption) => number {
    const compare = byDeclaredOrder(own);
    return (a, b) => {
        const [valuesA, valuesB] = [ownValuesOf(a, own), ownValuesOf(b, own)];
        if (valuesA.length === 0 || valuesB.length === 0) return Number(valuesA.length === 0) - Number(valuesB.length === 0);
        const at = valuesA.findIndex((value, i) => valuesB[i] === undefined || compare(value, valuesB[i]) !== 0);
        const comparison = at < 0 ? valuesA.length - valuesB.length : valuesB[at] === undefined ? 1 : compare(valuesA[at], valuesB[at]);
        return order === "asc" ? comparison : -comparison;
    };
}

/** Whether the card has at least one of the chosen values of every filter. */
export function matchesChosen(card: HasValues, filters: readonly ChosenFilter[]): boolean {
    return filters.every(({ filter, chosen }) => ownValuesOf(card, filter).some((value) => chosen.includes(value)));
}

/** By `order`; a front comes before its back, which has the same one. */
export function sortManual(cards: CardOption[]): CardOption[] {
    return [...cards].sort((a, b) => {
        const diff = a.order - b.order;
        if (Math.abs(diff) > 0.0001) {
            return diff;
        }

        const aIsBack = !!a.linkedFrontId;
        const bIsBack = !!b.linkedFrontId;
        return Number(aIsBack) - Number(bIsBack);
    });
}

export function sortCards(cards: CardOption[], criteria: SortCriteria): CardOption[] {
    if (cards.length === 0) return cards;

    if (criteria.by === "manual") {
        const result = sortManual(cards);
        return criteria.order === "desc" ? result.reverse() : result;
    }

    if (criteria.own) return [...cards].sort(compareOwnValues(criteria.own, criteria.order));

    const result = [...cards].sort((a, b) => {
        let comparison = 0;
        switch (criteria.by) {
            case "name":
                comparison = extractCardInfo(a.name).name.localeCompare(extractCardInfo(b.name).name);
                break;
            case "type":
                comparison = getSortableType(a.type_line).localeCompare(
                    getSortableType(b.type_line)
                );
                break;
            case "cmc":
                comparison = (a.cmc ?? 0) - (b.cmc ?? 0);
                break;
            case "color":
                comparison = compareColors(a, b);
                break;
            case "rarity":
                comparison = getRarityValue(a) - getRarityValue(b);
                break;
            default:
                comparison = a.order - b.order;
        }
        return criteria.order === "asc" ? comparison : -comparison;
    });

    return result;
}

export function extractAvailableFilters(cards: CardOption[]) {
    const types = new Set<string>();
    const categories = new Set<string>();
    let hasDfc = false;
    let hasToken = false;

    for (const card of cards) {
        if (card.isToken === true) {
            hasToken = true;
        } else {
            const cardTypes = getCardTypes(card.type_line);
            for (const t of cardTypes) types.add(t);
        }
        if (card.linkedFrontId || card.linkedBackId) hasDfc = true;

        if (card.category) categories.add(card.category);
    }

    const typeOrder = PRIMARY_TYPES;
    const sortedTypes = Array.from(types).sort((a, b) => typeOrder.indexOf(a) - typeOrder.indexOf(b));
    if (hasToken) sortedTypes.unshift("Token");
    if (hasDfc) sortedTypes.push("Dual Faced");

    const sortedCategories = Array.from(categories).sort((a, b) => {
        if (a === "Commander") return -1;
        if (b === "Commander") return 1;
        if (a === "Mainboard") return -1;
        if (b === "Mainboard") return 1;
        return a.localeCompare(b);
    });

    return {
        types: sortedTypes,
        categories: sortedCategories
    };
}

function getSortableType(typeLine: string = "") {
    return typeLine
        .replace("Legendary ", "")
        .replace("Basic ", "")
        .replace("Snow ", "")
        .replace("World ", "")
        .replace("Tribal ", "")
        .replace("Kindred ", "");
}

function getPrimaryColor(colors: string[] | undefined) {
    if (colors && colors.length > 0) {
        const sortedColors = [...colors].sort((x, y) => {
            return (WUBRG_ORDER[x.toLowerCase()] || 99) - (WUBRG_ORDER[y.toLowerCase()] || 99);
        });
        return sortedColors[0].toLowerCase();
    }
    return 'c';
}

function getWubrgString(colors: string[] | undefined) {
    return [...(colors || [])].sort((x, y) => {
        return (WUBRG_ORDER[x.toLowerCase()] || 99) - (WUBRG_ORDER[y.toLowerCase()] || 99);
    }).join("");
}

function getRarityValue(c: CardOption) {
    if (c.rarity) return RARITY_MAP[c.rarity.toLowerCase()] || 0;
    if (c.type_line?.toLowerCase().includes("basic land") || BASIC_LANDS.includes(c.name.toLowerCase())) {
        return 1;
    }
    return 0;
}

export function getCardTypes(typeLine: string | undefined): string[] {
    if (!typeLine) return [];
    const types: string[] = [];
    const coreTypes = PRIMARY_TYPES.filter(t => t !== "Token" && t !== "Dual Faced");
    for (const type of coreTypes) {
        if (typeLine.includes(type)) types.push(type);
    }
    if (types.length === 0 && !typeLine.includes("//") && !typeLine.includes("—")) {
        return [typeLine];
    }
    return types;
}

function compareColors(a: CardOption, b: CardOption): number {
    const primaryColorA = getPrimaryColor(a.colors);
    const primaryColorB = getPrimaryColor(b.colors);
    const indexA = COLOR_ORDER.indexOf(primaryColorA);
    const indexB = COLOR_ORDER.indexOf(primaryColorB);

    if (indexA !== indexB) {
        return indexA - indexB;
    }

    // Lands first
    const isLandA = a.type_line?.toLowerCase().includes("land") || false;
    const isLandB = b.type_line?.toLowerCase().includes("land") || false;
    if (isLandA !== isLandB) {
        return (isLandA ? -1 : 1) - (isLandB ? -1 : 1);
    }

    const countA = a.colors?.length || 0;
    const countB = b.colors?.length || 0;
    if (countA !== countB) {
        return countA - countB;
    }

    const strA = getWubrgString(a.colors);
    const strB = getWubrgString(b.colors);
    if (strA !== strB) {
        return strA.localeCompare(strB);
    }

    return a.name.localeCompare(b.name);
}

export function matchesFilters(
    c: CardOption,
    criteria: FilterCriteria,
    otherFace?: CardOption
): boolean {
    if (criteria.colors.length > 0) {
        const colors = c.colors || [];
        const otherColors = otherFace?.colors || [];
        const combinedColors = otherFace ? Array.from(new Set([...colors, ...otherColors])) : colors;

        const wantsMulticolor = criteria.colors.includes("M");
        const wantsColorless = criteria.colors.includes("C");
        const selectedSpecificColors = criteria.colors.filter(col => col !== "M" && col !== "C");

        if (criteria.matchType === "exact") {
            if (wantsMulticolor && selectedSpecificColors.length === 0 && !wantsColorless) {
                if (combinedColors.length <= 1) return false;
            } else if (wantsColorless && selectedSpecificColors.length === 0 && !wantsMulticolor) {
                if (combinedColors.length !== 0) return false;
            } else if (selectedSpecificColors.length > 0) {
                if (combinedColors.length !== selectedSpecificColors.length) return false;
                if (!selectedSpecificColors.every(col => combinedColors.includes(col))) return false;
            } else {
                return false;
            }
        } else {
            let matches = false;
            if (wantsMulticolor && combinedColors.length > 1) matches = true;
            else if (wantsColorless && combinedColors.length === 0) matches = true;
            else if (selectedSpecificColors.length > 0) {
                if (combinedColors.some((col) => selectedSpecificColors.includes(col))) matches = true;
            }
            if (!matches) return false;
        }
    }

    const tokenFilter = criteria.types.includes("Token");
    const actualTypes = criteria.types.filter(t => t !== "Dual Faced" && t !== "Token");

    if (tokenFilter) {
        const isToken = c.isToken || otherFace?.isToken;
        if (criteria.matchType === "exact") {
            if (!isToken) return false;
        } else {
            if (isToken) { /* matched */ }
            else if (actualTypes.length === 0) return false;
        }
    }

    if (actualTypes.length > 0) {
        const myTypes = getCardTypes(c.type_line);
        const otherTypes = otherFace ? getCardTypes(otherFace.type_line) : [];
        const combinedTypes = Array.from(new Set([...myTypes, ...otherTypes]));

        if (criteria.matchType === "exact") {
            if (!actualTypes.every(t => combinedTypes.includes(t))) return false;
        } else {
            if (!tokenFilter || !c.isToken) {
                if (!actualTypes.some(t => combinedTypes.includes(t))) return false;
            }
        }
    }

    return true;
}
