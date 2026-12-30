/** Search query handling: "[set]" codes, and the "t:" prefix that can mean a type filter or a token name. */
import { scryfallGet, DAY_MS } from "./http";
import type { ScryfallCatalog } from "./types";

/** Decide whether "t:word" is a type filter. */
const TYPE_CATALOGS = [
    "supertypes",
    "card-types",
    "artifact-types",
    "battle-types",
    "creature-types",
    "enchantment-types",
    "land-types",
    "planeswalker-types",
    "spell-types",
];

/** Subtypes that token names are made of ("Human Soldier", "Treasure", "Role"). */
const TOKEN_SUBTYPE_CATALOGS = ["creature-types", "artifact-types", "enchantment-types"];

const FALLBACK_TYPES = [
    "artifact", "creature", "enchantment", "instant", "land",
    "planeswalker", "sorcery", "battle", "kindred",
    "human", "soldier", "elf", "goblin", "wizard", "dragon",
    "legendary", "basic", "snow",
];

export interface TypeCatalogs {
    /** Lowercase */
    types: Set<string>;
    /** Creature, artifact and enchantment subtypes, lowercase */
    tokenSubtypes: Set<string>;
}

let catalogsPromise: Promise<TypeCatalogs> | null = null;

/** Cached for a week. A catalog that fails contributes nothing; if all fail, a short built-in list is used. */
export function loadTypeCatalogs(): Promise<TypeCatalogs> {
    if (catalogsPromise) return catalogsPromise;
    catalogsPromise = (async () => {
        const lists = await Promise.all(
            TYPE_CATALOGS.map(async (name) => {
                try {
                    const res = await scryfallGet<ScryfallCatalog>(`/catalog/${name}`, undefined, { ttlMs: 7 * DAY_MS });
                    return { name, values: (res.data ?? []).map((t) => t.toLowerCase()) };
                } catch {
                    return { name, values: [] as string[] };
                }
            })
        );
        const types = new Set<string>();
        const tokenSubtypes = new Set<string>();
        for (const { name, values } of lists) {
            for (const v of values) {
                types.add(v);
                if (TOKEN_SUBTYPE_CATALOGS.includes(name)) tokenSubtypes.add(v);
            }
        }
        if (types.size === 0) {
            // Not remembered, so the next call tries again
            catalogsPromise = null;
            for (const t of FALLBACK_TYPES) types.add(t);
        }
        return { types, tokenSubtypes };
    })();
    return catalogsPromise;
}

export function resetTypeCatalogsForTests(): void {
    catalogsPromise = null;
}

export function isValidScryfallType(word: string, catalogs: TypeCatalogs): boolean {
    return catalogs.types.has(word.toLowerCase());
}

/**
 * Whether a phrase names a token: every word is a creature, artifact or enchantment subtype ("human soldier").
 * Named tokens such as "Marit Lage" are not recognised; "t:token Marit Lage" finds them.
 */
export function isKnownToken(phrase: string, catalogs: TypeCatalogs): boolean {
    const words = phrase.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return false;
    return words.every((w) => catalogs.tokenSubtypes.has(w));
}

/**
 * Decides what a "t:" prefix means, in this order: quoted or underscored names are tokens; a known type
 * passes through (with include:extras when the whole phrase is also a token); a known token name searches
 * tokens and cards; anything else passes through.
 */
export function parseTypePrefix(query: string, catalogs: TypeCatalogs): { query: string; isToken: boolean } {
    const quotedMatch = query.match(/^t:["']([^"']+)["'](.*)$/i);
    if (quotedMatch) {
        const tokenName = quotedMatch[1].trim();
        const rest = quotedMatch[2]?.trim() || "";
        return { query: rest ? `${tokenName} ${rest}` : tokenName, isToken: true };
    }

    const underscoreMatch = query.match(/^t:([a-z0-9]+(?:_[a-z0-9]+)+)(.*)$/i);
    if (underscoreMatch) {
        const tokenName = underscoreMatch[1].replace(/_/g, " ").trim();
        const rest = underscoreMatch[2]?.trim() || "";
        return { query: rest ? `${tokenName} ${rest}` : tokenName, isToken: true };
    }

    const tPrefixMatch = query.match(/^t:(.+)$/i);
    if (tPrefixMatch) {
        const fullValue = tPrefixMatch[1].trim();

        if (fullValue.toLowerCase().startsWith("token ")) {
            return { query: fullValue.slice(6).trim(), isToken: true };
        }

        const firstWord = fullValue.split(/\s+/)[0].toLowerCase();
        const restOfQuery = fullValue.slice(firstWord.length).trim();

        if (isValidScryfallType(firstWord, catalogs)) {
            if (restOfQuery && isKnownToken(fullValue, catalogs)) {
                return { query: `${query} include:extras`, isToken: false };
            }
            return { query, isToken: false };
        }

        if (isKnownToken(fullValue, catalogs)) {
            return { query: `${fullValue} include:extras`, isToken: false };
        }

        if (!isKnownToken(firstWord, catalogs)) {
            return { query, isToken: false };
        }

        return { query: fullValue, isToken: true };
    }

    const trimmed = query.trim();
    if (isKnownToken(trimmed, catalogs)) {
        return { query: `${trimmed} include:extras`, isToken: false };
    }

    return { query, isToken: false };
}

/** "Sol Ring [c19]" becomes "Sol Ring set:c19". */
export function convertBracketSets(query: string): string {
    return query.replace(/(?:\[|\(|\{)([a-zA-Z0-9]{3,})(?:\]|\)|\})/g, " set:$1 ");
}

/** The query sent to /cards/search for what the user typed. */
export async function preprocessSearchQuery(query: string): Promise<string> {
    const withSets = convertBracketSets(query);
    const catalogs = await loadTypeCatalogs();
    const { query: parsed, isToken } = parseTypePrefix(withSets, catalogs);
    return isToken ? `${parsed} type:token` : parsed;
}

/** Appends "unique:<mode>" unless the query already sets one. */
export function constructScryfallQuery(query: string, uniqueMode: string = "prints"): string {
    const trimmedQuery = query.trim();
    if (!trimmedQuery) return "";
    if (trimmedQuery.includes("unique:")) return trimmedQuery;
    return `${trimmedQuery} unique:${uniqueMode}`;
}
