/**
 * After a change of card size, bleed or fit, the preview shows the old prepared pictures until each
 * is prepared again. These are drawn centred and in proportion instead of stretched to the new box.
 */

/**
 * Maximum relative difference between the aspect ratios of a picture and its box for the picture to
 * count as prepared for that box. Rounding to whole pixels gives up to 0.5% on the smallest cards.
 */
export const STALE_SHAPE_TOLERANCE = 0.01;

export interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface StaleFit {
    /** The part of the picture that is drawn, in its own pixels */
    frame: Box;
    /** Where it is drawn, relative to the box's top left corner, in the box's units */
    place: Box;
}

/** Null when the picture has the box's shape, and is drawn edge to edge, or when a size is missing. */
export function fitStalePicture(pictureWidth: number, pictureHeight: number, boxWidth: number, boxHeight: number, mode: "cover" | "contain"): StaleFit | null {
    if (!(pictureWidth > 0) || !(pictureHeight > 0) || !(boxWidth > 0) || !(boxHeight > 0)) return null;
    const picture = pictureWidth / pictureHeight;
    const box = boxWidth / boxHeight;
    if (Math.abs(picture / box - 1) <= STALE_SHAPE_TOLERANCE) return null;
    if (mode === "cover") {
        const frame = picture > box
            ? { width: pictureHeight * box, height: pictureHeight }
            : { width: pictureWidth, height: pictureWidth / box };
        return {
            frame: { x: (pictureWidth - frame.width) / 2, y: (pictureHeight - frame.height) / 2, ...frame },
            place: { x: 0, y: 0, width: boxWidth, height: boxHeight },
        };
    }
    const scale = Math.min(boxWidth / pictureWidth, boxHeight / pictureHeight);
    const width = pictureWidth * scale, height = pictureHeight * scale;
    return {
        frame: { x: 0, y: 0, width: pictureWidth, height: pictureHeight },
        place: { x: (boxWidth - width) / 2, y: (boxHeight - height) / 2, width, height },
    };
}
