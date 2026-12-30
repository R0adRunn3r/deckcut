import type { ReadLine } from "@/games/types";
import { splitQuantity } from "@/games/shared/listLine";

/** The line as written, or rebuilt with quantity and printing where the raw text lacks them (a list read from a link). */
function textOf({ raw, asked, quantity, name, set, number }: ReadLine): string {
    const written = splitQuantity(raw);
    const saysPrinting = asked !== name || written.rest !== name || !set;
    if (written.quantity === quantity && saysPrinting) return raw;
    return `${quantity}x ${asked}${saysPrinting ? "" : ` (${set})${number ? ` ${number}` : ""}`}`;
}

/** Some lines of a list as text, with section headings when the whole list has more than one section. */
export function listOf(lines: readonly ReadLine[], whole: readonly ReadLine[]): string {
    if (new Set(whole.map(({ section }) => section)).size < 2) return lines.map(textOf).join("\n");
    const text: string[] = [];
    let section: string | undefined;
    for (const line of lines) {
        if (line.section && line.section !== section) {
            section = line.section;
            text.push(...(text.length > 0 ? ["", section] : [section]));
        }
        text.push(textOf(line));
    }
    return text.join("\n");
}
