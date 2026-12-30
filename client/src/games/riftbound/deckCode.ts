/**
 * Piltover Archive deck codes, versions 1 to 6 of its published format: base32 over varints
 * (7 bits per byte, lowest first), with cards grouped by copies, then by set and version.
 * A code with an unknown set or version is rejected whole, not read with cards missing.
 */
export interface Deck {
    /** Codes as "OGN-007a". */
    main: { code: string; quantity: number }[];
    side: { code: string; quantity: number }[];
    /** Also counted in `main`. */
    champion?: string;
    /** Legends beyond the one in `main`. */
    legends: string[];
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/** The index in SETS, VERSIONS and NUMBERS is the value in the code: the order matters. */
const SETS = ["OGN", "OGS", "ARC", "SFD", "UNL", "VEN", "RAD", "LGC"];
const VERSIONS = ["", "a", "*", "b", "c"];
const NUMBERS = [(n: number) => String(n).padStart(3, "0"), (n: number) => `R${String(n).padStart(2, "0")}`, (n: number) => `SP${n}`];
/** Up to version 4 the groups run from this many copies down to 1. */
const MOST_IN_MAIN = 12;
const MOST_IN_SIDE = 3;

function bytesOf(text: string): number[] {
    const bytes: number[] = [];
    let bits = 0;
    let held = 0;
    for (const letter of text) {
        held = ((held << 5) | LETTERS.indexOf(letter)) & 0xfff;
        bits += 5;
        if (bits >= 8) {
            bits -= 8;
            bytes.push((held >> bits) & 0xff);
        }
    }
    return bytes;
}

export function deckIn(text: string): Deck | null {
    if (!/^[A-Z2-7]{16,}$/.test(text)) return null;
    const [head, ...bytes] = bytesOf(text);
    const version = head & 15;
    if (head >> 4 !== 1 || version < 1 || version > 6) return null;

    let at = 0;
    const next = (): number => {
        for (let value = 0, shift = 0; shift < 28; shift += 7) {
            const byte = bytes[at++];
            if (byte === undefined) break;
            value |= (byte & 127) << shift;
            if (byte < 128) return value;
        }
        throw new Error("Not a deck code");
    };
    const known = <T,>(among: readonly T[]): T => {
        const one = among[next()];
        if (one === undefined) throw new Error("Not a deck code");
        return one;
    };

    try {
        // Marked: each number is preceded by its kind (normal, rune, special)
        const isMarked = version === 4 || (version > 4 && next() === 1);
        const numberOf = () => (isMarked ? known(NUMBERS) : NUMBERS[0])(next());
        const oneCard = () => {
            const [set, mark] = [known(SETS), known(VERSIONS)];
            return `${set}-${numberOf()}${mark}`;
        };
        const withCopies = (quantity: number): Deck["main"] => {
            const cards: Deck["main"] = [];
            for (let groups = next(); groups > 0; groups--) {
                const count = next();
                const [set, mark] = [known(SETS), known(VERSIONS)];
                for (let i = 0; i < count; i++) cards.push({ code: `${set}-${numberOf()}${mark}`, quantity });
            }
            return cards;
        };
        const part = (most: number): Deck["main"] => (version > 4
            ? Array.from({ length: next() }, () => withCopies(next())).flat()
            : Array.from({ length: most }, (_, i) => withCopies(most - i)).flat());

        const main = part(MOST_IN_MAIN);
        const side = version > 1 ? part(MOST_IN_SIDE) : [];
        const champion = version > 2 && at < bytes.length && next() === 1 ? oneCard() : undefined;
        const legends = version > 5 ? Array.from({ length: next() }, oneCard) : [];
        // Only zero padding may follow
        if (main.length === 0 || bytes.slice(at).some((byte) => byte !== 0)) return null;
        return { main, side, ...(champion ? { champion } : {}), legends };
    } catch {
        return null;
    }
}
