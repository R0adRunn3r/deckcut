import { generateUUID } from "./uuid";

import { db, type Image } from "@/db";
import { ImageSource, type BleedFill, type CardOption } from "../../../shared/types";
import { isBleedFill, normaliseHexColor } from "./bleedFill";
import {
    deleteCard,
    duplicateCard,
    addCards,
    addImageRefs,
    changeCardArtwork,
    dropImageRefs,
    imageUsesOf,
    rebalanceCardOrders,
    createLinkedBackCard,
    createLinkedBackCardsBulk,
} from "./dbUtils";
import { useUndoRedoStore } from "@/store/undoRedo";
import { useProjectStore } from "@/store/projectStore";
import { PROJECT_SETTINGS_DEFAULTS } from "@/store/settings";
import { defaultCardBack } from "./defaultCardback";

interface RemovedCards {
    cards: CardOption[];
    /** The images they showed: those nothing else uses are deleted with them */
    images: Map<string, Image>;
}

/** Deletes cards, each front with its back. Fronts that stay lose the link to a deleted back. */
async function removeCards(uuids: readonly string[]): Promise<RemovedCards> {
    return db.transaction("rw", db.cards, db.images, db.cardbacks, async () => {
        const asked = (await db.cards.bulkGet([...uuids])).filter((c): c is CardOption => !!c);
        const backs = (await db.cards.bulkGet(asked.flatMap(c => c.linkedBackId ?? []))).filter((c): c is CardOption => !!c);
        const byUuid = new Map([...asked, ...backs].map(c => [c.uuid, c]));
        const cards = [...byUuid.values()];
        for (const { linkedFrontId } of cards) {
            if (linkedFrontId && !byUuid.has(linkedFrontId)) await db.cards.update(linkedFrontId, { linkedBackId: undefined });
        }

        const uses = imageUsesOf(cards);
        const images = (await db.images.bulkGet([...uses.keys()])).filter((image): image is Image => !!image);
        await db.cards.bulkDelete([...byUuid.keys()]);
        await dropImageRefs(uses);
        return { cards, images: new Map(images.map(image => [image.id, image])) };
    });
}

async function restoreCards({ cards, images }: RemovedCards): Promise<void> {
    await db.transaction("rw", db.cards, db.images, db.cardbacks, async () => {
        await db.cards.bulkAdd(cards);
        const restored = new Set(cards.map(c => c.uuid));
        for (const { uuid, linkedFrontId } of cards) {
            if (linkedFrontId && !restored.has(linkedFrontId)) await db.cards.update(linkedFrontId, { linkedBackId: uuid });
        }
        await addImageRefs(imageUsesOf(cards), images);
    });
}

export async function undoableDeleteCard(uuid: string): Promise<void> {
    await undoableDeleteCardsBatch([uuid]);
}

/** One undo step for all the cards. */
export async function undoableDeleteCardsBatch(uuids: string[]): Promise<void> {
    if (uuids.length === 0) return;

    const validCards = (await db.cards.bulkGet(uuids)).filter((c): c is CardOption => !!c);
    if (validCards.length === 0) return;

    let removed = await removeCards(uuids);

    useUndoRedoStore.getState().pushAction({
        type: validCards.length === 1 ? "DELETE_CARD" : "DELETE_CARDS_BATCH",
        description: validCards.length === 1
            ? `Delete "${validCards[0].name}"`
            : `Delete ${validCards.length} cards`,
        undo: () => restoreCards(removed),
        redo: async () => { removed = await removeCards(uuids); },
    });
}

