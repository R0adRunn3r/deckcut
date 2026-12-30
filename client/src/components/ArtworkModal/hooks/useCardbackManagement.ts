import { useState, useCallback } from "react";
import { db } from "@/db";
import { changeCardArtwork, createLinkedBackCard } from "@/helpers/dbUtils";
import { undoableChangeCardback } from "@/helpers/undoableActions";
import { useSelectionStore } from "@/store/selection";
import { useToastStore } from "@/store/toast";
import { getAllCardbacks, KNOWN_BUILTIN_CARDBACKS } from "@/helpers/cardbackLibrary";
import { followsDefaultCardback } from "@/helpers/defaultCardback";
import { faceKey, newChoice } from "../choiceOrder";
import type { CardOption } from "../../../../../shared/types";

interface UseCardbackManagementProps {
    isModalOpen: boolean;
    modalCard: CardOption | null;
    selectedFace: "front" | "back";
    applyToAll: boolean;
    defaultCardbackId: string;
    setDefaultCardbackId: (id: string) => void;
}

function say(message: string): void {
    const toastId = useToastStore.getState().addToast({ type: "success", message, dismissible: false });
    setTimeout(() => useToastStore.getState().removeToast(toastId), 2000);
}

const cardsText = (count: number) => `${count} card${count === 1 ? "" : "s"}`;

async function lookupCardbackBleed(cardbackId: string): Promise<boolean> {
    const builtin = KNOWN_BUILTIN_CARDBACKS.find(b => b.id === cardbackId);
    if (builtin) return builtin.hasBuiltInBleed ?? false;
    const record = await db.cardbacks.get(cardbackId);
    return record?.hasBuiltInBleed ?? true;
}

