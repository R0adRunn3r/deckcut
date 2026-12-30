import type { ListFormat, ListImporter, ReadLine } from "../types";
import { listReader, takeQuantity, type LineRead, type ListRules } from "../shared/listReader";

/** "(13-114)", "(P1-25ja)", "(Coconut-7)" */
const PRINTING = /\s*\((\d{1,2}|[a-z][a-z0-9]{0,6})-(\d{1,3}[a-z]{0,2})\)$/i;
/** The only card whose name starts with a number */
const COUNT_IN_NAME = /^99 puppies\b/i;

/** "4 Elsa - Snow Queen", "4x Elsa - Snow Queen (1-41)", "Be Prepared". */
export const line: ListRules["line"] = (text) => {
    const { quantity, rest } = COUNT_IN_NAME.test(text) ? { rest: text } : takeQuantity(text);
    const [printing, set, number] = PRINTING.exec(rest) ?? [""];
    const name = rest.slice(0, rest.length - printing.length).trim();
    if (!/\p{L}/u.test(name)) return null;
    return { quantity, asked: rest, name, ...(set ? { set, number } : {}) };
};

/** Decodes a base64 or base64url deck code (UTF-8 or Latin-1); null when it is not one. */
function decoded(code: string): string | null {
    const base64 = code.trim().replace(/-/g, "+").replace(/_/g, "/");
    if (!/^[A-Za-z0-9+/]{8,}={0,2}$/.test(base64)) return null;
    try {
        const bytes = Uint8Array.from(atob(base64), (sign) => sign.charCodeAt(0));
        try {
            return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        } catch {
            return new TextDecoder("latin1").decode(bytes);
        }
    } catch {
        return null;
    }
}

/** "Dash Parr_Dodgeball Dynamo$4|You Broke My Smolder$4|"; null unless every part is a card. */
function readParts(text: string | null): LineRead[] | null {
    const parts = (text ?? "").split("|").filter((part) => part.trim());
    const cards = parts.flatMap((part): LineRead[] => {
        const [, name, version, quantity] = /^([^_$]*\p{L}[^_$]*)(?:_([^$]*))?\$(\d{1,3})$/u.exec(part.trim()) ?? [];
        return name && Number(quantity) > 0 ? [{ quantity: Number(quantity), name: version ? `${name} - ${version}` : name }] : [];
    });
    return cards.length > 0 && cards.length === parts.length ? cards : null;
}

/** A bare deck code, or a link to another program with the list in its query. */
const whole: ListRules["whole"] = (text) => {
    if (/[\r\n]/.test(text)) return null;
    const [, host, query] = /^(?:https?:\/\/)?(?:www\.)?(duels\.ink|inktable\.net|db\.lorcanito\.com)\/[^?]*\?([^#]*)/i.exec(text) ?? [];
    if (!host) return readParts(text) ?? readParts(decoded(text));
    // URLSearchParams would decode the "+" of base64 as a space
    const parameters = new URLSearchParams(query.replace(/\+/g, "%2B"));
    if (host.toLowerCase() !== "duels.ink") return readParts(decoded(parameters.get("id") ?? parameters.get("list") ?? ""));
    const { lines } = readLines(decoded(parameters.get("import") ?? "") ?? "");
    return lines.length > 0 ? lines : null;
};

const SECTIONS = ["Characters", "Actions", "Songs", "Items", "Locations"];
const HEADING = /^(character|action|song|item|location)s?(?:\s*\(\d+\)|\s*:\s*\d*|\s+\d+)?:?$/i;

const heading: ListRules["heading"] = (text) => {
    const word = HEADING.exec(text)?.[1].toLowerCase();
    return word ? { section: SECTIONS.find((section) => section.toLowerCase() === `${word}s`) } : null;
};

const rules: ListRules = { heading, noise: /^(?:\/\/|#|\d+ cards$)/i, line };
const readLines = listReader(rules);

export const list: ListFormat = {
    placeholder: "4 Elsa - Snow Queen\n2 Be Prepared\nFor a specific printing add its set and number:\n1 Dash Parr - Dodgeball Dynamo (13-114)",
    formats: [
        { label: "Quantity, name and version", examples: ["4 Elsa - Snow Queen", "2 Be Prepared"] },
        { label: "With set and number", examples: ["4 Elsa - Snow Queen (1-41)"] },
    ],
    sections: SECTIONS,
    read: listReader({ ...rules, whole }),
    // The usual printing changes with every reprint, so the line always names the printing
    write: ({ name, set, number }, quantity) => `${quantity} ${name}${set && number ? ` (${set}-${number})` : ""}`,
};

const DECK = /^(?:https?:\/\/)?(?:www\.)?dreamborn\.ink\/(?:[a-z]{2}\/)?decks\/([a-z0-9]{10,40})(?=$|[/?#])/i;

/** The page data (Nuxt payload) is a flat array: object members hold the array index of their value. */
function deckOnPage(page: string): ReadLine[] {
    const data: unknown = JSON.parse(/<script[^>]*\sid="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(page)?.[1] ?? "[]");
    if (!Array.isArray(data)) return [];
    const objectAt = (at: unknown): Record<string, unknown> => {
        const value: unknown = typeof at === "number" ? data[at] : undefined;
        return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
    };
    const textAt = (at: unknown): string => (typeof at === "number" && typeof data[at] === "string" ? data[at].trim() : "");
    const deck = objectAt(data.findIndex((_, at) => "pbCode" in objectAt(at) && "cards" in objectAt(at)));

    const counts = Object.entries(objectAt(deck.cards));
    const models = objectAt(deck.cardModels);
    const cards = counts.flatMap(([id, at]): LineRead[] => {
        const card = objectAt(models[id]);
        const [name, version, set, number] = [card.name, card.title, card.setId, card.number].map(textAt);
        const quantity = Number(data[at as number]);
        // Dreamborn pads set codes: "001" for "1"
        return name && quantity > 0
            ? [{ quantity, name: version ? `${name} - ${version}` : name, ...(set && number ? { set: set.replace(/^0+(?=\d)/, ""), number } : {}) }]
            : [];
    });
    // pbCode, the export code, is the fallback: it has every card but not the printings
    const read = cards.length > 0 && cards.length === counts.length ? cards : readParts(decoded(textAt(deck.pbCode))) ?? [];
    return read.map(({ quantity = 1, name = "", ...printing }) => {
        const asked = `${name}${printing.set ? ` (${printing.set}-${printing.number})` : ""}`;
        return { raw: `${quantity} ${asked}`, asked, quantity, name, ...printing };
    });
}

export const dreamborn: ListImporter = {
    id: "dreamborn",
    name: "Dreamborn",
    site: "https://dreamborn.ink",
    // Its pages allow browser requests (CORS)
    needsServer: false,
    matches: (url) => DECK.test(url.trim()),
    read: async (url, { fetchText }) => {
        const id = DECK.exec(url.trim())?.[1];
        if (!id) throw new Error("This is not a deck link from Dreamborn.");
        const page = await fetchText(`https://dreamborn.ink/decks/${id}`);
        let lines: ReadLine[] = [];
        try {
            lines = deckOnPage(page);
        } catch {
            // Unknown page format: reported below as "no list found"
        }
        if (lines.length === 0) throw new Error("No list was found on this page of Dreamborn. Copy the list there and paste it here.");
        return { lines, leftOut: [] };
    },
};
