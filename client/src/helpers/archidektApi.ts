// Archidekt deck API: https://www.archidekt.com/api/decks/{id}/ (types modelled on the pyrchidekt Python library)

import { API_BASE } from "@/constants";
import { whenServerKnown } from "@/store/serverStatus";

export interface ArchidektOracleCard {
    id: number;
    name: string;
    cmc: number;
    colorIdentity: string[];
    colors: string[];
    layout: string;
    types: string[];
}

export interface ArchidektEdition {
    editioncode: string;
    editionname: string;
}

export interface ArchidektCard {
    id: number;
    uid: string; // Scryfall UUID
    artist: string;
    collectorNumber: string;
    edition: ArchidektEdition;
    oracleCard: ArchidektOracleCard;
}

export interface ArchidektDeckCard {
    quantity: number;
    card: ArchidektCard;
    categories: string[];
}

export interface ArchidektCategory {
    name: string;
    includedInDeck: boolean;
    includedInPrice: boolean;
    isPremier: boolean;
}

export interface ArchidektDeck {
    id: number;
    name: string;
    description: string;
    featured: string;
    cards: ArchidektDeckCard[];
    categories: ArchidektCategory[];
}

/** The deck id in a URL such as https://www.archidekt.com/decks/123456/deck-name, or null. */
export function extractArchidektDeckId(url: string): string | null {
    if (!url) return null;

    const match = url.match(/archidekt\.com\/decks\/(\d+)/i);
    return match?.[1] ?? null;
}

export function isArchidektUrl(url: string): boolean {
    return extractArchidektDeckId(url) !== null;
}

/** Fetches a deck through the server, because Archidekt blocks cross-origin requests. */
export async function fetchArchidektDeck(deckId: string): Promise<ArchidektDeck> {
    if (!(await whenServerKnown())) {
        throw new Error("Deck links need the Deckcut server.");
    }
    const response = await fetch(`${API_BASE}/api/archidekt/decks/${deckId}`);

    if (!response.ok) {
        if (response.status === 404) {
            throw new Error("Deck not found. It may be private or deleted.");
        }
        throw new Error(`Failed to fetch deck: ${response.status} ${response.statusText}`);
    }

    return await response.json();
}

export interface ParsedArchidektCard {
    name: string;
    set: string;
    number: string;
    quantity: number;
    scryfallId: string;
    category: string;
    isToken?: boolean;
}

/** Every card of the deck, sideboard and maybeboard included: users usually print everything. */
export function extractCardsFromDeck(deck: ArchidektDeck): ParsedArchidektCard[] {
    const cards: ParsedArchidektCard[] = [];

    // Archidekt also uses card types as categories; those belong to the type filter
    const cardTypes = new Set([
        "creature", "land", "artifact", "enchantment", "instant", "sorcery",
        "planeswalker", "battle", "kindred", "tribal"
    ]);

    const deckCategories = new Set([
        "commander", "mainboard", "sideboard", "maybeboard", "companion",
        "considering", "acquire", "trade", "tokens"
    ]);

    for (const deckCard of deck.cards) {
        const validCategories = deckCard.categories.filter(cat => {
            const lower = cat.toLowerCase();
            // An unknown name is a category the deck's author made
            return deckCategories.has(lower) || !cardTypes.has(lower);
        });

        let primaryCategory = validCategories[0] || "Mainboard";
        if (validCategories.some(c => c.toLowerCase() === "commander")) {
            primaryCategory = "Commander";
        } else if (validCategories.some(c => c.toLowerCase() === "mainboard")) {
            primaryCategory = "Mainboard";
        }

        const isToken = validCategories.some(c => c.toLowerCase() === 'tokens');

        cards.push({
            name: deckCard.card.oracleCard.name.replace(/\s*★\s*$/, "").trim(),
            set: deckCard.card.edition.editioncode.toLowerCase(),
            number: deckCard.card.collectorNumber.replace(/\s*★\s*$/, "").trim(),
            quantity: deckCard.quantity,
            scryfallId: deckCard.card.uid,
            category: primaryCategory,
            isToken,
        });
    }

    return cards;
}

export function getDeckSummary(deck: ArchidektDeck): { name: string; cardCount: number } {
    const cards = extractCardsFromDeck(deck);
    const cardCount = cards.reduce((sum, c) => sum + c.quantity, 0);
    return { name: deck.name, cardCount };
}
