import { API_BASE } from "@/constants";
import { whenServerKnown } from "@/store/serverStatus";
import { debugLog } from "./debug";

export interface MoxfieldCard {
    id: string;
    uniqueCardId: string;
    scryfall_id: string;
    set: string;
    set_name: string;
    name: string;
    cn: string; // collector number
    layout: string;
    type_line: string;
}

export interface MoxfieldDeckCard {
    quantity: number;
    boardType: string;
    finish: string;
    isFoil: boolean;
    card: MoxfieldCard;
}

export interface MoxfieldDeck {
    id: string;
    name: string;
    format: string;
    publicId: string;
    publicUrl: string;
    mainboard: Record<string, MoxfieldDeckCard>;
    sideboard: Record<string, MoxfieldDeckCard>;
    maybeboard: Record<string, MoxfieldDeckCard>;
    commanders: Record<string, MoxfieldDeckCard>;
    companions: Record<string, MoxfieldDeckCard>;
    mainboardCount: number;
    sideboardCount: number;
    maybeboardCount: number;
    commandersCount: number;
    companionsCount: number;
}

/** The deck's publicId, from a URL such as "https://www.moxfield.com/decks/ly1m26eBokyw3NnYO-yYNA"; null when it is not one. */
export function extractMoxfieldDeckId(url: string): string | null {
    if (!url) return null;

    const match = url.match(/moxfield\.com\/decks\/([a-zA-Z0-9_-]+)/i);
    return match?.[1] ?? null;
}

export function isMoxfieldUrl(url: string): boolean {
    return extractMoxfieldDeckId(url) !== null;
}

// Exposed by the Electron preload script
interface ElectronAPI {
    fetchMoxfieldDeck?: (deckId: string) => Promise<MoxfieldDeck>;
}

const getElectronAPI = (): ElectronAPI | undefined => {
    return (window as { electronAPI?: ElectronAPI }).electronAPI;
};

/** Moxfield has no CORS and is behind Cloudflare: Electron fetches through Chromium's network stack, browsers through the server. */
export async function fetchMoxfieldDeck(deckId: string): Promise<MoxfieldDeck> {
    const electronAPI = getElectronAPI();

    if (electronAPI?.fetchMoxfieldDeck) {
        debugLog(`[moxfieldApi] Using Electron IPC for deck: ${deckId}`);
        try {
            const result = await electronAPI.fetchMoxfieldDeck(deckId);
            debugLog(`[moxfieldApi] Electron IPC success: ${result.name}`);
            return result;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            console.error(`[moxfieldApi] Electron IPC failed: ${message}`);
            throw error;
        }
    }

    if (!(await whenServerKnown())) {
        throw new Error("Deck links need the Deckcut server.");
    }
    debugLog(`[moxfieldApi] Using server proxy for deck: ${deckId}`);
    const response = await fetch(`${API_BASE}/api/moxfield/decks/${deckId}`);

    if (!response.ok) {
        console.error(`[moxfieldApi] Server proxy error: ${response.status} ${response.statusText}`);
        if (response.status === 404) {
            throw new Error("Deck not found. It may be private or deleted.");
        }
        throw new Error(`Failed to fetch deck: ${response.status} ${response.statusText}`);
    }

    const result = await response.json();
    debugLog(`[moxfieldApi] Server proxy success: ${result.name}`);
    return result;
}

export interface ParsedMoxfieldCard {
    name: string;
    set: string;
    number: string;
    quantity: number;
    scryfallId: string;
    category: string;
    isToken?: boolean;
}

function normalizeCategory(boardType: string): string {
    const mapping: Record<string, string> = {
        mainboard: "Mainboard",
        sideboard: "Sideboard",
        maybeboard: "Maybeboard",
        commanders: "Commander",
        companions: "Companion",
    };

    const normalized = mapping[boardType.toLowerCase()];
    if (normalized) return normalized;

    return boardType.charAt(0).toUpperCase() + boardType.slice(1).toLowerCase();
}

/** The cards of all boards, including sideboard and maybeboard. */
export function extractCardsFromDeck(deck: MoxfieldDeck): ParsedMoxfieldCard[] {
    const cards: ParsedMoxfieldCard[] = [];

    const boards: Array<{ data: Record<string, MoxfieldDeckCard>; category: string }> = [
        { data: deck.commanders || {}, category: "Commander" },
        { data: deck.companions || {}, category: "Companion" },
        { data: deck.mainboard || {}, category: "Mainboard" },
        { data: deck.sideboard || {}, category: "Sideboard" },
        { data: deck.maybeboard || {}, category: "Maybeboard" },
    ];

    for (const board of boards) {
        for (const deckCard of Object.values(board.data)) {
            // "Token Creature — Human Soldier"
            const isToken = deckCard.card.type_line?.toLowerCase().includes('token');

            cards.push({
                name: deckCard.card.name,
                set: deckCard.card.set.toLowerCase(),
                number: deckCard.card.cn,
                quantity: deckCard.quantity,
                scryfallId: deckCard.card.scryfall_id,
                category: normalizeCategory(deckCard.boardType) || board.category,
                isToken,
            });
        }
    }

    return cards;
}

export function getDeckSummary(deck: MoxfieldDeck): { name: string; cardCount: number } {
    const cards = extractCardsFromDeck(deck);
    const cardCount = cards.reduce((sum, c) => sum + c.quantity, 0);
    return { name: deck.name, cardCount };
}