/** Returns the new card's uuid. */
export async function undoableDuplicateCard(uuid: string): Promise<string | undefined> {
    const originalCard = await db.cards.get(uuid);
    if (!originalCard) return undefined;

    // duplicateCard does not return the new card: it is found by comparing uuids
    const cardsBefore = await db.cards.toArray();
    const uuidsBefore = new Set(cardsBefore.map((c) => c.uuid));

    await duplicateCard(uuid);

    const cardsAfter = await db.cards.toArray();
    const newCard = cardsAfter.find((c) => !uuidsBefore.has(c.uuid) && !c.linkedFrontId);

    if (!newCard) {
        console.warn("[undoableDuplicateCard] Could not find new card after duplication");
        return undefined;
    }

    useUndoRedoStore.getState().pushAction({
        type: "DUPLICATE_CARD",
        description: `Duplicate "${originalCard.name}"`,
        undo: async () => {
            await deleteCard(newCard.uuid);
        },
        redo: async () => {
            const before = new Set((await db.cards.toArray()).map((c) => c.uuid));
            await duplicateCard(uuid);
            newCard.uuid = (await db.cards.toArray()).find((c) => !before.has(c.uuid) && !c.linkedFrontId)?.uuid ?? newCard.uuid;
        },
    });

    return newCard.uuid;
}

/** One undo step for all the cards. Returns the uuids of the new cards, backs included. */
export async function undoableDuplicateCardsBatch(uuids: string[]): Promise<string[]> {
    if (uuids.length === 0) return [];

    let newUuidsResult: string[] = [];

    await db.transaction("rw", db.cards, db.images, db.cardbacks, async () => {
        const validUuids = new Set(uuids);
        const projectIds = new Set((await db.cards.bulkGet(uuids)).map(c => c?.projectId));
        const allCards = await db.cards.orderBy("order").filter(c => projectIds.has(c.projectId)).toArray();

        const cardsToDuplicate = allCards.filter(c => validUuids.has(c.uuid));

        if (cardsToDuplicate.length === 0) return;

        const imageRefIncrements = new Map<string, number>();
        const insertions: Map<string, CardOption[]> = new Map();

        for (const original of cardsToDuplicate) {
            const newFrontUuid = generateUUID();
            let newBackUuid: string | undefined;
            let newBackCard: CardOption | undefined;

            if (original.linkedBackId) {
                const backCard = await db.cards.get(original.linkedBackId);
                if (backCard) {
                    newBackUuid = generateUUID();
                    newBackCard = {
                        ...backCard,
                        uuid: newBackUuid,
                        order: 0, // Set below
                        linkedFrontId: newFrontUuid,
                        linkedBackId: undefined,
                    };

                    if (backCard.imageId && backCard.source !== ImageSource.Cardback) {
                        imageRefIncrements.set(backCard.imageId, (imageRefIncrements.get(backCard.imageId) || 0) + 1);
                    }
                }
            }

            const newFrontCard: CardOption = {
                ...original,
                uuid: newFrontUuid,
                order: 0, // Set below
                linkedBackId: newBackUuid,
                linkedFrontId: undefined,
            };

            if (original.imageId && original.source !== ImageSource.Cardback) {
                imageRefIncrements.set(original.imageId, (imageRefIncrements.get(original.imageId) || 0) + 1);
            }

            const list = insertions.get(original.uuid) || [];
            list.push(newFrontCard);
            if (newBackCard) list.push(newBackCard);
            insertions.set(original.uuid, list);
        }

        const combinedList: CardOption[] = [];
        const newUuidsGenerated: string[] = [];

        for (const card of allCards) {
            combinedList.push(card);
            const toInsert = insertions.get(card.uuid);
            if (toInsert) {
                combinedList.push(...toInsert);
                toInsert.forEach(c => newUuidsGenerated.push(c.uuid));
            }
        }

        newUuidsResult = newUuidsGenerated;

        // A front and its back have the same order
        const cardMap = new Map(combinedList.map(c => [c.uuid, c]));
        const fronts = combinedList.filter(c => !c.linkedFrontId);
        const allUpdates: CardOption[] = [];

        fronts.forEach((front, index) => {
            const newOrder = (index + 1) * 10;
            allUpdates.push({ ...front, order: newOrder });

            if (front.linkedBackId) {
                const back = cardMap.get(front.linkedBackId);
                if (back) {
                    allUpdates.push({ ...back, order: newOrder });
                }
            }
        });

        await db.cards.bulkPut(allUpdates);

        await addImageRefs(imageRefIncrements);
    });

    if (newUuidsResult.length === 0) return [];

    const originalCount = uuids.length;
    const description = originalCount === 1
        ? "Duplicate 1 card"
        : `Duplicate ${originalCount} cards`;
    const uuidsOfNewCards = [...newUuidsResult];
    const sourceUuids = [...uuids];

    useUndoRedoStore.getState().pushAction({
        type: "DUPLICATE_CARDS_BATCH",
        description,
        undo: async () => {
            await db.transaction("rw", db.cards, db.images, db.cardbacks, async () => {
                await removeCards(uuidsOfNewCards);
                await rebalanceCardOrders(useProjectStore.getState().currentProjectId ?? undefined);
            });
        },
        redo: async () => {
            uuidsOfNewCards.splice(0, uuidsOfNewCards.length, ...(await undoableDuplicateCardsBatch(sourceUuids)));
        },
    });

    return newUuidsResult;
}

