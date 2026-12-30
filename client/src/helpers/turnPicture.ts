/**
 * Quarter turn, right after decoding, for the landscape files of sources that declare `turnsLandscape`.
 * Usable in workers.
 */
import { ownerOfPicture, sourceInfo } from "@/games/descriptions";
import { unwrapProxiedUrl } from "./imageUrl";

/** Clockwise degrees declared by the picture's source; undefined when it declares none, and for uploads and card backs. */
export function declaredTurn(address: string | undefined): 90 | 270 | undefined {
    return address ? sourceInfo(ownerOfPicture(unwrapProxiedUrl(address))?.source)?.source.turnsLandscape : undefined;
}

/**
 * Clockwise degrees to turn a decoded picture: 0 unless its source declares a turn and picture and
 * card have opposite orientations. A square has none.
 */
export function turnFor(
    address: string | undefined,
    picture: { width: number; height: number },
    card: { widthMm: number; heightMm: number },
): 0 | 90 | 270 {
    const turn = declaredTurn(address);
    if (!turn || (picture.width - picture.height) * (card.widthMm - card.heightMm) >= 0) return 0;
    // A portrait file on a landscape card turns the opposite way
    return picture.width > picture.height ? turn : turn === 90 ? 270 : 90;
}

/** Returns `bitmap` itself for 0; otherwise a new bitmap, and closes `bitmap`. */
export async function turnBitmap(bitmap: ImageBitmap, degrees: 0 | 90 | 270): Promise<ImageBitmap> {
    if (degrees === 0) return bitmap;
    const { width, height } = bitmap;
    const canvas = new OffscreenCanvas(height, width);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not create a canvas to turn the image");
    ctx.imageSmoothingEnabled = false;
    // Integer transforms, so that every pixel maps to exactly one pixel
    if (degrees === 90) ctx.setTransform(0, 1, -1, 0, height, 0);
    else ctx.setTransform(0, -1, 1, 0, 0, width);
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return canvas.transferToImageBitmap();
}