export function useCardbackManagement({
    modalCard,
    selectedFace,
    applyToAll,
    defaultCardbackId,
    setDefaultCardbackId,
}: UseCardbackManagementProps) {
    const [showCardbackLibrary, setShowCardbackLibrary] = useState(false);
    const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
    const [pendingDeleteName, setPendingDeleteName] = useState<string>("");
    const [dontShowAgain, setDontShowAgain] = useState(false);

    const handleSelectCardback = useCallback(
        (cardbackId: string, cardbackName: string) => {
            if (!modalCard) return;

            // Takes part in the order of choices: never written over a later one, nor overwritten by an earlier one
            const backOf = (uuid: string) => faceKey(uuid, "back");
            const choice = newChoice([backOf(modalCard.uuid)]);
            const selectedCards = useSelectionStore.getState().selectedCards;
            const isMultiSelect =
                selectedCards.size > 1 && selectedCards.has(modalCard.uuid);
            if (isMultiSelect) choice.claim(Array.from(selectedCards, backOf));

            // Not awaited, so that the interface reacts at once
            (async () => {
                const hasBleed = await lookupCardbackBleed(cardbackId);
                let frontCardUuids: string[];
                if (isMultiSelect) {
                    const selectedUuids = Array.from(selectedCards);
                    const cardsToUpdate = await db.cards.bulkGet(selectedUuids);
                    frontCardUuids = cardsToUpdate
                        .filter((c): c is CardOption => c !== undefined && !c.linkedFrontId)
                        .map((c) => c.uuid);
                } else if (applyToAll) {
                    const allFrontCards = await db.cards
                        .where("name").equals(modalCard.name)
                        .filter((c) => !c.linkedFrontId && c.projectId === modalCard.projectId)
                        .toArray();
                    frontCardUuids = allFrontCards.map((c) => c.uuid);
                    choice.claim(frontCardUuids.map(backOf));
                } else {
                    frontCardUuids = [modalCard.uuid];
                }
                const changed = await undoableChangeCardback(
                    frontCardUuids,
                    cardbackId,
                    cardbackName,
                    hasBleed,
                    { stillWanted: (uuid) => choice.stands(backOf(uuid)) },
                );
                if (applyToAll || isMultiSelect) say(`Card back applied to ${cardsText(changed)}`);
                if (modalCard?.uuid) {
                    useSelectionStore
                        .getState()
                        .setFlipped([modalCard.uuid], selectedFace === "back");
                }
            })();
        },
        [modalCard, applyToAll, selectedFace]
    );

    const handleSetAsDefaultCardback = useCallback(
        async (cardbackId: string, cardbackName: string) => {
            const oldDefaultCardbackId = defaultCardbackId;
            setDefaultCardbackId(cardbackId);
            const hasBleed = await lookupCardbackBleed(cardbackId);
            // The default card back is per project
            const inThisProject = (c: CardOption) => c.projectId === modalCard?.projectId;
            const frontCardsWithoutBacks = await db.cards
                .filter((c) => inThisProject(c) && !c.linkedFrontId && !c.linkedBackId)
                .toArray();
            for (const frontCard of frontCardsWithoutBacks) {
                await createLinkedBackCard(frontCard.uuid, cardbackId, cardbackName, {
                    hasBuiltInBleed: hasBleed,
                    usesDefaultCardback: true,
                });
            }
            let changed = frontCardsWithoutBacks.length;
            if (oldDefaultCardbackId !== cardbackId) {
                const follows = (back: CardOption) => followsDefaultCardback(back, oldDefaultCardbackId);
                const linkedBackCardsUsingDefault = await db.cards
                    .filter((c) => inThisProject(c) && !!c.linkedFrontId && follows(c))
                    .toArray();
                for (const backCard of linkedBackCardsUsingDefault) {
                    const written = await changeCardArtwork(
                        backCard.imageId,
                        cardbackId,
                        backCard,
                        false,
                        cardbackName,
                        undefined,
                        { usesDefaultCardback: true },
                        hasBleed,
                        undefined,
                        undefined,
                        // Checked again at write time: the back may have been given another picture since it was read
                        follows,
                    );
                    changed += written.length;
                }
            }
            // The back on screen had been chosen for its card alone; as the default, it follows it like the others
            const shown = modalCard?.linkedBackId ? await db.cards.get(modalCard.linkedBackId) : undefined;
            if (shown?.imageId === cardbackId && !shown.usesDefaultCardback) await db.cards.update(shown.uuid, { usesDefaultCardback: true });
            say(`Default cardback set. ${cardsText(changed)} changed`);
        },
        [defaultCardbackId, setDefaultCardbackId, modalCard?.projectId, modalCard?.linkedBackId]
    );

    const handleRequestDelete = useCallback(
        (cardbackId: string, cardbackName: string) => {
            setPendingDeleteId(cardbackId);
            setPendingDeleteName(cardbackName);
        },
        []
    );

    const handleExecuteDelete = useCallback(
        async (cardbackId: string) => {
            const isBuiltin = KNOWN_BUILTIN_CARDBACKS.some(b => b.id === cardbackId);
            if (isBuiltin) return;

            const isDeletingDefault = cardbackId === defaultCardbackId;
            const allCardbacks = await getAllCardbacks();
            const fallbackDefault =
                allCardbacks.find(
                    (cb) => cb.id !== cardbackId && cb.source === "builtin",
                ) || allCardbacks.find((cb) => cb.id !== cardbackId);
            if (isDeletingDefault && fallbackDefault) {
                await handleSetAsDefaultCardback(
                    fallbackDefault.id,
                    fallbackDefault.name,
                );
            }
            const newCardback = isDeletingDefault
                ? fallbackDefault
                : allCardbacks.find((cb) => cb.id === defaultCardbackId);
            if (newCardback) {
                await db.cards
                    .filter(
                        (card) =>
                            card.imageId === cardbackId && card.linkedFrontId !== undefined,
                    )
                    .modify({
                        imageId: newCardback.id,
                        name: newCardback.name,
                        usesDefaultCardback: true,
                        needsEnrichment: false,
                        hasBuiltInBleed: newCardback.hasBuiltInBleed,
                    });
            }
            await db.cardbacks.delete(cardbackId);
        },
        [defaultCardbackId, handleSetAsDefaultCardback]
    );

    const confirmDelete = useCallback(async () => {
        if (!pendingDeleteId) return;
        if (dontShowAgain) {
            localStorage.setItem("cardback-delete-confirm-disabled", "true");
        }
        await handleExecuteDelete(pendingDeleteId);
        setPendingDeleteId(null);
        setDontShowAgain(false);
    }, [pendingDeleteId, dontShowAgain, handleExecuteDelete]);

    const cancelDelete = useCallback(() => {
        setPendingDeleteId(null);
        setDontShowAgain(false);
    }, []);

    return {
        showCardbackLibrary,
        setShowCardbackLibrary,
        pendingDeleteId,
        pendingDeleteName,
        dontShowAgain,
        setDontShowAgain,
        handleSelectCardback,
        handleSetAsDefaultCardback,
        handleRequestDelete,
        handleExecuteDelete,
        confirmDelete,
        cancelDelete,
    };
}
