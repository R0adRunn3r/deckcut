import type { Printing } from "@/games/types";

/** Caption of a printing's tile, for cards whose printings come in several versions. */
export interface TileWords {
    /** Set and number: "ABC · 012" */
    place: string;
    /** "Rainbow foil", for example */
    version?: string;
    /** Only when place and version are not unique; used in the accessible name, not drawn */
    id?: string;
}

/** "ABC · 012" */
export const placeOf = (print: Printing) => [print.set.toUpperCase(), print.number].filter(Boolean).join(" · ");

/**
 * Captions for the cards whose printings come in several versions (foil and non-foil, two editions),
 * because their pictures are often identical. Other cards get none.
 */
export function tellApart(prints: readonly Printing[]): ReadonlyMap<Printing, TileWords> {
    const byCard = new Map<string, Printing[]>();
    for (const print of prints) {
        const printings = byCard.get(print.name);
        if (printings) printings.push(print);
        else byCard.set(print.name, [print]);
    }
    const words = new Map<Printing, TileWords>();
    for (const printings of byCard.values()) {
        const versions = new Set(printings.map((print) => print.variant ?? ""));
        if (versions.size < 2) continue;
        const seen = new Map<string, number>();
        const wordsOf = (print: Printing) => `${placeOf(print)}|${print.variant ?? ""}`.toLowerCase();
        for (const print of printings) seen.set(wordsOf(print), (seen.get(wordsOf(print)) ?? 0) + 1);
        for (const print of printings) {
            words.set(print, {
                place: placeOf(print),
                ...(print.variant ? { version: print.variant } : {}),
                ...(seen.get(wordsOf(print))! > 1 ? { id: print.ref.id } : {}),
            });
        }
    }
    return words;
}
