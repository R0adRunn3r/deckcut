import type { ListFormat } from "../types";
import { listReader, takeQuantity, type LineRead, type ListRules } from "../shared/listReader";
import { deckIn } from "./deckCode";

export const SECTIONS = ["Legend", "Champion", "Main Deck", "Battlefields", "Runes", "Sideboard", "Bench"];

/** "OGN-202", "ogn-202a/298", "OGN-299*", "OGN-299s", "OGN-299-star-298", "VEN-SP1/006", "OGN • 202/298", "OGN-202-1"; the last number is ignored. */
const CODE = "([a-z]{2,4})(?:-|\\s*[\u2022\u00b7]\\s*|\\s(?=\\d{3}))(r|sp|t)?(\\d{1,3})([a-c]|\\*|s|-star)?(?:\\s*[/-]\\s*\\d{1,3})?";
const CODE_ALONE = new RegExp(`^${CODE}$`, "i");
const CODE_AFTER = new RegExp(`\\s*(?:\\(${CODE}\\)|\\[${CODE}\\])$`, "i");
const CODE_BEFORE = new RegExp(`^${CODE}:?\\s+(?=\\p{L})`, "iu");
/** Without brackets only capitals tell a code from a name, so this one is case-sensitive. */
const CODE_BARE = /\s([A-Z]{3})-(R|SP|T)?(\d{1,3})([a-c]|\*|s)?(?:\/\d{1,3})?$/;

const VERSION: [RegExp, string][] = [
    [/^(?:alt(?:ernate)?(?:[\s-]*art)?)$/i, "Alternate art"],
    [/^(?:over-?numbered)$/i, "Overnumbered"],
    [/^(?:signature|signed)$/i, "Signature"],
];
/** Printings with the same picture as the plain one. */
const SAME_PICTURE = /^(?:metal|starter|foil|non-?foil|promo|launch exclusive|gg ez|ultimate)$/i;
const BRACKETS = /\s*(?:\(([^()]+)\)|\[([^[\]]+)\])$/;

const BULLET = /^[-\u2013\u2022*]\s+/;

function printing([set, before = "", figures, mark = ""]: readonly (string | undefined)[]): Pick<LineRead, "ref" | "set" | "number"> {
    const letters = before.toUpperCase();
    // "R01", "SP1", "007"
    const width = letters === "SP" ? 1 : letters ? 2 : 3;
    const star = /^(?:\*|s|-star)$/i.test(mark);
    const number = `${letters}${String(Number(figures)).padStart(width, "0")}${star ? "*" : mark.toLowerCase()}`;
    return { ref: `${set!.toUpperCase()}-${number}`, set: set!.toUpperCase(), number };
}

