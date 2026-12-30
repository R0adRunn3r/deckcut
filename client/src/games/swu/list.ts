import type { ListFormat } from "../types";
import { listReader, takeQuantity, type LineRead, type ListRules } from "../shared/listReader";

export const LEADER = "Leader";
export const BASE = "Base";
export const DECK = "Deck";
export const SIDEBOARD = "Sideboard";
const TOKENS = "Tokens";

/**
 * "SOR_005", "SEC 1049", "ASH_T001", or with the version this app writes, "SOR_270-Hyperspace".
 * GG is the only two-letter set code accepted: "BB-8" and "IG-88" are names.
 */
const PRINTING = "(GG|[A-Z]{3,4}|[A-Z]{1,3}\\d{2})[_ -](T?)(\\d{1,4})(?:-([A-Z0-9-]+))?";
const PRINTING_ALONE = new RegExp(`^${PRINTING}$`, "i");
const PRINTING_AFTER = new RegExp(`\\s*(?:\\[${PRINTING}\\]|\\(${PRINTING}\\))$`, "i");
/** The line under a card in a picklist: "SEC 087, SEC 597, P26 26" */
const PRINTINGS = new RegExp(`^${PRINTING}(?:,\\s*${PRINTING})*$`, "i");

function printing([setCode, token, digits, version]: readonly (string | undefined)[]): Pick<LineRead, "ref" | "set" | "number"> {
    const set = setCode!.toUpperCase();
    const number = `${token!.toUpperCase()}${digits!.replace(/^0+(?=\d)/, "").padStart(3, "0")}`;
    return { ref: `${set}_${number}${version ? `-${version}` : ""}`, set, number };
}

const nameIn = (text: string) => text.split("|").map((part) => part.trim()).filter(Boolean).join(" | ");

/** Picklists have one box per copy: "[ ] [x]  Name" */
const BOXES = /^((?:\[[ x]?\]\s*)+)(\S.*)$/i;
/** A line of JSON that did not parse as a whole. */
const JSON_LINE = /^(?:[{}[\],\s]+|"[^"]*"\s*:.*)$/;

/** "2 | Name | Subtitle", "2 Name | Subtitle [SOR_005]", "3 SOR_005", "[ ] [ ]  Name | Subtitle". */
export const line: ListRules["line"] = (text) => {
    if (JSON_LINE.test(text)) return null;
    const [, boxes, boxed] = BOXES.exec(text) ?? [];
    const { quantity, rest } = boxes ? { quantity: boxes.split("[").length - 1, rest: boxed } : takeQuantity(text.replace(/^(\d{1,3})\s*x?\s*\|\s*/i, "$1 "));
    const counted = { ...(quantity !== undefined ? { quantity } : {}), asked: nameIn(rest) };
    const alone = PRINTING_ALONE.exec(rest);
    if (alone) return { ...counted, ...printing(alone.slice(1)) };
    const after = PRINTING_AFTER.exec(rest);
    const name = nameIn(after ? rest.slice(0, after.index) : rest);
    if (!/[\p{L}\p{N}]/u.test(name)) return null;
    return { ...counted, name, ...(after ? printing(after[1] ? after.slice(1) : after.slice(5)) : {}) };
};

/** A card in deck builders' JSON: { "id": "SOR_005", "count": 3 } */
interface JsonCard { id?: unknown; count?: unknown }

const whole: ListRules["whole"] = (text) => {
    if (!text.startsWith("{")) return null;
    let deck: Partial<Record<string, JsonCard | readonly (JsonCard | null)[] | null>>;
    try {
        deck = JSON.parse(text);
    } catch {
        return null;
    }
    const cards = ([["leader", LEADER], ["secondLeader", LEADER], ["base", BASE], ["deck", DECK], ["sideboard", SIDEBOARD]] as const)
        .flatMap(([part, section]) => [deck[part]].flat().flatMap((card): LineRead[] => {
            const { id, count } = card ?? {};
            const read = typeof id === "string" ? line(id) : null;
            return read && Number(count) > 0 ? [{ ...read, quantity: Number(count), section }] : [];
        }));
    return cards.length > 0 ? cards : null;
};

const HEADINGS: readonly [RegExp, string][] = [
    [/^leaders?$/i, LEADER],
    [/^bases?$/i, BASE],
    [/^(?:main ?)?deck$/i, DECK],
    [/^(?:ground units?|space units?|units?|events?|upgrades?)$/i, DECK],
    [/^side ?board$/i, SIDEBOARD],
    [/^tokens?$/i, TOKENS],
];
/** "Units (24)", "Deck: 50" */
const COUNT = /\s*(?::\s*\d*|\(\d+\)\s*:?|\s\d+)$/;

const heading: ListRules["heading"] = (text) => {
    const word = text.replace(COUNT, "");
    const section = HEADINGS.find(([known]) => known.test(word))?.[1];
    if (section) return { section };
    const [, part, card] = /^(leader|base)\s*:\s*(\S.*)$/i.exec(text) ?? [];
    return card ? { section: part.toLowerCase() === "base" ? BASE : LEADER, card } : null;
};

/** Drops the line under each picklist card: it lists every printing of the card, not a requested one. */
function split(text: string): string[] {
    const lines = text.split(/\r?\n/).map((one) => one.trim());
    return lines.filter((one, i) => !(i > 0 && BOXES.test(lines[i - 1]) && PRINTINGS.test(one)));
}

export const list: ListFormat = {
    placeholder: "Leader:\n1 | Darth Vader | Might of the Empire\nBase:\n1 | Origin Tree\nDeck:\n3 | Imperial Dark Trooper\n2 | General Veers | Prepared\nFor a specific printing add its set and number:\n1 | Darth Vader | Might of the Empire [HMW_279]",
    formats: [
        { label: "Quantity, name and subtitle", examples: ["1 | Darth Vader | Might of the Empire", "3 Imperial Dark Trooper"] },
        { label: "Specific printing", examples: ["1 | Darth Vader | Might of the Empire [HMW_279]", "3 SEC_080"] },
        { label: "Picklist", examples: ["[ ] [ ]  General Veers | Prepared"] },
        { label: "Deck builder JSON", examples: ["{\"leader\":{\"id\":\"HMW_007\",\"count\":1}}"] },
    ],
    sections: [LEADER, BASE, DECK, SIDEBOARD, TOKENS],
    read: listReader({ whole, split, heading, noise: /^(?:-{3,}$|\/\/|#|picklist:|needed tokens:)/i, line }),
};

export function writeLine({ name, set, number, ref }: Parameters<NonNullable<ListFormat["write"]>>[0], quantity: number, isUsual: boolean): string {
    const id = ref ?? (set && number ? `${set}_${number}` : undefined);
    return `${quantity} | ${name}${id && !isUsual ? ` [${id}]` : ""}`;
}