/**
 * One undo step for all the cards of an import, which arrive in parts: pass it to each
 * undoableAddCards call. If the user does something else meanwhile, the later cards start a new
 * step, so that undo keeps the order in which things were done.
 */
export interface ImportStep {
    /** Id of the action in the history that has the cards so far */
    action?: string;
    parts: AddedPart[];
}

interface AddedPart {
    uuids: readonly string[];
    /** Description of the step when it has only this part */
    description: string;
    undo: () => Promise<void>;
    redo: () => Promise<void>;
}

export const newImportStep = (): ImportStep => ({ parts: [] });

const describeAdded = (parts: readonly AddedPart[]) => (parts.length === 1
    ? parts[0].description
    : `Add ${parts.reduce((sum, { uuids }) => sum + uuids.length, 0)} cards`);

function recordAdded(part: AddedPart, step?: ImportStep): void {
    const { pushAction, growLastAction } = useUndoRedoStore.getState();
    if (step?.action && growLastAction(step.action, describeAdded([...step.parts, part]))) {
        step.parts.push(part);
        return;
    }
    const parts = [part];
    const action = pushAction({
        type: "ADD_CARDS",
        description: part.description,
        undo: async () => { for (const one of [...parts].reverse()) await one.undo(); },
        redo: async () => { for (const one of parts) await one.redo(); },
    });
    if (step) {
        step.action = action;
        step.parts = parts;
    }
}

/** Removes cards an import has just added, from the page and from its undo step. */
export async function takeBackAdded(uuids: readonly string[], step: ImportStep): Promise<void> {
    for (const part of step.parts.filter((one) => one.uuids.some((uuid) => uuids.includes(uuid)))) {
        await part.undo();
        step.parts.splice(step.parts.indexOf(part), 1);
    }
    if (step.action) useUndoRedoStore.getState().shrinkAction(step.action, step.parts.length > 0 ? describeAdded(step.parts) : null);
    if (step.parts.length === 0) step.action = undefined;
}

/**
 * Adds cards, each front with the project's default card back.
 * @param options.startOrder order of the first card; the others follow in sequence
 * @param options.step undo step of the import the cards belong to
 */
export async function undoableAddCards(
    cardsData: Array<Omit<CardOption, "uuid" | "order"> & { order?: number; imageId?: string }>,
    options?: { startOrder?: number; step?: ImportStep }
): Promise<CardOption[]> {
    if (cardsData.length === 0) return [];

    const addedCards = await addCards(cardsData, options);

    if (addedCards.length === 0) return [];

    const addedUuids = addedCards.map((c) => c.uuid);
    const frontCards = addedCards.filter(c => !c.linkedFrontId);
    // An import can still add cards to a project the user has left, which has its own default card back
    const openProjectId = useProjectStore.getState().currentProjectId;
    const leftProjectId = openProjectId ? addedCards.find(c => c.projectId && c.projectId !== openProjectId)?.projectId : undefined;
    const leftSettings = leftProjectId ? { ...PROJECT_SETTINGS_DEFAULTS, ...(await db.projects.get(leftProjectId))?.settings as object } : undefined;
    const defaultBack = await defaultCardBack(leftSettings?.defaultCardbackId);

    await createLinkedBackCardsBulk(
        frontCards.map(frontCard => ({
            frontUuid: frontCard.uuid,
            backImageId: defaultBack.id,
            backName: defaultBack.name,
            options: { hasBuiltInBleed: defaultBack.hasBuiltInBleed, usesDefaultCardback: true },
        }))
    );

    // The undo history belongs to the open project
    if (leftProjectId) return addedCards;

    let removed: RemovedCards | undefined;
    recordAdded({
        uuids: addedUuids,
        description: addedCards.length === 1
            ? `Add "${addedCards[0].name}"`
            : `Add ${addedCards.length} cards`,
        // Backs and pictures can arrive after this step was recorded, so redo restores what undo found
        undo: async () => { removed = await removeCards(addedUuids); },
        redo: async () => { if (removed) await restoreCards(removed); },
    }, options?.step);

    return addedCards;
}

