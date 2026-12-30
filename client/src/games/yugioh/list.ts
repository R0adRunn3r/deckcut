import type { ListFormat, ListImporter } from "../types";
import { listReader, takeQuantity, type LineRead } from "../shared/listReader";

export const MAIN = "Main";
export const EXTRA = "Extra";
export const SIDE = "Side";

/** Some programs pad passcodes with zeros to eight digits. */
const PASSCODE = /^0*([1-9]\d{2,8})$/;
/** "Dark Magician [46986415]" */
const ARTWORK = /\s*\[0*([1-9]\d{2,8})\]$/;
/** "RA01-EN008", "LOB-005", "SR03-ENTKN" */
const CODE = "[A-Z0-9]{2,5}-(?:[A-Z]{0,5}[0-9]{1,3}K?|ENTKN)";
const CODE_ALONE = new RegExp(`^(${CODE})$`, "i");
/** In brackets, optionally followed by the rarity. */
const CODE_AFTER = new RegExp(`\\s+(?:\\((${CODE})(?:\\s[^()]*)?\\)|\\[(${CODE})(?:\\s[^[\\]]*)?\\])$`, "i");
const CODE_BARE = /\s+([A-Z0-9]{2,5}-[A-Z]{0,3}\d{3})$/;
/** Card names whose leading number is not a quantity. */
const NUMBER_IN_NAME = /^7 (?:Colored Fish|Completed)$/i;
/** Card names that look like set codes. */
const CODE_AS_NAME = /^(?:TG-SX1|TG1-EM1|TGX3-DX2)$/i;

