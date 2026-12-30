/** Pixel size of an image read from its file header (PNG, JPEG, WebP, GIF), without decoding it. */
import { readJpegInfo } from "./imageEncode";

export interface PixelSize { width: number; height: number }

function be32(b: Uint8Array, i: number): number {
    return ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
}

/** Null when the format is not recognised. */
export function sizeFromHeader(b: Uint8Array): PixelSize | null {
    // PNG: signature, then IHDR width and height
    if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
        return { width: be32(b, 16), height: be32(b, 20) };
    }
    // JPEG: start-of-frame marker
    if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
        const info = readJpegInfo(b);
        return info ? { width: info.width, height: info.height } : null;
    }
    // GIF
    if (b.length >= 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
        return { width: b[6] | (b[7] << 8), height: b[8] | (b[9] << 8) };
    }
    // WebP: RIFF....WEBP with a VP8, VP8L or VP8X chunk
    if (b.length >= 30 && b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) {
        const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
        if (chunk === "VP8X") {
            return { width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
        }
        if (chunk === "VP8L") {
            const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
            return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
        }
        if (chunk === "VP8 ") {
            return { width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff };
        }
    }
    return null;
}

/** JPEG frame headers can follow large metadata. */
const HEADER_BYTES = 512 * 1024;

export async function readImageSize(blob: Blob): Promise<PixelSize | null> {
    const head = new Uint8Array(await blob.slice(0, HEADER_BYTES).arrayBuffer());
    return sizeFromHeader(head);
}

/** Pixel widths Scryfall serves for each image version. */
const SCRYFALL_WIDTHS: Record<string, number> = { png: 745, large: 672, normal: 488, border_crop: 480, small: 146 };

export function widthFromKnownUrl(url: string | undefined): number | null {
    if (!url) return null;
    const m = url.match(/scryfall\.io\/(png|large|normal|border_crop|small)\//);
    return m ? SCRYFALL_WIDTHS[m[1]] : null;
}

/** Resolution on the printed card, counting any bleed the file itself carries. */
export function printedDpi(pixelWidth: number, builtInBleedMm: number, cardWidthMm: number): number {
    return pixelWidth / ((cardWidthMm + 2 * Math.max(0, builtInBleedMm)) / 25.4);
}
