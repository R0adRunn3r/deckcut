import { useMemo } from "react";
import { useSettingsStore } from "../store/settings";
import { ImageSource, type CardOption } from "../../../shared/types";
import { useSelectionStore } from "../store/selection";
import { useShallow } from "zustand/shallow";
import { chosenOfGame, sortCards, sortInUse, sortOfGame, matchesChosen, matchesFilters, getCardTypes, type FilterCriteria } from "../helpers/sortAndFilterUtils";
import { gameModule } from "@/games/registry";
import { gameOfCard, projectGameOf } from "@/games/legacy";

export function useFilteredAndSortedCards(cards: CardOption[] = []) {
    const { sortBy, sortOrder, filterManaCost, filterColors, filterTypes, filterCategories, filterMatchType, filterByFacet, projectGame } =
        useSettingsStore(
            useShallow((state) => ({
                sortBy: state.sortBy,
                sortOrder: state.sortOrder,
                filterManaCost: state.filterManaCost,
                filterColors: state.filterColors,
                filterTypes: state.filterTypes,
                filterCategories: state.filterCategories,
                filterMatchType: state.filterMatchType,
                filterByFacet: state.filterByFacet,
                projectGame: projectGameOf(state),
            }))
        );
    const flippedCardsSet = useSelectionStore((state) => state.flippedCards);

    const cardMap = useMemo(() => {
        const map = new Map<string, CardOption>();
        for (const c of cards) {
            map.set(c.uuid, c);
        }
        return map;
    }, [cards]);

    const { result: filteredCards, idsToFlip } = useMemo(() => {
        const result: CardOption[] = [];
        const idsToFlip: { uuid: string, targetState: boolean }[] = [];
        const processedUuids = new Set<string>();

        const criteria: FilterCriteria = {
            manaCost: filterManaCost,
            colors: filterColors,
            types: filterTypes,
            categories: filterCategories,
            matchType: filterMatchType
        };
        // Facet filters of the project's game do not apply to another game's cards
        const chosen = chosenOfGame(gameModule(projectGame), filterByFacet);

        for (const c of cards) {
            // Linked backs are represented by their front
            if (c.linkedFrontId && cardMap.has(c.linkedFrontId)) {
                continue;
            }
            if (processedUuids.has(c.uuid)) continue;

            if (criteria.categories.length > 0) {
                if (!c.category || !criteria.categories.includes(c.category)) continue;
            }

            if (chosen.length > 0 && gameOfCard(c, projectGame) === projectGame && !matchesChosen(c, chosen)) continue;

            const otherTypes = criteria.types.filter(t => t !== "Dual Faced");
            const dfcIsStrictRequirement = criteria.types.includes("Dual Faced") &&
                (criteria.matchType === "exact" || otherTypes.length === 0);

            if (dfcIsStrictRequirement) {
                if (!c.linkedFrontId && !c.linkedBackId) continue;
                if (c.linkedBackId) {
                    const back = cardMap.get(c.linkedBackId);
                    if (back && back.source === ImageSource.Cardback) continue;
                }
            }

            if (criteria.manaCost.length > 0) {
                const cmc = c.cmc ?? 0;
                const match = criteria.manaCost.includes(7) && cmc >= 7 ? true : criteria.manaCost.includes(cmc);
                if (!match) continue;
            }

            let visibleFace = c;
            let hiddenFace: CardOption | undefined = undefined;

            const isFlipped = flippedCardsSet.has(c.uuid);

            if (isFlipped && c.linkedBackId && cardMap.has(c.linkedBackId)) {
                visibleFace = cardMap.get(c.linkedBackId)!;
                hiddenFace = c;
            } else if (!isFlipped && c.linkedBackId && cardMap.has(c.linkedBackId)) {
                visibleFace = c;
                hiddenFace = cardMap.get(c.linkedBackId);
            } else if (c.linkedFrontId && cardMap.has(c.linkedFrontId)) {
                visibleFace = c;
                hiddenFace = cardMap.get(c.linkedFrontId);
            }

            if (matchesFilters(visibleFace, criteria)) {
                result.push(c);
                processedUuids.add(c.uuid);
                continue;
            }

            // Matches only on the hidden face: flip the card to show it
            if (hiddenFace && matchesFilters(hiddenFace, criteria)) {
                idsToFlip.push({ uuid: c.uuid, targetState: !isFlipped });
                result.push(c);
                processedUuids.add(c.uuid);
                continue;
            }

            // Matches only when both faces are taken together
            if (hiddenFace && matchesFilters(visibleFace, criteria, hiddenFace)) {
                result.push(c);
                processedUuids.add(c.uuid);
                continue;
            }
        }

        return { result, idsToFlip };
    }, [cards, cardMap, filterManaCost, filterColors, filterTypes, filterCategories, filterMatchType, filterByFacet, projectGame, flippedCardsSet]);

    const filteredAndSortedCards = useMemo(() => {
        if (filteredCards.length === 0) return filteredCards;
        const game = gameModule(projectGame);
        return sortCards(filteredCards, { by: sortInUse(game, sortBy), order: sortOrder, own: sortOfGame(game, sortBy) });
    }, [filteredCards, sortBy, sortOrder, projectGame]);

    return {
        cards,
        filteredAndSortedCards,
        idsToFlip,
        getCardTypes
    };
}

