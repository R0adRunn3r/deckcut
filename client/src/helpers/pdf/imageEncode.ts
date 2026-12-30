/**
 * Encodes a rendered card for the PDF, in the render worker.
 * - JPEG: the browser encoder's bytes, embedded as they are (DCTDecode).
 * - Lossless: RGB rows with the PNG Paeth filter, Flate-compressed (FlateDecode with predictor 15).
 *   Paeth on every row measured 1 to 3% smaller on cards than choosing none, left or up per row.
 * Transparency becomes a Flate soft mask in both modes. Pixels are read in strips, so no second
 * full-size copy of the card is held.
 */
import type { PdfImage } from "./pdfWriter";
import type { ImageEncoding } from "./cardFace";

/** Rows per strip, sized to keep each read around 4 MB. */
function stripRows(width: number): number {
    return Math.max(1, Math.floor((4 * 1024 * 1024) / (width * 4)));
}

/**
 * Applies the PNG Paeth filter to packed samples (`bpp` bytes per pixel). `prev` is the row above
 * the first one (zeros at the top of the image) and is updated to the last row. Output rows start
 * with the filter byte. The predictor is inlined: a function call per value is slow in Firefox.
 */
export function pngFilterRows(packed: Uint8Array, rowBytes: number, rows: number, bpp: number, prev: Uint8Array): Uint8Array {
    const out = new Uint8Array(rows * (rowBytes + 1));
    let o = 0;
    for (let r = 0; r < rows; r++) {
        const base = r * rowBytes;
        out[o++] = 4;
        // No left neighbour: a = c = 0, so the prediction is the value above
        for (let i = 0; i < bpp && i < rowBytes; i++) out[o++] = (packed[base + i] - prev[i]) & 0xff;
        for (let i = bpp; i < rowBytes; i++) {
            const a = packed[base + i - bpp], b = prev[i], c = prev[i - bpp];
            // p = a + b - c; |p - a|, |p - b|, |p - c|
            let pa = b - c, pb = a - c, pc = a + b - c - c;
            if (pa < 0) pa = -pa;
            if (pb < 0) pb = -pb;
            if (pc < 0) pc = -pc;
            out[o++] = (packed[base + i] - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff;
        }
        prev.set(packed.subarray(base, base + rowBytes));
    }
    return out;
}

/** Collects a zlib stream from chunks pushed in order. */
class DeflateCollector {
    private readonly writer: WritableStreamDefaultWriter<Uint8Array>;
    private readonly result: Promise<ArrayBuffer>;
    constructor() {
        const cs = new CompressionStream("deflate");
        this.writer = cs.writable.getWriter() as WritableStreamDefaultWriter<Uint8Array>;
        this.result = new Response(cs.readable).arrayBuffer();
    }
    async push(chunk: Uint8Array): Promise<void> {
        await this.writer.ready;
        await this.writer.write(chunk);
    }
    async finish(): Promise<Uint8Array> {
        await this.writer.close();
        return new Uint8Array(await this.result);
    }
    abort(): void {
        this.writer.abort().catch(() => { /* already closed */ });
    }
}

function context(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("No 2D context for encoding");
    return ctx;
}

export function hasTransparency(canvas: OffscreenCanvas): boolean {
    const ctx = context(canvas);
    const { width, height } = canvas;
    const step = stripRows(width);
    for (let y = 0; y < height; y += step) {
        const rows = Math.min(step, height - y);
        const data = ctx.getImageData(0, y, width, rows).data;
        for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return true;
    }
    return false;
}

/** Flate stream of the alpha channel (predictor rows). */
async function encodeAlpha(canvas: OffscreenCanvas): Promise<Uint8Array> {
    const ctx = context(canvas);
    const { width, height } = canvas;
    const step = stripRows(width);
    const prev = new Uint8Array(width);
    const z = new DeflateCollector();
    try {
        for (let y = 0; y < height; y += step) {
            const rows = Math.min(step, height - y);
            const data = ctx.getImageData(0, y, width, rows).data;
            const packed = new Uint8Array(width * rows);
            for (let i = 0, j = 3; i < packed.length; i++, j += 4) packed[i] = data[j];
            await z.push(pngFilterRows(packed, width, rows, 1, prev));
        }
        return await z.finish();
    } catch (e) {
        z.abort();
        throw e;
    }
}

/** JPEG of the colours with alpha forced opaque (the soft mask carries the alpha). */
async function opaqueJpeg(canvas: OffscreenCanvas, quality: number): Promise<Blob> {
    const { width, height } = canvas;
    const src = context(canvas);
    const flat = new OffscreenCanvas(width, height);
    const dst = flat.getContext("2d", { alpha: false, willReadFrequently: true });
    if (!dst) throw new Error("No 2D context for encoding");
    const step = stripRows(width);
    for (let y = 0; y < height; y += step) {
        const rows = Math.min(step, height - y);
        const img = src.getImageData(0, y, width, rows);
        const d = img.data;
        for (let i = 3; i < d.length; i += 4) d[i] = 255;
        dst.putImageData(img, 0, y);
    }
    try {
        return await flat.convertToBlob({ type: "image/jpeg", quality });
    } finally {
        flat.width = 0;
        flat.height = 0;
    }
}

export interface JpegInfo { width: number; height: number; components: number }

/** Size and component count from a JPEG's start-of-frame marker. */
export function readJpegInfo(bytes: Uint8Array): JpegInfo | null {
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    let i = 2;
    while (i + 9 < bytes.length) {
        if (bytes[i] !== 0xff) { i++; continue; }
        const marker = bytes[i + 1];
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xff) { i += marker === 0xff ? 1 : 2; continue; }
        const len = (bytes[i + 2] << 8) | bytes[i + 3];
        const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
        if (isSof) {
            return {
                height: (bytes[i + 5] << 8) | bytes[i + 6],
                width: (bytes[i + 7] << 8) | bytes[i + 8],
                components: bytes[i + 9],
            };
        }
        i += 2 + len;
    }
    return null;
}