/** Moves a card together with its other side. */
export async function undoableReorderCards(
    cardUuid: string,
    oldOrder: number,
    newOrder: number
): Promise<void> {
    const card = await db.cards.get(cardUuid);
    if (!card) return;

    const uuidsToUpdate = [cardUuid];
    if (card.linkedBackId) uuidsToUpdate.push(card.linkedBackId);
    if (card.linkedFrontId) uuidsToUpdate.push(card.linkedFrontId);

    await db.transaction("rw", db.cards, async () => {
        for (const uuid of uuidsToUpdate) {
            await db.cards.update(uuid, { order: newOrder });
        }
    });

    useUndoRedoStore.getState().pushAction({
        type: "REORDER_CARDS",
        description: "Reorder cards",
        undo: async () => {
            await db.transaction("rw", db.cards, async () => {
                for (const uuid of uuidsToUpdate) {
                    await db.cards.update(uuid, { order: oldOrder });
                }
                await rebalanceCardOrders(useProjectStore.getState().currentProjectId ?? undefined);
            });
        },
        redo: async () => {
            await db.transaction("rw", db.cards, async () => {
                for (const uuid of uuidsToUpdate) {
                    await db.cards.update(uuid, { order: newOrder });
                }
                await rebalanceCardOrders(useProjectStore.getState().currentProjectId ?? undefined);
            });
        },
    });
}

export async function undoableReorderMultipleCards(
    adjustments: { uuid: string; oldOrder: number; newOrder: number }[]
): Promise<void> {
    if (adjustments.length === 0) return;

    // The other side of a card moves with it, also when the caller did not list it
    const inputUuids = adjustments.map(a => a.uuid);
    const cards = await db.cards.bulkGet(inputUuids);

    const adjMap = new Map(adjustments.map(a => [a.uuid, a]));
    const finalAdjustments = [...adjustments];

    const extraUuidsToFetch: string[] = [];
    cards.forEach(card => {
        if (!card) return;
        const partnerId = card.linkedBackId || card.linkedFrontId;
        if (partnerId && !adjMap.has(partnerId)) {
            extraUuidsToFetch.push(partnerId);
        }
    });

    if (extraUuidsToFetch.length > 0) {
        const extraCards = await db.cards.bulkGet(extraUuidsToFetch);
        extraCards.forEach(card => {
            if (!card) return;
            const partnerId = card.linkedFrontId || card.linkedBackId;
            if (partnerId && adjMap.has(partnerId)) {
                const sourceAdj = adjMap.get(partnerId)!;
                finalAdjustments.push({
                    uuid: card.uuid,
                    oldOrder: card.order,
                    newOrder: sourceAdj.newOrder
                });
            }
        });
    }

    await db.transaction("rw", db.cards, async () => {
        for (const adj of finalAdjustments) {
            await db.cards.update(adj.uuid, { order: adj.newOrder });
        }
    });

    useUndoRedoStore.getState().pushAction({
        type: "REORDER_MULTIPLE_CARDS",
        description: `Reorder ${adjustments.length} cards`,
        undo: async () => {
            await db.transaction("rw", db.cards, async () => {
                for (const adj of finalAdjustments) {
                    await db.cards.update(adj.uuid, { order: adj.oldOrder });
                }
            });
            await rebalanceCardOrders(useProjectStore.getState().currentProjectId ?? undefined);
        },
        redo: async () => {
            await db.transaction("rw", db.cards, async () => {
                for (const adj of finalAdjustments) {
                    await db.cards.update(adj.uuid, { order: adj.newOrder });
                }
            });
            await rebalanceCardOrders(useProjectStore.getState().currentProjectId ?? undefined);
        },
    });
}

