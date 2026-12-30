import type { CardOption } from "../../../shared/types";
import { cardPictureShape, isAutomaticBleed, isBuiltInBackId, type PictureGeometrySettings, type PreparedPictureRecord } from "./imageSpecs";

export { isBuiltInBackId };

export interface OtherShapeCount {
    /** Distinct pictures */
    pictures: number;
    /** Cards that show one of them */
    cards: number;
    /** In the order first met */
    imageIds: string[];
}

/** Pictures whose shape is not the card's. Pictures of unknown size and built-in card backs are not counted. */
export function countOtherShapePictures(
    cards: readonly CardOption[],
    imageFor: (imageId: string) => PreparedPictureRecord | undefined,
    settings: PictureGeometrySettings,
): OtherShapeCount {
    const verdict = new Map<string, boolean>();
    let count = 0;
    for (const card of cards) {
        const id = card.imageId;
        if (!id || isBuiltInBackId(id)) continue;
        // Two cards can declare the bleed of the same picture differently
        const key = `${id}|${isAutomaticBleed(card) ? "auto" : card.hasBuiltInBleed}|${card.existingBleedMm ?? ""}`;
        let other = verdict.get(key);
        if (other === undefined) {
            other = cardPictureShape(card, settings, imageFor(id)).shape === "other";
            verdict.set(key, other);
        }
        if (other) count++;
    }
    const imageIds = [...new Set([...verdict].filter(([, other]) => other).map(([key]) => key.slice(0, key.indexOf("|"))))];
    return { pictures: imageIds.length, cards: count, imageIds };
}
