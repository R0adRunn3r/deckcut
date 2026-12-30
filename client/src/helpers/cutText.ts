/** Punctuation that must not be left before the ellipsis */
const LOOSE_END = /[\s([{,;:/&–—-]+$/;

/** Cuts a text to `most` characters with an ellipsis, at a word's end unless that would leave less than half of it. */
export function cutAtWord(text: string, most: number): string {
    if (text.length <= most) return text;
    const room = text.slice(0, most - 1);
    const lastSpace = /\s/.test(text[most - 1]) ? room.length : room.search(/\s\S*$/);
    const cut = lastSpace > most / 2 ? room.slice(0, lastSpace) : room;
    return `${cut.replace(LOOSE_END, "")}…`;
}