/** Applies to every card of the project with the same image, because an image has one prepared bleed. */
export async function undoableUpdateCardBleedSettings(
    cardUuids: string[],
    newSettings: {
        hasBuiltInBleed?: boolean;
        bleedMode?: 'generate' | 'existing' | 'none';
        existingBleedMm?: number;
        generateBleedMm?: number;
    }
): Promise<void> {
    if (cardUuids.length === 0) return;

    const selectedCards = await db.cards.where('uuid').anyOf(cardUuids).toArray();
    if (selectedCards.length === 0) return;

    const imageIds = new Set(selectedCards.map(c => c.imageId).filter((id): id is string => !!id));
    const allAffectedCards: CardOption[] = [];
    const projectIds = new Set(selectedCards.map(c => c.projectId));
    for (const imageId of imageIds) {
        const cardsWithImage = await db.cards.where('imageId').equals(imageId).filter(c => projectIds.has(c.projectId)).toArray();
        allAffectedCards.push(...cardsWithImage);
    }

    const oldSettings: Map<string, {
        hasBuiltInBleed?: boolean;
        autoBleed?: boolean;
        bleedMode?: CardOption['bleedMode'];
        existingBleedMm?: number;
        generateBleedMm?: number;
    }> = new Map();
    for (const card of allAffectedCards) {
        oldSettings.set(card.uuid, {
            hasBuiltInBleed: card.hasBuiltInBleed,
            autoBleed: card.autoBleed,
            bleedMode: card.bleedMode,
            existingBleedMm: card.existingBleedMm,
            generateBleedMm: card.generateBleedMm,
        });
    }
    // An automatic card stays automatic while the saved flag matches its reading; the opposite flag is the user's choice
    const markOf = (card: CardOption): boolean | undefined =>
        newSettings.hasBuiltInBleed !== undefined && newSettings.hasBuiltInBleed !== (card.hasBuiltInBleed ?? false) ? false : card.autoBleed;
    const marks = new Map(allAffectedCards.map((card) => [card.uuid, markOf(card)]));

    const cardName = selectedCards.length === 1 ? selectedCards[0]?.name || 'card' : `${selectedCards.length} cards`;
    const allAffectedUuids = allAffectedCards.map(c => c.uuid);

    await db.transaction("rw", db.cards, db.images, db.cardbacks, async () => {
        const changes: Partial<CardOption> = {
            hasBuiltInBleed: newSettings.hasBuiltInBleed,
            bleedMode: newSettings.bleedMode,
            existingBleedMm: newSettings.existingBleedMm,
            generateBleedMm: newSettings.generateBleedMm,
        };

        await db.cards.bulkUpdate(
            allAffectedUuids.map((uuid) => ({
                key: uuid,
                changes: { ...changes, autoBleed: marks.get(uuid) },
            }))
        );

        // Makes the images be prepared again
        for (const imageId of imageIds) {
            const invalidation = {
                generatedBleedMode: undefined,
                generatedHasBuiltInBleed: undefined,
            };
                await db.images.update(imageId, invalidation);
        }
    });

    useUndoRedoStore.getState().pushAction({
        type: "UPDATE_BLEED_SETTINGS",
        description: `Change bleed settings for "${cardName}"`,
        undo: async () => {
            await db.transaction("rw", db.cards, db.images, db.cardbacks, async () => {
                for (const [uuid, settings] of oldSettings) {
                    await db.cards.update(uuid, {
                        hasBuiltInBleed: settings.hasBuiltInBleed,
                        autoBleed: settings.autoBleed,
                        bleedMode: settings.bleedMode,
                        existingBleedMm: settings.existingBleedMm,
                        generateBleedMm: settings.generateBleedMm,
                    });
                }
                for (const imageId of imageIds) {
                    const invalidation = {
                        generatedBleedMode: undefined,
                        generatedHasBuiltInBleed: undefined,
                    };
                    await db.images.update(imageId, invalidation);
                }
            });
        },
        redo: async () => {
            await db.transaction("rw", db.cards, db.images, db.cardbacks, async () => {
                const changes: Partial<CardOption> = {
                    hasBuiltInBleed: newSettings.hasBuiltInBleed,
                    bleedMode: newSettings.bleedMode,
                    existingBleedMm: newSettings.existingBleedMm,
                    generateBleedMm: newSettings.generateBleedMm,
                };

                await db.cards.bulkUpdate(
                    allAffectedUuids.map((uuid) => ({
                        key: uuid,
                        changes: { ...changes, autoBleed: marks.get(uuid) },
                    }))
                );
                for (const imageId of imageIds) {
                    const invalidation = {
                        generatedBleedMode: undefined,
                        generatedHasBuiltInBleed: undefined,
                    };
                    await db.images.update(imageId, invalidation);
                }
            });
        },
    });
}

