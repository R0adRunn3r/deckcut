/**
 * Which printing a decklist entry gets when it names only the card.
 * Both rules are soft: a card with only digital or promotional printings still resolves. An explicit set always wins.
 */
import type { ScryfallApiCard } from "./types";

export interface PrintingPreferences {
    /** Skip printings that exist only in digital products (Arena, MTGO). */
    excludeDigital: boolean;
    /** False picks a non-promotional printing when one exists. */
    includePromos: boolean;
}

export const DEFAULT_PRINTING_PREFERENCES: Readonly<PrintingPreferences> = {
    excludeDigital: true,
    includePromos: true,
};

export function resolvePrintingPreferences(prefs?: Partial<PrintingPreferences>): PrintingPreferences {
    return {
        excludeDigital: prefs?.excludeDigital ?? DEFAULT_PRINTING_PREFERENCES.excludeDigital,
        includePromos: prefs?.includePromos ?? DEFAULT_PRINTING_PREFERENCES.includePromos,
    };
}

export function isPreferredPrinting(card: Pick<ScryfallApiCard, "digital" | "promo">, prefs: PrintingPreferences): boolean {
    if (prefs.excludeDigital && card.digital === true) return false;
    if (!prefs.includePromos && card.promo === true) return false;
    return true;
}

/** Scryfall search terms that keep only preferred printings; "" when every printing is fine. */
export function printingSearchFilter(prefs: PrintingPreferences): string {
    const terms: string[] = [];
    if (prefs.excludeDigital) terms.push("-is:digital");
    if (!prefs.includePromos) terms.push("-is:promo");
    return terms.join(" ");
}
