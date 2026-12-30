/**
 * Built-in bleed detected from a picture's shape depends on the card size, so it is detected again when the size changes.
 * The result is stored in the card's `hasBuiltInBleed`; `autoBleed` marks it as detected rather than declared.
 * Cards without `autoBleed` are never rewritten, so opening a project changes nothing in it.
 */
import type { CardOption } from "../../../shared/types";
import { db } from "@/db";
import { useSettingsStore } from "@/store/settings";
import { classifyPicture } from "./cardDimensions";
import { isAutomaticBleed, withBleedAmountMm, type PictureGeometrySettings, type PreparedPictureRecord } from "./imageSpecs";

export interface AutomaticBleedUpdate {
    uuid: string;
    changes: Pick<CardOption, "hasBuiltInBleed">;
}

/**
 * The changes that bring automatic cards in line with this card size.
 * Cards whose picture size is unknown are skipped: the bleed worker detects them when it prepares the picture.
 */
export function automaticBleedUpdates(
    cards: readonly CardOption[],
    pictureFor: (imageId: string) => PreparedPictureRecord | undefined,
    settings: Pick<PictureGeometrySettings, "withBleedSourceAmount" | "cardWidthMm" | "cardHeightMm">,
): AutomaticBleedUpdate[] {
    const updates: AutomaticBleedUpdate[] = [];
    const card = { widthMm: settings.cardWidthMm, heightMm: settings.cardHeightMm };
    for (const c of cards) {
        if (!c.imageId || !isAutomaticBleed(c)) continue;
        const picture = pictureFor(c.imageId);
        const width = picture?.sourceWidth, height = picture?.sourceHeight;
        if (!width || !height) continue;
        const reading = classifyPicture(width, height, card, undefined, withBleedAmountMm(c, settings)).hasBuiltInBleed;
        if (c.hasBuiltInBleed !== reading) updates.push({ uuid: c.uuid, changes: { hasBuiltInBleed: reading } });
    }
    return updates;
}

/**
 * Stores the bleed detected while a picture was prepared.
 * - Automatic card: on every automatic card of the project that shows the picture.
 * - Card without a flag: on that card only.
 * - Card with a declared flag: nothing is written.
 * The upload library keeps only the first value detected for a picture.
 */
export async function keepAutomaticReading(card: CardOption, reading: boolean | undefined): Promise<void> {
    if (reading === undefined) return;
    const automatic = isAutomaticBleed(card);
    if (!automatic && card.hasBuiltInBleed !== undefined) return;
    try {
        if (automatic) {
            const sharing = card.imageId
                ? (await db.cards.where("imageId").equals(card.imageId).toArray()).filter((c) => c.projectId === card.projectId && isAutomaticBleed(c))
                : [];
            const targets = sharing.some((c) => c.uuid === card.uuid) ? sharing : [card, ...sharing];
            const stale = targets.filter((c) => c.hasBuiltInBleed !== reading);
            if (stale.length > 0) await db.cards.bulkUpdate(stale.map((c) => ({ key: c.uuid, changes: { hasBuiltInBleed: reading } })));
        } else {
            await db.cards.update(card.uuid, { hasBuiltInBleed: reading });
        }
        if (card.imageId && card.isUserUpload) {
            const userImage = await db.user_images.get(card.imageId);
            if (userImage && userImage.hasBuiltInBleed === undefined) {
                await db.user_images.update(card.imageId, { hasBuiltInBleed: reading });
            }
        }
    } catch (err) {
        console.warn("[automaticBleed] The reading could not be kept:", err);
    }
}

export async function projectCardsWithPictures(projectId: string | null | undefined): Promise<CardOption[]> {
    if (!projectId) return [];
    return (await db.cards.where("projectId").equals(projectId).toArray()).filter((c) => !!c.imageId);
}

/** Detects the bleed of the automatic cards again for the current card size; returns how many cards were written. */
export async function rereadAutomaticBleed(cards: readonly CardOption[]): Promise<number> {
    const automatic = cards.filter((c) => !!c.imageId && isAutomaticBleed(c));
    if (automatic.length === 0) return 0;
    const state = useSettingsStore.getState();
    const ids = [...new Set(automatic.map((c) => c.imageId!))];
    const pictures = new Map<string, PreparedPictureRecord>();
    (await db.images.bulkGet(ids)).forEach((record, i) => {
        if (record) pictures.set(ids[i], { sourceWidth: record.sourceWidth, sourceHeight: record.sourceHeight });
    });
    const updates = automaticBleedUpdates(automatic, (id) => pictures.get(id), state);
    if (updates.length === 0) return 0;
    await db.cards.bulkUpdate(updates.map((u) => ({ key: u.uuid, changes: u.changes })));
    return updates.length;
}