/** A missing key leaves the card's value; undefined or null makes the card follow the project. */
export interface CardBleedFillChange {
    bleedFill?: BleedFill | null;
    /** "#rrggbb"; any other text counts as null */
    bleedFillColor?: string | null;
}

/** Applies to every card of the project with the same image, because an image has one prepared bleed. */
export async function undoableUpdateCardBleedFill(cardUuids: string[], change: CardBleedFillChange): Promise<void> {
    if (cardUuids.length === 0) return;
    const selectedCards = await db.cards.where('uuid').anyOf(cardUuids).toArray();
    if (selectedCards.length === 0) return;

    const imageIds = new Set(selectedCards.map(c => c.imageId).filter((id): id is string => !!id));
    const affected = new Map<string, CardOption>(selectedCards.map(c => [c.uuid, c]));
    const projectIds = new Set(selectedCards.map(c => c.projectId));
    for (const imageId of imageIds) {
        for (const c of await db.cards.where('imageId').equals(imageId).filter(c => projectIds.has(c.projectId)).toArray()) affected.set(c.uuid, c);
    }

    const next: Partial<Pick<CardOption, "bleedFill" | "bleedFillColor">> = {};
    if ("bleedFill" in change) next.bleedFill = isBleedFill(change.bleedFill) ? change.bleedFill : undefined;
    if ("bleedFillColor" in change) next.bleedFillColor = normaliseHexColor(change.bleedFillColor) ?? undefined;
    if (Object.keys(next).length === 0) return;

    const old = new Map([...affected.values()].map(c => [c.uuid, { bleedFill: c.bleedFill, bleedFillColor: c.bleedFillColor }]));
    const apply = async (changesFor: (uuid: string) => Partial<CardOption>) => {
        await db.cards.bulkUpdate([...affected.keys()].map(uuid => ({ key: uuid, changes: changesFor(uuid) })));
    };

    await apply(() => next);
    const cardName = selectedCards.length === 1 ? selectedCards[0]?.name || 'card' : `${selectedCards.length} cards`;
    useUndoRedoStore.getState().pushAction({
        type: "UPDATE_BLEED_SETTINGS",
        description: `Change bleed fill for "${cardName}"`,
        undo: async () => {
            await apply((uuid) => {
                const o = old.get(uuid)!;
                const back: Partial<CardOption> = {};
                if ("bleedFill" in next) back.bleedFill = o.bleedFill;
                if ("bleedFillColor" in next) back.bleedFillColor = o.bleedFillColor;
                return back;
            });
        },
        redo: async () => {
            await apply(() => next);
        },
    });
}

/** The fields of a back that undo restores: everything about what it shows. */
const BACK_FIELDS = [
    "imageId", "name", "source", "game", "isUserUpload", "hasBuiltInBleed", "autoBleed", "usesDefaultCardback", "lookupError",
    "set", "number", "lang", "ref", "variant", "attributes",
] as const satisfies readonly (keyof CardOption)[];

/**
 * @param options.usesDefault the backs follow the project's default card back when that changes
 * @param options.stillWanted called for each front inside the transaction; false leaves its back as it is
 * @returns how many cards were changed
 */
