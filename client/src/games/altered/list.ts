import type { ListFormat, ListImporter } from "../types";
import { languageTail, splitLanguage } from "../shared/listLine";
import { listReader, takeQuantity, type LineRead } from "../shared/listReader";
import type { Version } from "./bulk";

/** Printing id or unique card id: "ALT_CORE_B_YZ_07_R1", "ALT_CORE_B_YZ_07_U_6680" */
const ID = /^ALT_([A-Z0-9]+)_[A-Z]_[A-Z]{2}(?:_[A-Z0-9]+){2,3}$/i;
/** Printed number, with or without the language: "BTG-010-R-FR", "WCS26-S-011-T" */
const NUMBER = /^([A-Z][A-Z0-9]{1,5}(?:-[A-Z])?-\d{1,3}-[A-Z])(?:-(EN|FR|DE|ES|IT))?$/i;
/** "(c)", "(r)", "(r, f)", "(R1)" */
const VERSION = /\s*\((?:(c)|(r1?)|(r2|f|r\s*,\s*f)|(e))\)$/i;
const VERSIONS: readonly Version[] = ["C", "R1", "R2", "E"];

/** Includes the set, so that the cards offered for an unknown id come from it. */
export function printing(id: string): LineRead | null {
    const set = ID.exec(id)?.[1];
    return set ? { ref: id.toUpperCase(), set: set.toUpperCase() } : null;
}

/** "3 ALT_CORE_B_YZ_07_R1", "3x Dracaena (c)", "1 BTG-010-C"; the quantity and a final "lang:fr" are optional. */
export function line(text: string): LineRead | null {
    const { quantity, rest: asked } = takeQuantity(text);
    const { rest, lang: wanted } = splitLanguage(asked);
    const counted = { ...(quantity !== undefined ? { quantity } : {}), asked, ...(wanted ? { lang: wanted } : {}) };
    const byId = printing(rest);
    if (byId) return { ...counted, ...byId };
    const [, number, lang] = NUMBER.exec(rest) ?? [];
    if (number) return { ...counted, number: number.toUpperCase(), ...(lang ? { lang: lang.toLowerCase() } : {}) };
    const version = VERSION.exec(rest);
    const variant = version ? VERSIONS[version.slice(1).findIndex(Boolean)] : undefined;
    const name = version ? rest.slice(0, version.index) : rest;
    if (!/\p{L}/u.test(name)) return null;
    return { ...counted, name, ...(variant ? { variant } : {}) };
}

const HEADINGS: readonly [RegExp, string][] = [
    [/^(?:Hero(?:es)?|Héros)$/i, "Hero"],
    [/^(?:Characters?|Personnages?)$/i, "Characters"],
    [/^(?:Spells?|Sorts?)$/i, "Spells"],
    [/^(?:(?:Landmark |Expedition )?Permanents?)$/i, "Permanents"],
    [/^(?:Tokens?|Jetons?)$/i, "Tokens"],
];
/** "Characters (12)", "Spells: 6" */
const COUNT = /\s*(?::\s*\d*|\(\d+\)\s*:?)$/;

export const list: ListFormat = {
    placeholder: "1 ALT_CORE_B_AX_01_C\n3 ALT_CORE_B_AX_04_R1\nOr by name and version:\n3x Dracaena (c)\n2x Lyra Thespian (r, f)",
    formats: [
        { label: "Card ids", examples: ["3 ALT_CORE_B_YZ_07_R1", "1 ALT_COREKS_B_BR_01_C"] },
        { label: "Names with version", examples: ["3x Dracaena (c)", "2x Kelon Elemental (r)", "1x Lyra Thespian (r, f)"] },
        { label: "Language", examples: ["1 ALT_CORE_B_AX_04_R1 lang:fr", "3x Dracaena (c) lang:de"] },
    ],
    sections: HEADINGS.map(([, section]) => section),
    read: listReader({
        heading: (text) => {
            const word = text.replace(COUNT, "");
            const section = HEADINGS.find(([heading]) => heading.test(word))?.[1];
            return section ? { section } : null;
        },
        noise: /^(?:#|\/\/)/,
        line,
    }),
    // The game's sites read the id back; it does not carry the language, so that is appended
    write: ({ name, ref, lang }, quantity, language) => `${quantity} ${ref ?? name}${languageTail(lang, language)}`,
};

const DECKS = "decks.alteredcore.org";
const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";

/** The id in "https://altered-db.com/pages/deck?id=00000000-0000-4000-8000-000000000001"; null for any other address */
function deckOf(url: string): string | null {
    const address = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    if (!URL.canParse(address)) return null;
    const { hostname, pathname, searchParams } = new URL(address);
    if (!/^(?:www\.)?altered-db\.com$/.test(hostname) || !/^\/pages\/deck\/?$/.test(pathname)) return null;
    const id = searchParams.get("id")?.toLowerCase() ?? "";
    return new RegExp(`^${UUID}$`).test(id) ? id : null;
}

/** Altered-DB decks are stored by the community deck service at DECKS, which returns card ids. */
export const alteredDb: ListImporter = {
    id: "altered-db",
    name: "Altered-DB",
    site: "https://altered-db.com",
    needsServer: false,
    relay: [{ host: DECKS, path: `^/api/decks/${UUID}$`, gives: "json", keep: { minutes: 10 }, maxBytes: 1_000_000 }],
    matches: (url) => deckOf(url.trim()) !== null,
    read: async (url, { fetchJson }) => {
        const { cards } = await fetchJson<{ cards?: { cardReference: string; quantity: number }[] }>(`https://${DECKS}/api/decks/${deckOf(url.trim())}`);
        return {
            lines: (cards ?? []).map(({ cardReference: id, quantity }) => ({ raw: `${quantity} ${id}`, asked: id, quantity, name: "", ...(printing(id) ?? { ref: id }) })),
            leftOut: [],
        };
    },
};
