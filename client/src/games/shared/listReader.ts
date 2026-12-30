import type { ListReading, ReadLine } from "../types";

/** What a rule gives for a line. The reader adds `raw`, and `section` and `asked` when the rule leaves them out. */
export type LineRead = Partial<Omit<ReadLine, "raw">>;

export interface ListRules {
    /** Tried first: a paste that is a single link or code holding the whole list; null when it is not */
    whole?(text: string): readonly LineRead[] | null;
    /** Splits the paste into lines; by line breaks when absent */
    split?(text: string): readonly string[];
    /**
     * A heading and the section it opens; null for any other line. A heading that names a card opens no section: the one
     * it gives applies to that card alone.
     */
    heading?(line: string): { section?: string; card?: string } | null;
    /** Lines ignored without being reported (titles, credits, comments). Must not match anything that could be a card. */
    noise?: RegExp;
    /** One line as a card; null when it cannot be one. Leave `quantity` out when the line has none: listReader relies on it. */
    line(line: string): LineRead | null;
}

/** "3 x Name", "3x Name" and "3xName", but not an x that begins the name ("3 X-Wing") */
const QUANTITY = /^(\d{1,3})(?:\s*[x×]\s+|[x×](?=[\p{L}("'“‘«[])|\s+)(\S.*)$/iu;

/** Splits "3x Name", "3 Name" or "3xAB01-016". A number that is part of the name ("30,000-Year Turtle") is not a quantity. */
export function takeQuantity(line: string): { quantity?: number; rest: string } {
    const text = line.trim();
    const match = QUANTITY.exec(text);
    const quantity = match ? parseInt(match[1], 10) : 0;
    return match && quantity > 0 ? { quantity, rest: match[2].trim() } : { rest: text };
}

/**
 * Builds a game's list reader from its rules. If any line of a paste has a quantity, lines with no quantity, reference or
 * number are left out and reported: deck exports always write quantities, the text around them does not. A paste with no
 * quantity at all is a list of single cards.
 */
export function listReader(rules: ListRules): (text: string) => ListReading {
    const complete = (read: LineRead, raw: string, section?: string): ReadLine => {
        const name = read.name ?? "";
        return {
            ...read,
            raw,
            asked: read.asked || takeQuantity(raw).rest || name || read.ref || read.number || raw,
            quantity: read.quantity ?? 1,
            name,
            ...(read.section ?? section ? { section: read.section ?? section } : {}),
        };
    };

    return (text) => {
        const whole = rules.whole?.(text.trim());
        if (whole) {
            return { lines: whole.map((read) => complete(read, read.asked ?? read.name ?? read.ref ?? read.number ?? text.trim())), leftOut: [] };
        }

        const found: { at: number; line: ReadLine; says: boolean; counted: boolean }[] = [];
        const leftOut: { at: number; raw: string }[] = [];
        let section: string | undefined;

        (rules.split?.(text) ?? text.split(/\r?\n/)).forEach((written, at) => {
            const raw = written.trim();
            if (!raw) return;
            const heading = rules.heading?.(raw);
            if (heading) {
                if (!heading.card) {
                    if (heading.section !== undefined) section = heading.section;
                    return;
                }
                const read = rules.line(heading.card);
                // `asked` must not include the heading's word
                if (read) found.push({ at, line: complete({ ...read, asked: read.asked ?? takeQuantity(heading.card).rest }, raw, heading.section ?? section), says: true, counted: false });
                else leftOut.push({ at, raw });
                return;
            }
            if (rules.noise?.test(raw)) return;
            const read = rules.line(raw);
            if (!read || !(read.name || read.ref || read.number)) {
                leftOut.push({ at, raw });
                return;
            }
            const counted = read.quantity !== undefined;
            found.push({ at, line: complete(read, raw, section), says: counted || !!read.ref || !!read.number, counted });
        });

        const isDeck = found.some(({ counted }) => counted);
        const isKept = ({ says }: (typeof found)[number]) => !isDeck || says;
        leftOut.push(...found.filter((one) => !isKept(one)).map(({ at, line }) => ({ at, raw: line.raw })));
        return {
            lines: found.filter(isKept).map(({ line }) => line),
            leftOut: leftOut.sort((a, b) => a.at - b.at).map(({ raw }) => raw),
        };
    };
}