export function line(text: string): LineRead | null {
    if (/^\w+:\/\//.test(text)) return null;
    if (NUMBER_IN_NAME.test(text)) return { name: text };
    let { quantity, rest } = takeQuantity(text);
    const after = quantity === undefined ? /^(\S.*\S)\s+[x×](\d{1,2})$/i.exec(rest) : null;
    if (after) [rest, quantity] = [after[1], Number(after[2])];
    if (quantity === 0) return null;
    const amount = quantity === undefined ? {} : { quantity };

    const passcode = PASSCODE.exec(rest)?.[1];
    if (passcode) return { ...amount, asked: rest, ref: passcode };
    const code = CODE_AS_NAME.test(rest) ? undefined : CODE_ALONE.exec(rest)?.[1];
    if (code) return { ...amount, asked: rest, number: code.toUpperCase() };

    const ref = ARTWORK.exec(rest)?.[1];
    let name = rest.replace(ARTWORK, "");
    const told = CODE_AFTER.exec(name) ?? CODE_BARE.exec(name);
    if (told) name = name.slice(0, told.index);
    const number = (told?.[1] ?? told?.[2])?.toUpperCase();
    // Cards named "???" and "7" exist; "7" is read as one only after a quantity
    if (!/[\p{L}\p{N}]/u.test(name) && !/^\?+$/.test(name)) return null;
    if (/^\d+$/.test(name) && quantity === undefined) return null;
    return { ...amount, asked: rest, name, ...(number ? { number } : {}), ...(ref ? { ref } : {}) };
}

/** Decodes one part of a "ydke://" link: base64 of little-endian 32-bit passcodes. Null when malformed. */
function passcodesIn(part: string): string[] | null {
    let bytes: string;
    try {
        bytes = atob(part);
    } catch {
        return null;
    }
    if (bytes.length % 4 !== 0) return null;
    return Array.from({ length: bytes.length / 4 }, (_, i) =>
        String([3, 2, 1, 0].reduce((sum, at) => sum * 256 + bytes.charCodeAt(i * 4 + at), 0)));
}

function cardsOf(section: string, passcodes: readonly string[]): LineRead[] {
    const copies = new Map<string, number>();
    for (const passcode of passcodes) copies.set(passcode, (copies.get(passcode) ?? 0) + 1);
    return [...copies].map(([ref, quantity]) => ({ ref, asked: ref, quantity, section }));
}

function ydke(text: string): LineRead[] | null {
    const parts = /^ydke:\/\/([A-Za-z0-9+/=]*)!([A-Za-z0-9+/=]*)!([A-Za-z0-9+/=]*)!?$/i.exec(text.replace(/\s+/g, ""));
    if (!parts) return null;
    const sections = [MAIN, EXTRA, SIDE].map((section, i) => {
        const passcodes = passcodesIn(parts[i + 1]);
        return passcodes && cardsOf(section, passcodes);
    });
    if (sections.some((section) => section === null)) return null;
    const cards = sections.flatMap((section) => section ?? []);
    return cards.length > 0 ? cards : null;
}

const SECTIONS: Record<string, string> = { main: MAIN, extra: EXTRA, side: SIDE };

function heading(text: string): { section?: string } | null {
    const inFile = /^(?:#(main|extra)|!(side))$/i.exec(text);
    if (inFile) return { section: SECTIONS[(inFile[1] ?? inFile[2]).toLowerCase()] };
    // "== EXTRA DECK (15 cards) ==", "Side Deck (15)", "Monsters:"
    const framed = /^==\s*(.*?)\s*==$/.exec(text)?.[1];
    const words = framed ?? text;
    const section = /^(main|extra|side)(?:\s+deck)?\s*(?:[:([].*|\d+)?$/i.exec(words)?.[1];
    if (section) return { section: SECTIONS[section.toLowerCase()] };
    if (/^(?:monsters?|spells?|traps?)(?:\s+cards?)?\s*(?:[:([].*)?$/i.test(words)) return framed === undefined ? {} : { section: MAIN };
    return framed === undefined ? null : {};
}

export const list: ListFormat = {
    placeholder: "3 Ash Blossom & Joyous Spring\n1 Dark Magician\nFor a specific artwork add its passcode:\n1 Dark Magician [46986415]\nThe text of a .ydk file or a YDKe link can be pasted too:\n14558127",
    formats: [
        { label: "Quantity and name", examples: ["3 Ash Blossom & Joyous Spring", "3x Effect Veiler", "1 Dark Magician [46986415]"] },
        { label: "YDK file (passcodes)", examples: ["14558127"] },
        { label: "YDKe link", examples: ["ydke://ryPeAA==!!!"] },
        { label: "Set code", examples: ["3 Ash Blossom & Joyous Spring (RA01-EN008)", "1 RA01-EN008"] },
    ],
    sections: [MAIN, EXTRA, SIDE],
    read: listReader({
        whole: ydke,
        heading,
        noise: /^(?:\/\/|#)/,
        line,
    }),
    // Adds the passcode when the name alone would resolve to another artwork
    write: ({ name, ref, variant }, quantity) => `${quantity} ${name}${variant && ref ? ` [${ref}]` : ""}`,
};

const DECK_SITE = "ygoprodeck.com";
const DECK = /^(?:https?:\/\/)?(?:www\.)?ygoprodeck\.com\/deck\/([a-z0-9-]+-\d+)\/?(?:[?#].*)?$/i;
/** Inline script of the deck page: var maindeckjs = '["97268402","97268402"]' */
const partOfPage = (part: string) => `var ${part}deckjs = '\\[([0-9",]*)\\]'`;

/** YGOPRODeck deck pages. The relay extracts the three passcode lists; the rest of the page never reaches the app. */
export const deckPages: ListImporter = {
    id: "ygoprodeck",
    name: "YGOPRODeck",
    site: `https://${DECK_SITE}`,
    needsServer: false,
    relay: [{
        host: DECK_SITE,
        path: "^/deck/[a-z0-9-]+-[0-9]{1,9}$",
        gives: "text",
        keep: { minutes: 60 },
        maxBytes: 2_000_000,
        extract: { main: partOfPage("main"), extra: partOfPage("extra"), side: partOfPage("side") },
    }],
    matches: (url) => DECK.test(url),
    read: async (url, { fetchJson }) => {
        const deck = DECK.exec(url)![1].toLowerCase();
        const parts = await fetchJson<Partial<Record<"main" | "extra" | "side", string>>>(`https://${DECK_SITE}/deck/${deck}`);
        const cards = (["main", "extra", "side"] as const)
            .flatMap((part) => cardsOf(SECTIONS[part], (parts[part] ?? "").match(/\d+/g) ?? []));
        return {
            lines: cards.map((card) => ({ ...card, raw: card.ref!, asked: card.ref!, quantity: card.quantity!, name: "" })),
            leftOut: [],
        };
    },
};