export async function undoableChangeCardback(
    frontCardUuids: string[],
    newCardbackId: string,
    newCardbackName: string,
    hasBuiltInBleed: boolean = true,
    options: { usesDefault?: boolean; stillWanted?: (frontUuid: string) => boolean } = {}
): Promise<number> {
    if (frontCardUuids.length === 0) return 0;
    const usesDefaultCardback = options.usesDefault ?? false;

    const giveCardback = async (front: CardOption) => {
        const existing = front.linkedBackId ? await db.cards.get(front.linkedBackId) : undefined;
        if (existing) {
            await changeCardArtwork(
                existing.imageId, newCardbackId, existing, false, newCardbackName, undefined,
                { usesDefaultCardback }, hasBuiltInBleed
            );
        } else {
            await createLinkedBackCard(front.uuid, newCardbackId, newCardbackName, { hasBuiltInBleed, usesDefaultCardback });
        }
    };

    // Read in the writing transaction, for undo
    const changed = await db.transaction("rw", db.cards, db.images, db.cardbacks, db.user_images, async () => {
        const fronts = await db.cards.where('uuid').anyOf(frontCardUuids).toArray();
        const before: { front: CardOption; back?: CardOption }[] = [];
        for (const front of fronts) {
            if (options.stillWanted && !options.stillWanted(front.uuid)) continue;
            before.push({ front, back: front.linkedBackId ? await db.cards.get(front.linkedBackId) : undefined });
            await giveCardback(front);
        }
        return before;
    });
    if (changed.length === 0) return 0;

    const uniqueNames = [...new Set(changed.map(({ front }) => front.name))];
    const description = changed.length === 1
        ? `Change cardback for "${changed[0].front.name}"`
        : uniqueNames.length === 1
            ? `Change cardback for ${changed.length} "${uniqueNames[0]}" cards`
            : `Change cardback for ${changed.length} cards`;

    useUndoRedoStore.getState().pushAction({
        type: "CHANGE_CARDBACK",
        description,
        undo: async () => {
            await db.transaction("rw", db.cards, db.images, db.cardbacks, db.user_images, async () => {
                for (const { front, back } of changed) {
                    const now = await db.cards.get(front.uuid);
                    const current = now?.linkedBackId ? await db.cards.get(now.linkedBackId) : undefined;
                    if (!now || !current) continue;
                    if (back) {
                        // changeCardArtwork updates the reference counts, then the fields are restored
                        if (back.imageId) {
                            await changeCardArtwork(current.imageId, back.imageId, current, false, back.name, undefined, undefined, back.hasBuiltInBleed, undefined, back.source);
                        }
                        const asItWas: Partial<CardOption> = Object.fromEntries(BACK_FIELDS.map((field) => [field, back[field]]));
                        await db.cards.update(current.uuid, asItWas);
                    } else {
                        await removeCards([current.uuid]);
                    }
                }
            });
        },
        redo: async () => {
            await db.transaction("rw", db.cards, db.images, db.cardbacks, db.user_images, async () => {
                for (const { front } of changed) {
                    const now = await db.cards.get(front.uuid);
                    if (now) await giveCardback(now);
                }
            });
        },
    });
    return changed.length;
}

/** The fields a choice in the art window writes on a front: not its order, category or overrides. */
const FRONT_FIELDS = [
    "imageId", "name", "source", "game", "isUserUpload", "hasBuiltInBleed", "autoBleed", "lookupError", "awaitsChoice",
    "set", "number", "lang", "ref", "variant", "attributes", "rarity", "colors", "cmc", "type_line", "mana_cost",
    "token_parts", "needs_token", "isToken", "needsEnrichment", "enrichmentRetryCount", "enrichmentNextRetryAt",
] as const satisfies readonly (keyof CardOption)[];

/** A card that waited for the user to choose, before and after the choice. */
export interface ChosenCard {
    before: { front: CardOption; back?: CardOption };
    after: { front: CardOption; back?: CardOption };
    /** The images whose reference count the choice changed, and by how much; `record` is the last one stored */
    pictures: { record: Image; uses: number }[];
}

/**
 * Runs `write`, which applies a choice to a waiting card, and returns what undo needs. Must run
 * inside a transaction over cards, images, cardbacks and user_images.
 * @param pictures ids of the images `write` may put on the card or its back
 */