async function encodeJpeg(canvas: OffscreenCanvas, quality: number): Promise<PdfImage> {
    const alpha = hasTransparency(canvas);
    const blob = alpha ? await opaqueJpeg(canvas, quality) : await canvas.convertToBlob({ type: "image/jpeg", quality });
    const data = new Uint8Array(await blob.arrayBuffer());
    const info = readJpegInfo(data);
    if (!info || info.width !== canvas.width || info.height !== canvas.height || (info.components !== 1 && info.components !== 3)) {
        throw new Error("The browser produced an unexpected JPEG");
    }
    const image: PdfImage = {
        width: canvas.width,
        height: canvas.height,
        color: { filter: "DCTDecode", components: info.components as 1 | 3, data },
    };
    if (alpha) image.alpha = { data: await encodeAlpha(canvas), predictor: true };
    return image;
}

/** Returns `rows` rows of RGBA pixels from row `y`. */
export type RowReader = (y: number, rows: number) => Uint8ClampedArray;

/**
 * Lossless encoding of pixels read in strips of `step` rows. The alpha stream starts at the first
 * strip that is not opaque, so an opaque picture costs no alpha work and carries no mask.
 */
export async function encodeLosslessRows(width: number, height: number, read: RowReader, step = stripRows(width)): Promise<PdfImage> {
    const prevRgb = new Uint8Array(width * 3);
    const prevA = new Uint8Array(width);
    const rgb = new DeflateCollector();
    let alpha: DeflateCollector | null = null;
    try {
        for (let y = 0; y < height; y += step) {
            const rows = Math.min(step, height - y);
            const data = read(y, rows);
            const packedRgb = new Uint8Array(width * rows * 3);
            let opaque = true;
            for (let j = 0, k = 0; k < packedRgb.length; j += 4, k += 3) {
                packedRgb[k] = data[j];
                packedRgb[k + 1] = data[j + 1];
                packedRgb[k + 2] = data[j + 2];
                if (data[j + 3] !== 255) opaque = false;
            }
            await rgb.push(pngFilterRows(packedRgb, width * 3, rows, 3, prevRgb));
            if (!opaque && !alpha) {
                // Backfill the rows above, which were all opaque
                alpha = new DeflateCollector();
                for (let y0 = 0; y0 < y; y0 += step) {
                    const n = Math.min(step, y - y0);
                    await alpha.push(pngFilterRows(new Uint8Array(width * n).fill(255), width, n, 1, prevA));
                }
            }
            if (alpha) {
                const packedA = new Uint8Array(width * rows);
                for (let p = 0, j = 3; p < packedA.length; p++, j += 4) packedA[p] = data[j];
                await alpha.push(pngFilterRows(packedA, width, rows, 1, prevA));
            }
        }
        const image: PdfImage = { width, height, color: { filter: "FlateDecode", components: 3, predictor: true, data: await rgb.finish() } };
        if (alpha) image.alpha = { data: await alpha.finish(), predictor: true };
        return image;
    } catch (e) {
        rgb.abort();
        alpha?.abort();
        throw e;
    }
}

async function encodeLossless(canvas: OffscreenCanvas): Promise<PdfImage> {
    const ctx = context(canvas);
    return encodeLosslessRows(canvas.width, canvas.height, (y, rows) => ctx.getImageData(0, y, canvas.width, rows).data);
}

/** The canvas must have been created with willReadFrequently. */
export async function encodeFace(canvas: OffscreenCanvas, encoding: ImageEncoding): Promise<PdfImage> {
    return encoding.kind === "jpeg" ? encodeJpeg(canvas, encoding.quality) : encodeLossless(canvas);
}
