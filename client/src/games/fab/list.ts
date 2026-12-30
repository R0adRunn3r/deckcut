import type { ListFormat } from "../types";
import { listReader, takeQuantity, type LineRead } from "../shared/listReader";

/** In pitch order: index 0 is pitch 1 */
export const COLORS = ["red", "yellow", "blue", "purple"] as const;

/** "(red)", "(yel)", "(3)" */
const COLOR = /\s*\((?:(red|1)|(yellow|yel|2)|(blue|blu|3)|(purple|pur|4))\)$/i;
/** A printing's id, which is its picture name: "WTR167", "U-WTR167-RF", "JA_FAB443-RF" */
const PRINTING = "(?:[A-Z]{2}_|[UI]-)?([A-Z0-9]{3})(\\d{3})(?:-[A-Z0-9]+)?";
const PRINTING_AT_END = new RegExp(`\\s*\\[(${PRINTING})\\]$`, "i");
const PRINTING_ALONE = new RegExp(`^(${PRINTING})$`, "i");
const HERO = /^Hero:\s*(\S.*)$/i;

/** Includes set and number as a fallback for when no printing has exactly that id. */
const printing = ([, ref, set, number]: RegExpExecArray): LineRead => ({ ref: ref.toUpperCase(), set: set.toUpperCase(), number });

/**
 * "3x Snatch (red) [WTR167]" with any part missing, "WTR167", "Hero: Ira, Crimson Haze".
 * A colour without brackets stays in the name, since names can end in one ("Deep Blue"); the catalogue's loose match finds "Snatch red".
 */
export function line(text: string): LineRead | null {
    const hero = HERO.exec(text.trim())?.[1];
    if (hero) {
        const read = line(hero);
        return read && { ...read, section: "Hero" };
    }
    const { quantity, rest } = takeQuantity(text);
    const counted = { ...(quantity !== undefined ? { quantity } : {}), asked: rest };
    const alone = PRINTING_ALONE.exec(rest);
    if (alone) return { ...counted, ...printing(alone) };
    const at = PRINTING_AT_END.exec(rest);
    const called = at ? rest.slice(0, at.index) : rest;
    const color = COLOR.exec(called);
    const variant = color ? COLORS[color.slice(1).findIndex(Boolean)] : undefined;
    const name = (color ? called.slice(0, color.index) : called).replace(/\s*\|\|\s*/g, " // ").trim();
    if (!/\p{L}/u.test(name)) return null;
    return { ...counted, name, ...(variant ? { variant } : {}), ...(at ? printing(at) : {}) };
}

const HEADINGS: readonly [RegExp, string][] = [
    [/^Hero$/i, "Hero"],
    [/^(?:Arena cards|Hero \/ Weapon \/ Equipment)(?:\s*\(\d+\))?:?$/i, "Arena cards"],
    [/^(?:Deck cards|Pitch [0-4])(?:\s*\(\d+\))?:?$/i, "Deck cards"],
    [/^Tokens(?:\s*\(\d+\))?:?$/i, "Tokens"],
];

/** Labels on official deck pages; the value is on the next line */
const FACT = /^(?:Rank|Country\/Region|Date|Player|Event|Format)$/i;
const OFFICIAL_PAGE = /^Hero \/ Weapon \/ Equipment\b/im;
const NOISE = new RegExp([
    FACT.source,
    "^(?:Name|Format):",
    "^\\d+(?:st|nd|rd|th)$",
    "^Import to GEM$",
    // "Player – Hero – Event"
    "^\\S.* – .* – ",
    "^Made with\\b.*\\bFaBrary\\b",
    "^See the full deck\\b",
].join("|"), "i");

/**
 * Splits a paste into lines. One-line lists separate entries with " | ".
 * Text copied from an official page can have "1x" on the line before the name (depends on the browser),
 * and usually names the hero twice: as a label and among the cards.
 */
function split(text: string): string[] {
    const lines = text.split(/\r?\n|\s\|(?=\s|$)/).map((one) => one.trim()).filter(Boolean);
    const isOfficial = OFFICIAL_PAGE.test(text);
    const isValue = (one: string | undefined) => !!one && !/^\d{1,3}\s*x\b/i.test(one) && !FACT.test(one) && !HEADINGS.some(([heading]) => heading.test(one));
    const found: string[] = [];
    for (let i = 0; i < lines.length; i++) {
        const next = lines[i + 1];
        if (/^\d{1,3}\s*x$/i.test(lines[i]) && next) {
            found.push(`${lines[i++]} ${next}`);
        } else if (isOfficial && FACT.test(lines[i]) && isValue(next)) {
            i++;
        } else if (isOfficial && /^Hero$/i.test(lines[i]) && isValue(next)) {
            const isAmongCards = lines.some((one, at) => at > i + 1 && (one === next || takeQuantity(one).rest === next));
            if (!isAmongCards) found.push(`Hero: ${next}`);
            i++;
        } else {
            found.push(lines[i]);
        }
    }
    return found;
}

export const list: ListFormat = {
    placeholder: "Hero: Ira, Crimson Haze\n1x Edge of Autumn\n3x Snatch (red)\n2x Sink Below (blue)\nFor a specific printing add its number:\n1x Snatch (red) [WTR167]",
    formats: [
        { label: "FaBrary list", examples: ["Hero: Ira, Crimson Haze", "3x Snatch (red)"] },
        { label: "Cardmarket list", examples: ["3 Snatch red", "1 Command and Conquer"] },
        { label: "Official deck page", examples: ["2x Tiger Eye Reflex (yel)", "2x Pouncing Qi (blu)"] },
        { label: "Specific printing", examples: ["1x Snatch (red) [WTR167]", "1x Snatch (red) [U-WTR167-RF]"] },
    ],
    sections: ["Hero", "Arena cards", "Deck cards", "Tokens"],
    read: listReader({
        split,
        heading: (text) => {
            // "Hero: …" is a card line and does not open a section for the lines after it
            if (HERO.test(text)) return { card: text };
            const section = HEADINGS.find(([heading]) => heading.test(text))?.[1];
            return section ? { section } : null;
        },
        noise: NOISE,
        line,
    }),
};

/** The printing id is left out when the name alone resolves to the same printing. */
export function writeLine({ name, set, number, ref }: Parameters<NonNullable<ListFormat["write"]>>[0], quantity: number, isUsual: boolean): string {
    const id = ref ?? (set && number ? `${set}${number}` : undefined);
    return `${quantity}x ${name}${id && !isUsual ? ` [${id}]` : ""}`;
}
