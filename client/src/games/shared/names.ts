/**
 * Name comparison for the catalogues searched locally. Three tiers, tried in this order: the name as written (nameKey),
 * its letters and digits alone (looseKey), a name one typing slip away (oneSlip). Pure: usable in workers.
 */

/** Letters that NFKD does not decompose */
const SPECIAL: Record<string, string> = { "ð": "d", "þ": "th", "æ": "ae", "œ": "oe", "ø": "o", "ß": "ss", "ł": "l", "đ": "d", "ı": "i" };
const SPECIAL_LETTERS = new RegExp(`[${Object.keys(SPECIAL).join("")}]`, "g");

const APOSTROPHES = /[\u2018\u2019\u201a\u201b\u2032\u02bb\u02bc\u0060\u00b4]/g;
const DOUBLE_QUOTES = /["\u201c\u201d\u201e\u201f\u2033\u00ab\u00bb]/g;
const DASHES = /[\u2010-\u2015\u2212]/g;
const STARS = /[\u2605\u2606\u2729\u272a\u2b50\u2217]/g;

/** Ignores case, accents, ligatures, double quotes, the kind of apostrophe, dash, star and space, and a space before ! ? : ; */
export function nameKey(name: string): string {
    // eslint-disable-next-line no-control-regex
    const plain = /^[\x00-\x7f]*$/.test(name) ? name.toLowerCase() : name
        .replace(APOSTROPHES, "'")
        .replace(DOUBLE_QUOTES, "\"")
        .replace(DASHES, "-")
        .replace(STARS, "*")
        // Splits accents from letters; also turns "…" into three dots, and ligatures and special spaces into plain ones
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .normalize("NFC")
        .toLowerCase()
        .replace(SPECIAL_LETTERS, (letter) => SPECIAL[letter])
        .replace(/\p{Cf}/gu, "");
    return plain
        .replace(/"/g, "")
        .replace(/\s+/g, " ")
        .replace(/ (?=[!?:;])/g, "")
        .trim();
}

/** Only the letters and digits of a name, in any script. Empty for a name with none ("???"). */
export function looseKey(name: string): string {
    return lettersOf(nameKey(name));
}

function lettersOf(key: string): string {
    return key.replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
}

/** Shorter names are too similar to one another to correct */
const LETTERS_FOR_A_SLIP = 8;

const digitsOf = (key: string) => key.replace(/\P{N}+/gu, "");
const lettersIn = (key: string) => key.replace(/\P{L}+/gu, "").length;

/**
 * Whether two keys are one typing slip apart: one letter added, missing or changed, or two neighbours swapped. Both need
 * at least LETTERS_FOR_A_SLIP letters and the same digits: a different number is a different card.
 */
export function oneSlip(a: string, b: string): boolean {
    const [short, long] = a.length <= b.length ? [a, b] : [b, a];
    if (long.length - short.length > 1 || a === b) return false;
    let start = 0;
    while (start < short.length && short[start] === long[start]) start++;
    let end = 0;
    while (end < short.length - start && short[short.length - 1 - end] === long[long.length - 1 - end]) end++;
    const [left, other] = [short.slice(start, short.length - end), long.slice(start, long.length - end)];
    const isSlip = left.length === 0 || (left.length === 1 && other.length === 1)
        || (left.length === 2 && other.length === 2 && left[0] === other[1] && left[1] === other[0]);
    return isSlip && lettersIn(short) >= LETTERS_FOR_A_SLIP && lettersIn(long) >= LETTERS_FOR_A_SLIP && digitsOf(a) === digitsOf(b);
}

export interface NameIndex<T> {
    /** Compared by nameKey; in the order given */
    exact(name: string): readonly T[];
    /** Compared by looseKey */
    loose(name: string): readonly T[];
    /**
     * The one name a slip away; null when there is none or more than one. A name that several items share and the longer
     * names of some of them count as one: the shared one.
     */
    corrected(name: string): { name: string; items: readonly T[] } | null;
    /** Items whose name has every word typed. Ranked: the whole name, a name that starts so, a word that starts so, the rest. */
    containing(words: string, limit: number): readonly T[];
    startingWith(prefix: string, limit: number): readonly string[];
}

interface Named<T> {
    /** As first written */
    name: string;
    key: string;
    loose: string;
    items: T[];
}

/** Space-separated words. Apostrophes and dots belong to a word ("H.E.R.O.", "Åse's"); every other sign separates. */
function wordsOf(key: string): string {
    return key.replace(/['.]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
}

export function indexNames<T>(entries: Iterable<{ item: T; names: readonly string[] }>): NameIndex<T> {
    const byKey = new Map<string, Named<T>>();
    for (const { item, names } of entries) {
        for (const name of names) {
            const key = nameKey(name);
            if (!key) continue;
            const known = byKey.get(key);
            if (!known) byKey.set(key, { name, key, loose: lettersOf(key), items: [item] });
            // An item's names come together, so a duplicate can only be the last item
            else if (known.items[known.items.length - 1] !== item) known.items.push(item);
        }
    }

    const byLoose = new Map<string, Named<T>[]>();
    for (const named of byKey.values()) {
        if (!named.loose) continue;
        const same = byLoose.get(named.loose);
        if (same) same.push(named);
        else byLoose.set(named.loose, [named]);
    }

    const itemsOf = (group: readonly Named<T>[]) => (group.length === 1 ? group[0].items : [...new Set(group.flatMap((named) => named.items))]);
    let inWords: { named: Named<T>; words: string }[] | undefined;
    const withWords = () => (inWords ??= [...byKey.values()].map((named) => ({ named, words: wordsOf(named.key) })));

    return {
        exact: (name) => byKey.get(nameKey(name))?.items ?? [],
        loose: (name) => {
            const key = looseKey(name);
            return key ? itemsOf(byLoose.get(key) ?? []) : [];
        },
        corrected: (name) => {
            const key = looseKey(name);
            if (lettersIn(key) < LETTERS_FOR_A_SLIP) return null;
            const near: Named<T>[] = [];
            for (const [other, group] of byLoose) {
                if (Math.abs(other.length - key.length) <= 1 && oneSlip(key, other)) near.push(...group);
            }
            // "Harbor Watcg" is near both "Harbor Watch" and "Harbor Watch (C)", which is one of the cards of that name
            const found = near.find((one) => near.every((other) => other.items.every((item) => one.items.includes(item))));
            return found ? { name: found.name, items: found.items } : null;
        },
        containing: (typed, limit) => {
            const key = nameKey(typed);
            const words = wordsOf(key);
            const each = words.split(" ").filter(Boolean);
            const letters = lettersOf(key);
            const ranked: Named<T>[][] = [[], [], [], []];
            if (!key) return [];
            for (const { named, words: has } of withWords()) {
                if (named.key === key) ranked[0].push(named);
                // Only signs were typed ("???")
                else if (!letters) { if (named.key.includes(key)) ranked[3].push(named); }
                else if (named.loose === letters) ranked[0].push(named);
                else if (has.startsWith(words) || named.loose.startsWith(letters)) ranked[1].push(named);
                else if (has.includes(` ${words}`)) ranked[2].push(named);
                else if (each.every((word) => named.loose.includes(word))) ranked[3].push(named);
            }
            const items = new Set<T>();
            for (const named of ranked.flat()) {
                for (const item of named.items) {
                    if (items.size >= limit) return [...items];
                    items.add(item);
                }
            }
            return [...items];
        },
        startingWith: (prefix, limit) => {
            const key = nameKey(prefix);
            const letters = lettersOf(key);
            const found: string[] = [];
            if (!key) return found;
            for (const named of byKey.values()) {
                if (found.length >= limit) break;
                if (named.key.startsWith(key) || (letters && named.loose.startsWith(letters))) found.push(named.name);
            }
            return found;
        },
    };
}
