import { useState, useCallback } from "react";
import type { CardOption } from "../../../../../shared/types";
import { gameModule } from "@/games/registry";
import type { GameId, Printing } from "@/games/types";
import { useSettingsStore } from "@/store/settings";
import { debugLog } from "@/helpers/debug";
import { faceKey, newGuess, type Choice } from "../choiceOrder";

/** A printing about to replace a card's picture, shown for that card while it is applied. */
export interface ArtPreview {
    cardUuid: string;
    print: Printing;
    face: 0 | 1;
    /** Set when the printing is an automatic guess, which gives way to any choice by the user */
    guess?: Choice;
}

/** The preview of a card's replacement, and the automatic guess for a card whose lookup failed. */
export function useArtworkSearch() {
    const [isSearching, setIsSearching] = useState(false);
    const [preview, setPreview] = useState<ArtPreview | null>(null);

    const showPreview = useCallback((cardUuid: string, print: Printing, face: 0 | 1 = 0) => {
        setPreview({ cardUuid, print, face });
    }, []);

    const clearPreview = useCallback((cardUuid: string) => {
        setPreview((shown) => (shown?.cardUuid === cardUuid ? null : shown));
    }, []);

    /**
     * Asks the card's game what an unknown name most likely means and previews the answer.
     * Does nothing when the user has made a choice for the card, before or during the lookup.
     */
    const guessCard = useCallback(async (card: Pick<CardOption, "uuid" | "name">, game: GameId) => {
        const catalogue = gameModule(game).catalogue;
        if (!card.name || !catalogue?.closest) return;
        const front = faceKey(card.uuid, "front");
        const guess = newGuess(front);
        if (!guess) return;
        debugLog("[ArtworkModal] guessCard:", { name: card.name, game });
        setIsSearching(true);
        try {
            const print = await catalogue.closest(card.name, {
                lang: useSettingsStore.getState().globalLanguage ?? "en",
                options: {},
                preferredSets: [],
            });
            if (!print) {
                debugLog("No cards found for query:", card.name);
            } else if (guess.stands(front)) {
                setPreview({ cardUuid: card.uuid, print, face: 0, guess });
            }
        } catch (e) {
            debugLog("Search failed:", e);
        } finally {
            setIsSearching(false);
        }
    }, []);

    return {
        isSearching,
        preview,
        setPreview,
        showPreview,
        clearPreview,
        guessCard,
    };
}
