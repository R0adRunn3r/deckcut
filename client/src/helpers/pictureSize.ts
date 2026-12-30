/** Adds the source picture's pixel size to image records that lack it. */
import { db } from "@/db";
import { readImageSize } from "./pdf/imageSize";

export interface SourceSize {
    sourceWidth: number;
    sourceHeight: number;
}

/** A stored size of 0 x 0 means that it was looked for and not found. */
export function sizeNotLookedFor(image: { sourceWidth?: number; sourceHeight?: number } | undefined): boolean {
    return !!image && image.sourceWidth === undefined && image.sourceHeight === undefined;
}

/**
 * Reads the size from the original file's header, without decoding it, and stores it on the record.
 * Null, stored as 0 x 0, when the original is not stored or its format is unknown; preparing the
 * picture overwrites that with the real size.
 */
export async function backfillSourceSize(imageId: string): Promise<SourceSize | null> {
    const image = await db.images.get(imageId);
    if (image?.sourceWidth && image.sourceHeight) return { sourceWidth: image.sourceWidth, sourceHeight: image.sourceHeight };
    if (image && !sizeNotLookedFor(image)) return null;
    let blob = image?.originalBlob;
    // Card backs keep their original in their own table
    if (!blob && imageId.startsWith("cardback_")) blob = (await db.cardbacks.get(imageId))?.originalBlob;
    const size = blob ? await readImageSize(blob).catch(() => null) : null;
    if (!size || !(size.width > 0) || !(size.height > 0)) {
        if (image) await db.images.update(imageId, { sourceWidth: 0, sourceHeight: 0 }).catch(() => undefined);
        return null;
    }
    const found = { sourceWidth: size.width, sourceHeight: size.height };
    if (image) await db.images.update(imageId, found).catch(() => undefined);
    return found;
}
