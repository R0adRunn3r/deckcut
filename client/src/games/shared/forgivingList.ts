import { parseDeckList } from "@/helpers/importParsers";
import type { ListReading, ReadLine } from "../types";
import { splitQuantity } from "./listLine";

/** A game's `read` that takes every line that is not a heading as a card. */
export function readForgiving(text: string): ListReading {
    const cards = parseDeckList(text);
    // parseDeckList does not return the source lines: they are matched by order, skipping lines that give no card alone (headings)
    const written = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && parseDeckList(line).length > 0);
    return {
        lines: cards.map((card, i): ReadLine => ({
            raw: written[i],
            asked: splitQuantity(written[i]).rest,
            quantity: card.quantity,
            name: card.name,
            ...(card.set !== undefined ? { set: card.set } : {}),
            ...(card.number !== undefined ? { number: card.number } : {}),
            ...(card.language !== undefined ? { lang: card.language } : {}),
            ...(card.mpcId !== undefined ? { picture: card.mpcId } : {}),
            ...(card.isToken ? { token: true } : {}),
            ...(card.category !== undefined ? { section: card.category } : {}),
        })),
        leftOut: [],
    };
}