export async function chooseCard(front: CardOption, pictures: readonly (string | undefined)[], write: () => Promise<void>): Promise<ChosenCard | null> {
    const asStored = async () => {
        const now = await db.cards.get(front.uuid);
        return now && { front: now, back: now.linkedBackId ? await db.cards.get(now.linkedBackId) : undefined };
    };
    const before = await asStored();
    if (!before) return null;
    const ids = [...new Set([...pictures, before.front.imageId, before.back?.imageId].filter((id): id is string => !!id && !id.startsWith("cardback_")))];
    const recordsBefore = await db.images.bulkGet(ids);
    await write();
    const after = await asStored();
    if (!after) return null;
    const recordsAfter = await db.images.bulkGet(ids);
    return {
        before, after,
        pictures: ids.flatMap((_, i) => {
            const [was, is] = [recordsBefore[i], recordsAfter[i]];
            const uses = (is?.refCount ?? 0) - (was?.refCount ?? 0);
            const record = is ?? was;
            return record && uses !== 0 ? [{ record, uses }] : [];
        }),
    };
}

/** Adds or subtracts the recorded uses; an image is deleted at 0 and restored when it is used again. */
async function countPictures(pictures: ChosenCard["pictures"], sign: 1 | -1): Promise<void> {
    const changed = pictures.map(({ record, uses }): [string, number] => [record.id, sign * uses]);
    await addImageRefs(new Map(changed.filter(([, uses]) => uses > 0)), new Map(pictures.map(({ record }) => [record.id, record])));
    await dropImageRefs(new Map(changed.filter(([, uses]) => uses < 0).map(([id, uses]) => [id, -uses])));
}

const fieldsOf = <K extends keyof CardOption>(card: CardOption, fields: readonly K[]) =>
    Object.fromEntries(fields.map((field) => [field, card[field]])) as Pick<CardOption, K>;

/** Whether the card has not been given another picture or identity since `left`. */
function isStill(now: CardOption, left: CardOption): boolean {
    return (["imageId", "name", "set", "number", "ref", "awaitsChoice"] as const).every((field) => now[field] === left[field]);
}

/**
 * Records a choice, for any number of cards, as one undo step. Undo makes the cards wait for a choice
 * again; fronts and backs changed since are left as they are.
 */
export function undoableChooseCard(chosen: readonly ChosenCard[]): void {
    if (chosen.length === 0) return;

    const go = async (from: "before" | "after", to: "before" | "after") => {
        await db.transaction("rw", db.cards, db.images, db.cardbacks, db.user_images, async () => {
            for (const card of chosen) {
                const now = await db.cards.get(card[from].front.uuid);
                if (!now || !isStill(now, card[from].front)) continue;
                const [backBefore, backAfter] = [card[from].back, card[to].back];
                const backNow = now.linkedBackId ? await db.cards.get(now.linkedBackId) : undefined;
                const isBackStill = backBefore ? !!backNow && backNow.uuid === backBefore.uuid && isStill(backNow, backBefore) : !backNow;

                // A back changed since keeps its picture, so that picture's count must not change
                const backIds = new Set([backBefore?.imageId, backAfter?.imageId]);
                const frontIds = new Set([card[from].front.imageId, card[to].front.imageId]);
                const pictures = card.pictures.filter(({ record }) => isBackStill || frontIds.has(record.id) || !backIds.has(record.id));

                await db.cards.update(now.uuid, fieldsOf(card[to].front, FRONT_FIELDS));
                if (isBackStill && backAfter && backNow) await db.cards.update(backNow.uuid, fieldsOf(backAfter, BACK_FIELDS));
                else if (isBackStill && backAfter) {
                    await db.cards.add({ ...backAfter, order: now.order });
                    await db.cards.update(now.uuid, { linkedBackId: backAfter.uuid });
                } else if (isBackStill && backNow) {
                    await db.cards.delete(backNow.uuid);
                    await db.cards.update(now.uuid, { linkedBackId: undefined });
                }
                await countPictures(pictures, to === "after" ? 1 : -1);
            }
        });
    };

    const [{ after }] = chosen;
    useUndoRedoStore.getState().pushAction({
        type: "CHANGE_ARTWORK",
        description: chosen.length === 1 ? `Choose “${after.front.name}”` : `Choose “${after.front.name}” for ${chosen.length} cards`,
        undo: () => go("after", "before"),
        redo: () => go("before", "after"),
    });
}
