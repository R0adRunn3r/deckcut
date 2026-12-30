import type { ListFormat } from "../types";
import { listReader, takeQuantity, type LineRead, type ListRules } from "../shared/listReader";
import { NUMBER } from "./description";

const CODE = `(${NUMBER})(?:[_-]([a-z]{1,2}\\d{1,2}))?`;
const CODE_ALONE = new RegExp(`^${CODE}$`, "i");
/** The code anywhere in a line: in brackets, after a dash or bare */
const CODE_IN_LINE = new RegExp(`(?:^|\\s-?\\s*|\\(|\\[)${CODE}(?=$|[\\s)\\],:])[)\\]]?`, "i");
/** The id of a printing without a code: "[Nami_Judge_Pack_img]" */
const PRINTING = /\s*\[([\w.-]+_[\w.-]+)\]$/;
/** Shops add the last three digits of the number to names that several cards share: "Nami (016)" */
const FIGURES = /\s\(\d{3}\)$/;

function codeRead([, number, version]: RegExpExecArray): LineRead {
    const printed = number.toUpperCase();
    return { number: printed, ...(version ? { ref: `${printed}_${version.toLowerCase()}` } : {}) };
}

/** "4xOP01-016", "4x OP01-016_p1", "4 Nami (OP01-016)", "4 Nami". */
export const line: ListRules["line"] = (text) => {
    const { quantity, rest } = takeQuantity(text);
    const printing = PRINTING.exec(rest);
    const asked = printing ? rest.slice(0, printing.index) : rest;
    const code = CODE_IN_LINE.exec(asked);
    const read = code ? codeRead(code) : {};
    const name = (code ? asked.slice(0, code.index) || asked.slice(code.index + code[0].length) : asked).replace(FIGURES, "").trim();
    if (!code && !/\p{L}/u.test(name)) return null;
    return { quantity, asked: rest, name, ...read, ...(printing ? { ref: printing[1] } : {}) };
};

function wholeOf(parts: readonly string[], part: RegExp): LineRead[] | null {
    const read = parts.map((text): LineRead | null => {
        const [, quantity, printed] = part.exec(text.trim()) ?? [];
        const code = CODE_ALONE.exec(printed ?? "");
        return code && Number(quantity) > 0 ? { quantity: Number(quantity), asked: printed, name: "", ...codeRead(code) } : null;
    });
    const cards = read.filter((one) => one !== null);
    return cards.length > 0 && cards.length === read.length ? cards : null;
}

/** "4xOP08-051;4xOP17-045", or an onepiecetopdecks.com link with the list in its address: "…deckgen?…&dg=1nOP13-001a4nOP01-016". */
const whole: ListRules["whole"] = (text) => {
    if (/[\r\n]/.test(text)) return null;
    const inLink = /^(?:https?:\/\/)?(?:www\.)?onepiecetopdecks\.com\/(?:.*\/)?deckgen\?(?:.*&)?dg=([\w-]+)/i.exec(text)?.[1];
    if (inLink) return wholeOf(inLink.split("a").filter(Boolean), /^(\d{1,3})n(.+)$/);
    return text.includes(";") ? wholeOf(text.split(";").filter((part) => part.trim()), /^(\d{1,3})\s*x?\s*(\S+)$/i) : null;
};

const SECTIONS = ["Leader", "Character", "Event", "Stage", "DON!!"];
const HEADING = /^(leader|character|event|stage|don!!)s?(?:\s*\(\d+\)|\s*:\s*\d*|\s+\d+)?:?$/i;

const heading: ListRules["heading"] = (text) => {
    const word = HEADING.exec(text)?.[1].toLowerCase();
    return word ? { section: SECTIONS.find((section) => section.toLowerCase() === word) } : null;
};

export const list: ListFormat = {
    placeholder: "1xOP11-041\n4xOP01-016\n4 Nami (OP01-016)\nFor another version of a card add its code:\n1xOP01-016_p1",
    formats: [
        { label: "Quantity and card number", examples: ["4xOP01-016", "4 OP01-016", "1xOP01-016_p1"] },
        { label: "Quantity, name and card number", examples: ["4 Nami (OP01-016)"] },
        { label: "Quantity and name", examples: ["1 Gravity Blade Raging Tiger"] },
    ],
    sections: SECTIONS,
    read: listReader({ whole, heading, noise: /^(?:\/\/|#)/, line }),
    write: ({ name, number, ref }, quantity) => {
        // DON!! cards have no printed number and are written by name
        if (!number || !CODE_ALONE.test(number)) return `${quantity}x ${name}`;
        if (!ref || ref === number) return `${quantity}x${number}`;
        return ref.startsWith(`${number}_`) && CODE_ALONE.test(ref) ? `${quantity}x${ref}` : `${quantity}x${number} [${ref}]`;
    },
};
