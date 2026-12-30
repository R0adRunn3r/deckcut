const QUANTITY = /^\s*(\d+)\s*x?\s+(.+)$/i;
const LANGUAGE_TAIL = /\s+(?:lang|language|l):([a-z]{2,3}(?:-[a-z]{2})?)\s*$/i;

/** "3x Name" gives 3 and "Name"; 1 when there is no quantity. */
export function splitQuantity(raw: string): { quantity: number; rest: string } {
    const match = raw.match(QUANTITY);
    if (!match) return { quantity: 1, rest: raw.trim() };
    return { quantity: Math.max(1, parseInt(match[1], 10)), rest: match[2].trim() };
}

/** Splits off a language at the end of the text ("… lang:fr"). */
export function splitLanguage(text: string): { rest: string; lang?: string } {
    const language = text.match(LANGUAGE_TAIL);
    if (!language) return { rest: text.trim() };
    return { rest: text.slice(0, language.index).trim(), lang: language[1].toLowerCase() };
}

/** The language suffix of a written line; empty when the card is in the project's language. */
export function languageTail(lang: string | undefined, projectLanguage: string | undefined): string {
    return lang && projectLanguage && lang !== projectLanguage ? ` lang:${lang}` : "";
}
