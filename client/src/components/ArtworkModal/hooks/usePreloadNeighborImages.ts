import { useEffect, useRef } from 'react';
import { gameOfCard, projectGameOf } from '@/games/legacy';
import { gameModule } from '@/games/registry';
import { tilePictureOf } from '@/games/shared/transfer';
import { imageUrlContext } from '@/helpers/imageHelper';
import { shownImageUrl } from '@/helpers/imageUrl';
import { askedOf, prefetchCataloguePrintings } from '@/hooks/useCataloguePrintings';
import { useSettingsStore } from '@/store/settings';
import type { CardOption } from '../../../../../shared/types';

interface UsePreloadNeighborImagesProps {
    allCards: CardOption[];
    currentIndex: number | null;
    navigationDirection: 'next' | 'prev' | null;
    /** Pictures loaded ahead for each neighbour: the first row of its tiles */
    preloadCount?: number;
    enabled?: boolean;
}

/**
 * Loads the printings and first pictures of the previous and next card, after those of the card on screen.
 * Never triggers the load of a game's whole catalogue: a card whose game has not loaded it is skipped.
 */
export function usePreloadNeighborImages({
    allCards,
    currentIndex,
    navigationDirection,
    preloadCount = 4,
    enabled = true,
}: UsePreloadNeighborImagesProps) {
    const preloadedUrlsRef = useRef<Set<string>>(new Set());

    useEffect(() => {
        if (!enabled || currentIndex === null || allCards.length < 2) return;
        const controller = new AbortController();

        const gameOf = (card: CardOption) => gameOfCard(card, projectGameOf(useSettingsStore.getState()));
        const phaseFor = (card: CardOption) => gameModule(gameOf(card)).catalogue?.bulk?.state().phase;
        const printingsOf = (card: CardOption) => {
            const settings = useSettingsStore.getState();
            const game = gameOf(card);
            return prefetchCataloguePrintings(game, card.name ?? '', settings.globalLanguage ?? 'en', controller.signal, askedOf(card));
        };

        const timer = setTimeout(async () => {
            const nextIndex = (currentIndex + 1) % allCards.length;
            const prevIndex = (currentIndex - 1 + allCards.length) % allCards.length;

            const primaryIndex = navigationDirection === 'prev' ? prevIndex : nextIndex;
            const secondaryIndex = navigationDirection === 'prev' ? nextIndex : prevIndex;

            try {
                if (["ready", "loading", undefined].includes(phaseFor(allCards[currentIndex]))) await printingsOf(allCards[currentIndex]);
                for (const card of new Set([allCards[primaryIndex], allCards[secondaryIndex]])) {
                    if (!card || !["ready", undefined].includes(phaseFor(card))) continue;
                    for (const print of (await printingsOf(card)).slice(0, preloadCount)) {
                        if (controller.signal.aborted) return;
                        const url = tilePictureOf(gameModule(print.ref.game), print);
                        if (!url || preloadedUrlsRef.current.has(url)) continue;
                        const shownFrom = shownImageUrl(url, imageUrlContext());
                        if (!shownFrom) continue;
                        preloadedUrlsRef.current.add(url);
                        new Image().src = shownFrom;
                    }
                }
            } catch {
                // The card is loaded when the user gets to it
            }
        }, 300);

        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [allCards, currentIndex, navigationDirection, preloadCount, enabled]);
}
