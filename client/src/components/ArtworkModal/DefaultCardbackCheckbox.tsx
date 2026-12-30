import { Checkbox } from "flowbite-react";
import { db } from "@/db";
import { useSelectionStore } from "@/store/selection";
import { undoableChangeCardback } from "@/helpers/undoableActions";
import { faceKey, newChoice } from "./choiceOrder";
import type { CardOption } from "../../../../shared/types";
import { getAllCardbacks } from "@/helpers/cardbackLibrary";
import { followsDefaultCardback } from "@/helpers/defaultCardback";
import { useLiveQuery } from "dexie-react-hooks";

export interface DefaultCardbackCheckboxProps {
    linkedBackCard: CardOption;
    modalCard: CardOption | null;
    defaultCardbackId: string;
}

/** Unchecking keeps the current back: the card only stops following the default one. */
export function DefaultCardbackCheckbox({
    linkedBackCard,
    modalCard,
    defaultCardbackId,
}: DefaultCardbackCheckboxProps) {
    const cardbackOptions = useLiveQuery(() => getAllCardbacks(), []);

    const handleChange = async (checked: boolean) => {
        const selectedCards = useSelectionStore.getState().selectedCards;
        const isMultiSelect = selectedCards.size > 1 && modalCard && selectedCards.has(modalCard.uuid);

        if (checked) {
            if (!cardbackOptions) return;
            const defaultCb = cardbackOptions.find(cb => cb.id === defaultCardbackId);
            if (!defaultCb) return;
            const choice = newChoice(
                isMultiSelect ? Array.from(selectedCards, uuid => faceKey(uuid, "back")) : modalCard ? [faceKey(modalCard.uuid, "back")] : [],
            );

            let frontCardUuids: string[];
            if (isMultiSelect) {
                const selectedUuids = Array.from(selectedCards);
                const cardsToUpdate = await db.cards.bulkGet(selectedUuids);
                frontCardUuids = cardsToUpdate
                    .filter((c): c is CardOption => c !== undefined && !c.linkedFrontId)
                    .map(c => c.uuid);
            } else if (modalCard) {
                frontCardUuids = [modalCard.uuid];
            } else {
                return;
            }

            await undoableChangeCardback(
                frontCardUuids,
                defaultCardbackId,
                defaultCb.name,
                defaultCb.hasBuiltInBleed ?? false,
                { usesDefault: true, stillWanted: (uuid) => choice.stands(faceKey(uuid, "back")) },
            );

            if (modalCard?.uuid) {
                useSelectionStore.getState().setFlipped([modalCard.uuid], true);
            }
        } else {
            if (isMultiSelect) {
                const selectedUuids = Array.from(selectedCards);
                const cards = await db.cards.bulkGet(selectedUuids);
                const backCardUuids = cards
                    .filter((c): c is CardOption => c !== undefined && !c.linkedFrontId && c.linkedBackId !== undefined)
                    .map(c => c.linkedBackId!);

                if (backCardUuids.length > 0) {
                    await db.cards.bulkUpdate(
                        backCardUuids.map(uuid => ({
                            key: uuid,
                            changes: { usesDefaultCardback: false },
                        }))
                    );
                }
            } else {
                await db.cards.update(linkedBackCard.uuid, { usesDefaultCardback: false });
            }
        }
    };

    return (
        <label htmlFor="use-default-cardback" className="flex items-center gap-2 cursor-pointer">
            <Checkbox
                id="use-default-cardback"
                checked={followsDefaultCardback(linkedBackCard, defaultCardbackId)}
                onChange={(e) => handleChange(e.target.checked)}
                className="size-5"
            />
            <span className="text-base dark:text-white">
                Use default cardback (follows when default changes)
            </span>
        </label>
    );
}