/** "3 Kai'Sa, Survivor", "- Zaun Warrens", "1 Jinx, Rebel (OGN-202a)", "OGN-202a/298". */
export const line: ListRules["line"] = (text) => {
    // A link, or a deck code that could not be read
    if (/^\w+:\/\//.test(text) || /^[A-Z2-7]{16,}$/.test(text)) return null;
    const read = takeQuantity(text.replace(BULLET, ""));
    let { quantity, rest } = read;
    const after = quantity === undefined ? /^(\S.*\S)\s+[x×](\d{1,2})$/i.exec(rest) : null;
    if (after) [rest, quantity] = [after[1], Number(after[2])];
    if (quantity === undefined && BULLET.test(text)) quantity = 1;
    if (quantity === 0 || /^0\s/.test(rest)) return null;

    const alone = CODE_ALONE.exec(rest);
    if (alone) return { quantity, asked: rest, ...printing(alone.slice(1)) };

    let name = rest;
    let code: ReturnType<typeof printing> | undefined;
    let variant: string | undefined;
    const before = CODE_BEFORE.exec(name);
    if (before) {
        code = printing(before.slice(1));
        name = name.slice(before[0].length);
    }
    // The code and the version follow the name in either order
    for (; ;) {
        const told = CODE_AFTER.exec(name) ?? CODE_BARE.exec(name);
        const words = told ? null : BRACKETS.exec(name);
        const word = words?.[1] ?? words?.[2] ?? "";
        const version = VERSION.find(([said]) => said.test(word))?.[1];
        if (told) code = printing(told[1] ? told.slice(1, 5) : told.slice(5, 9));
        else if (version) variant = version;
        else if (!SAME_PICTURE.test(word)) break;
        name = name.slice(0, (told ?? words)!.index);
    }
    name = name.trim();
    if (!/\p{L}/u.test(name)) return null;
    // A code already implies the version
    return { quantity, asked: rest, name, ...code, ...(variant && !code ? { variant } : {}) };
};

/** One code per copy, a format of other programs: "OGS-017-1 OGN-027-1 OGN-027-1". */
function copies(text: string): LineRead[] | null {
    const codes = text.split(/\s+/);
    if (codes.length < 2 || /[\r\n]/.test(text) || !codes.every((code) => /-\d/.test(code) && CODE_ALONE.test(code))) return null;
    const cards = new Map<string, LineRead>();
    for (const code of codes) {
        const card = printing(CODE_ALONE.exec(code)!.slice(1));
        cards.set(card.ref!, { ...card, asked: card.ref, quantity: (cards.get(card.ref!)?.quantity ?? 0) + 1 });
    }
    return [...cards.values()];
}

const BUILDER = /^(?:https?:\/\/)?(?:www\.)?piltoverarchive\.com\/deckbuilder\/?\?(?:[^#\s]*&)?code=([A-Z2-7]+)/i;

const whole: ListRules["whole"] = (text) => {
    const deck = deckIn(BUILDER.exec(text)?.[1] ?? text);
    if (!deck) return copies(text);
    const read = (code: string, quantity: number, section?: string): LineRead[] =>
        (quantity > 0 ? [{ ...printing(CODE_ALONE.exec(code)!.slice(1)), asked: code, quantity, ...(section ? { section } : {}) }] : []);
    // The champion is one of the main deck's copies. The code does not tell runes or battlefields apart.
    const { champion } = deck;
    return [
        ...deck.legends.flatMap((code) => read(code, 1, "Legend")),
        ...deck.main.flatMap(({ code, quantity }) => (code === champion ? [...read(code, 1, "Champion"), ...read(code, quantity - 1)] : read(code, quantity))),
        ...deck.side.flatMap(({ code, quantity }) => read(code, quantity, "Sideboard")),
    ];
};

/** A heading, with or without a count, or with its card on the same line: "Legend: Annie, Dark Child". */
const HEADING = /^(legends?|(?:chosen )?champions?|main ?deck|units?|spells?|gears?|battlefields?|runes?(?: deck)?|side ?(?:board|deck)|bench|maybe ?board)(?:\s*[([]\s*\d+\s*[)\]])?\s*(?::\s*(.*))?$/i;

const sectionOf = (words: string) => {
    const word = words.toLowerCase().replace(/^chosen /, "");
    if (/^(?:bench|maybe)/.test(word)) return "Bench";
    return SECTIONS.find((section) => section.toLowerCase().slice(0, 4) === word.slice(0, 4)) ?? "Main Deck";
};

const heading: ListRules["heading"] = (text) => {
    const [, words, card = ""] = HEADING.exec(text) ?? [];
    if (!words) return null;
    const section = sectionOf(words);
    return /\p{L}/u.test(card) ? { section, card } : { section };
};

export const list: ListFormat = {
    placeholder: "1 Jinx, Loose Cannon\n3 Kai'Sa, Survivor\n7 Fury Rune\nFor a specific printing add its code:\n1 Jinx, Rebel (OGN-202a)",
    formats: [
        { label: "Quantity and name", examples: ["3 Kai'Sa, Survivor", "- Zaun Warrens"] },
        { label: "With the printing's code", examples: ["1 Jinx, Rebel (OGN-202a)", "2 Kai'Sa, Survivor (Alternate Art)"] },
        { label: "Code alone", examples: ["OGN-202a/298", "OGN-299*"] },
        { label: "Deck code", examples: ["CUAACAYBAEAAAJYAAA"] },
    ],
    sections: SECTIONS,
    read: listReader({ whole, heading, noise: /^(?:\/\/|#|\d+ cards$)/i, line }),
};

export function writeLine({ name, set, number, ref }: Parameters<NonNullable<ListFormat["write"]>>[0], quantity: number, isUsual: boolean): string {
    const code = ref ?? (set && number ? `${set}-${number}` : undefined);
    return `${quantity} ${name}${code && !isUsual ? ` (${code})` : ""}`;
}
