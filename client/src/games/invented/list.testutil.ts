/** The invented game's lists: lines, headings, noise, a code that is a whole list, and links to a list site. */
import type { ListFormat, ListImporter } from "../types";
import { languageTail, splitLanguage } from "../shared/listLine";
import { listReader, takeQuantity, type LineRead } from "../shared/listReader";

const ID = "(?:HB[12]|PR)-(?:T\\d{2}|\\d{3})(?:-A)?";
const PRINTING = new RegExp(`\\s*\\[(${ID})\\]$`, "i");
const ID_ALONE = new RegExp(`^(${ID})$`, "i");
const COLOR = /\s*\((red|yellow|blue)\)$/i;

/** "3x Harbor Watch (red) [HB1-001]", in any part; "HB1-001" alone; each with "lang:de" at the end. */
export function inventedLine(text: string): LineRead | null {
    const { quantity, rest: written } = takeQuantity(text);
    const { rest, lang } = splitLanguage(written);
    const alone = ID_ALONE.exec(rest)?.[1];
    if (alone) return { quantity, asked: written, ref: alone.toUpperCase(), ...(lang ? { lang } : {}) };
    const ref = PRINTING.exec(rest)?.[1]?.toUpperCase();
    const asked = rest.replace(PRINTING, "");
    const variant = COLOR.exec(asked)?.[1]?.toLowerCase();
    // The number in a telling name: "Captain Nell (HB1-030)"
    const told = new RegExp(`\\s*\\((${ID})\\)$`, "i").exec(asked)?.[1]?.toUpperCase();
    const name = asked.replace(COLOR, "").replace(new RegExp(`\\s*\\(${ID}\\)$`, "i"), "").trim();
    if (!name || /^[\d\W]+$/.test(name)) return null;
    return { quantity, asked: written, name, ...(lang ? { lang } : {}), ...(variant ? { variant } : {}), ...(ref ?? told ? { ref: ref ?? told } : {}) };
}

export const inventedList: ListFormat = {
    placeholder: "3x Harbor Watch (red)\n1x Captain Nell\nFor a specific printing add its number:\n1x Keeper of the Lamp [HB1-020-A]",
    formats: [
        { label: "Quantity and name", examples: ["3x Harbor Watch (red)", "1 Night Market"] },
        { label: "Printed number", examples: ["2xHB2-005", "1x Keeper of the Lamp [HB1-020-A]"] },
    ],
    sections: ["Crew", "Places"],
    read: listReader({
        // tide:HB1-001*3;HB1-020
        whole: (text) => {
            const code = /^tide:(\S+)$/i.exec(text)?.[1];
            return code ? code.split(";").map((part) => {
                const [ref, copies] = part.split("*");
                return { ref: ref.toUpperCase(), asked: ref.toUpperCase(), quantity: Number(copies ?? 1) };
            }) : null;
        },
        heading: (line) => {
            const leader = /^Leader:\s*(\S.*)$/i.exec(line)?.[1];
            if (leader) return { section: "Leader", card: leader };
            const section = /^(Crew|Places)(?:\s*\(\d+\))?:?$/i.exec(line)?.[1];
            return section ? { section } : null;
        },
        noise: /^(?:\/\/|Made with Tide Decks)/i,
        line: inventedLine,
    }),
    write: (card, quantity, language) => `${quantity}x ${card.name.replace(/\s*\((?:HB|PR)[^)]*\)$/, "")}${card.ref ? ` [${card.ref}]` : ""}${languageTail(card.lang, language)}`,
};

const DECKS = "decks.lantern-tide.example";

export const tideDecks: ListImporter = {
    id: "tidedecks",
    name: "Tide Decks",
    site: `https://${DECKS}`,
    needsServer: false,
    relay: [{ host: DECKS, path: "^/api/decks/[0-9]{1,9}$", gives: "json", keep: { minutes: 10 }, maxBytes: 200_000 }],
    matches: (url) => new RegExp(`^https://${DECKS.replace(/\./g, "\\.")}/decks/\\d+`).test(url),
    read: async (url, { fetchJson }) => {
        const id = /\/decks\/(\d+)/.exec(url)![1];
        const { deck } = await fetchJson<{ deck: { count: number; card: string }[] }>(`https://${DECKS}/api/decks/${id}`);
        return { lines: deck.map(({ count, card }) => ({ raw: `${count}x ${card}`, asked: card, quantity: count, name: "", ref: card })), leftOut: [] };
    },
};
