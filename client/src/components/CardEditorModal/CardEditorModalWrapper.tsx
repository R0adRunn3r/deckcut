import { useCallback } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CardEditorModal } from './CardEditorModal';
import { useCardEditorModalStore } from '@/store';
import { useProjectStore } from '@/store/projectStore';
import { useSettingsStore } from '@/store/settings';
import { db, type Image } from '@/db';
import type { CardOverrides } from '../../../../shared/types';
import { preRenderEffect, queueBulkPreRender } from '@/helpers/effectCache';
import { hasActiveAdjustments } from '@/helpers/adjustmentUtils';

export function CardEditorModalWrapper() {
    const open = useCardEditorModalStore((state) => state.open);
    const storeCard = useCardEditorModalStore((state) => state.card);
    const storeImage = useCardEditorModalStore((state) => state.image);
    const storeBackCard = useCardEditorModalStore((state) => state.backCard);
    const storeBackImage = useCardEditorModalStore((state) => state.backImage);
    const selectedCardUuids = useCardEditorModalStore((state) => state.selectedCardUuids);
    const initialFace = useCardEditorModalStore((state) => state.initialFace);
    const closeModal = useCardEditorModalStore((state) => state.closeModal);

    const globalDpi = useSettingsStore((state) => state.dpi);

    // Live queries: the store's copies are not updated when the overrides change
    const liveCard = useLiveQuery(
        () => storeCard ? db.cards.get(storeCard.uuid) : undefined,
        [storeCard?.uuid]
    );

    const liveImage = useLiveQuery(
        () => liveCard?.imageId ? db.images.get(liveCard.imageId) : undefined,
        [liveCard?.imageId]
    );

    const liveBackCard = useLiveQuery(
        () => storeBackCard ? db.cards.get(storeBackCard.uuid) : undefined,
        [storeBackCard?.uuid]
    );

    const liveBackImage = useLiveQuery(
        async () => {
            if (!liveBackCard?.imageId) return undefined;
            const image = await db.images.get(liveBackCard.imageId);
            if (image) return image;
            // Default cardbacks have a table of their own
            const cardback = await db.cardbacks.get(liveBackCard.imageId);
            if (cardback) {
                // A cardback has no undarkened version: its prepared blobs serve as the base
                return {
                    id: cardback.id,
                    displayBlob: cardback.displayBlob,
                    exportBlob: cardback.exportBlob,
                    baseDisplayBlob: cardback.displayBlob,
                    baseExportBlob: cardback.exportBlob,
                    displayDpi: 300,
                    exportDpi: globalDpi,
                } as Image;
            }
            return undefined;
        },
        [liveBackCard?.imageId]
    );

    const card = liveCard ?? storeCard;
    const image = liveImage ?? storeImage;
    const backCard = liveBackCard ?? storeBackCard;
    const backImage = liveBackImage ?? storeBackImage;

    const isMultiSelect = selectedCardUuids.length > 1;

    const handleApply = useCallback(async (
        cardUuid: string,
        overrides: CardOverrides | undefined,
        _customBlob?: Blob
    ) => {
        await db.cards.update(cardUuid, { overrides });

        // Rendered ahead for the export cache, not awaited
        if (overrides && hasActiveAdjustments(overrides)) {
            const cardRecord = await db.cards.get(cardUuid);
            const imageRecord = cardRecord?.imageId ? await db.images.get(cardRecord.imageId) : undefined;
            if (cardRecord && imageRecord?.exportBlob) {
                preRenderEffect(cardRecord, imageRecord.exportBlob).catch(console.error);
            }
        }
    }, []);

    const handleApplyToAll = useCallback(async (overrides: CardOverrides | undefined) => {
        const projectId = useProjectStore.getState().currentProjectId;
        if (!projectId) return;

        // One transaction: separate writes would each trigger a re-render
        const allCards = await db.transaction('rw', db.cards, async () => {
            const cards = await db.cards.where('projectId').equals(projectId).toArray();
            await db.cards.bulkPut(cards.map(c => ({ ...c, overrides })));
            return cards;
        });

        if (overrides && hasActiveAdjustments(overrides)) {
            setTimeout(async () => {
                const imageIds = [...new Set(allCards.map(c => c.imageId).filter(Boolean))] as string[];
                const images = await db.images.bulkGet(imageIds);
                const imageMap = new Map(images.filter(Boolean).map(img => [img!.id, img!]));

                const tasks = allCards
                    .filter(c => c.imageId && imageMap.get(c.imageId)?.exportBlob)
                    .map(c => ({
                        card: { ...c, overrides },
                        exportBlob: imageMap.get(c.imageId!)!.exportBlob!,
                    }));
                queueBulkPreRender(tasks);
            }, 0);
        }
    }, []);

    const handleApplyToSelected = useCallback(async (uuids: string[], overrides: CardOverrides | undefined) => {
        const selectedCards = await db.transaction('rw', db.cards, async () => {
            const cards = await db.cards.where('uuid').anyOf(uuids).toArray();
            await db.cards.bulkPut(cards.map(c => ({ ...c, overrides })));
            return cards;
        });

        if (overrides && hasActiveAdjustments(overrides)) {
            setTimeout(async () => {
                const imageIds = [...new Set(selectedCards.map(c => c.imageId).filter(Boolean))] as string[];
                const images = await db.images.bulkGet(imageIds);
                const imageMap = new Map(images.filter(Boolean).map(img => [img!.id, img!]));

                const tasks = selectedCards
                    .filter(c => c.imageId && imageMap.get(c.imageId)?.exportBlob)
                    .map(c => ({
                        card: { ...c, overrides },
                        exportBlob: imageMap.get(c.imageId!)!.exportBlob!,
                    }));
                queueBulkPreRender(tasks);
            }, 0);
        }
    }, []);

    if (!card) return null;

    return (
        <CardEditorModal
            key={`${card.uuid}-${initialFace}`}  // the modal reads both on mount only
            isOpen={open}
            onClose={closeModal}
            card={card}
            image={image}
            backCard={backCard}
            backImage={backImage ?? undefined}
            initialFace={initialFace}
            onApply={handleApply}
            onApplyToAll={handleApplyToAll}
            onApplyToSelected={handleApplyToSelected}
            selectedCardUuids={selectedCardUuids}
            selectedCount={isMultiSelect ? selectedCardUuids.length : undefined}
        />
    );
}
