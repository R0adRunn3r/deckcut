import type { ListFormat } from "../types";
import { listReader, takeQuantity, type LineRead, type ListRules } from "../shared/listReader";
import { looseKey } from "../shared/names";

/** "006-begone-b-f": set, card, product, finish */
const PRINTING = "(\\d{3})-([a-z0-9_]+)-[a-z]{1,3}-[a-z]{1,2}";
const PRINTING_AT_END = new RegExp(`\\s*\\[(${PRINTING})\\]$`, "i");
const PRINTING_ALONE = new RegExp(`^(${PRINTING})$`, "i");
const FINISH_AT_END = /\s*(?:\[(standard|foil|rainbow)\]|\((standard|foil|rainbow)\))$/i;
/** Safe: no card has brackets in its name. */
const SET_AT_END = /\s*\(([^()]+)\)$/;
/** The only card whose name starts like a quantity. */
const COUNT_IN_NAME = /^13 treasures\b/i;

const SETS: Record<string, string> = {
    "Alpha": "001", "Beta": "002", "Arthurian Legends": "004", "Dragonlord": "005", "Gothic": "006", "Frost Mage Vs. Lavamancer": "008", "Promo": "999",
};
const CODES = new Map(Object.entries(SETS).map(([name, code]) => [looseKey(name), code]));

/** "3 Abundance", "4x Arid Desert (Alpha)", "1 Sorcerer (999) [rainbow]", "1 Begone! [006-begone-b-f]", "006-begone-b-f". */
export const line: ListRules["line"] = (text) => {
    const { quantity, rest } = COUNT_IN_NAME.test(text.trim()) ? { rest: text.trim() } : takeQuantity(text);
    const read: LineRead = { ...(quantity !== undefined ? { quantity } : {}), asked: rest };

    const alone = PRINTING_ALONE.exec(rest);
    // The id's middle part is the card's name: it finds the card if the printing does not exist
    if (alone) return { ...read, ref: alone[1].toLowerCase(), set: alone[2], name: alone[3].replace(/_/g, " ").trim() };

    const printing = PRINTING_AT_END.exec(rest);
    let name = printing ? rest.slice(0, printing.index) : rest;
    let finish: RegExpExecArray | null = null;
    let set: RegExpExecArray | null = null;
    if (!printing) {
        finish = FINISH_AT_END.exec(name);
        if (finish) name = name.slice(0, finish.index);
        set = SET_AT_END.exec(name);
        if (set) name = name.slice(0, set.index);
    }
    name = name.trim();
    if (!/\p{L}/u.test(name)) return null;
    return {
        ...read,
        name,
        ...(printing ? { ref: printing[1].toLowerCase(), set: printing[2] } : {}),
        ...(set ? { set: CODES.get(looseKey(set[1])) ?? set[1].trim() } : {}),
        ...(finish ? { variant: (finish[1] ?? finish[2]).toLowerCase() } : {}),
    };
};

const [AVATAR, SPELLBOOK, ATLAS, COLLECTION, TOKENS] = ["Avatar", "Spellbook", "Atlas", "Collection", "Tokens"];
const HEADINGS: Record<string, string> = {
    avatar: AVATAR,
    spellbook: SPELLBOOK, minion: SPELLBOOK, magic: SPELLBOOK, aura: SPELLBOOK, artifact: SPELLBOOK,
    atlas: ATLAS, site: ATLAS,
    collection: COLLECTION, sideboard: COLLECTION,
    maybeboard: "Maybeboard",
    token: TOKENS,
};
/** "Avatar", "Minion (28)", "Sites: 30", "Atlas 30" */
const HEADING = new RegExp(`^(${Object.keys(HEADINGS).join("|")})s?(?:\\s*\\(\\d+\\)|\\s*:\\s*\\d+|\\s+\\d+)?\\s*:?$`, "i");
const AVATAR_LINE = /^avatar:\s*(\S.*)$/i;

const heading: ListRules["heading"] = (text) => {
    const word = HEADING.exec(text)?.[1].toLowerCase();
    if (word) return { section: HEADINGS[word] };
    const card = AVATAR_LINE.exec(text)?.[1];
    return card ? { section: AVATAR, card } : null;
};

export const list: ListFormat = {
    placeholder: "1 Persecutor\n3 Active Volcano\n4 Arid Desert (Alpha)\nFor a specific printing add its name in brackets:\n1 Begone! [006-begone-b-f]",
    formats: [
        { label: "Quantity and name", examples: ["1 Persecutor", "3 Active Volcano"] },
        { label: "With set or finish", examples: ["4 Arid Desert (Alpha)", "1 Sorcerer (Promo) [rainbow]"] },
        { label: "Specific printing", examples: ["1 Begone! [006-begone-b-f]", "006-begone-b-f"] },
    ],
    sections: [AVATAR, SPELLBOOK, ATLAS, COLLECTION, TOKENS],
    read: listReader({ heading, noise: /^(?:\/\/|#|\d+ cards$)/i, line }),
};

export function writeLine({ name, set, number, ref }: Parameters<NonNullable<ListFormat["write"]>>[0], quantity: number, isUsual: boolean): string {
    const printing = ref ?? (set && number ? `${set}-${number}` : undefined);
    return `${quantity} ${name}${printing && !isUsual ? ` [${printing}]` : ""}`;
}
