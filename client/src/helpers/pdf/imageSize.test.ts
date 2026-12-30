import { describe, it, expect } from "vitest";
import { printedDpi, readImageSize, sizeFromHeader, widthFromKnownUrl } from "./imageSize";

function png(w: number, h: number): Uint8Array {
    const b = new Uint8Array(33);
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    new DataView(b.buffer).setUint32(16, w);
    new DataView(b.buffer).setUint32(20, h);
    return b;
}

describe("image size from the file header", () => {
    it("reads PNG", () => {
        expect(sizeFromHeader(png(745, 1040))).toEqual({ width: 745, height: 1040 });
    });
    it("reads JPEG from its frame header, past other segments", () => {
        const b = new Uint8Array([
            0xff, 0xd8, 0xff, 0xe1, 0x00, 0x06, 1, 2, 3, 4,
            0xff, 0xc2, 0x00, 0x11, 0x08, 0x04, 0x56, 0x02, 0xe9, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        ]);
        expect(sizeFromHeader(b)).toEqual({ width: 0x02e9, height: 0x0456 });
    });
    it("reads GIF and the three WebP variants", () => {
        expect(sizeFromHeader(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x10, 0x00, 0x20, 0x00]))).toEqual({ width: 16, height: 32 });
        const riff = (chunk: string, body: number[]) => new Uint8Array([
            0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, ...chunk.split("").map((c) => c.charCodeAt(0)), ...body,
        ]);
        // VP8X: width-1 and height-1 as 24-bit values at bytes 24 and 27
        expect(sizeFromHeader(riff("VP8X", [0, 0, 0, 0, 0, 0, 0, 0, 0xe8, 0x02, 0x00, 0x0f, 0x04, 0x00]))).toEqual({ width: 745, height: 1040 });
        // VP8L: 14-bit width-1 and height-1 packed after the signature byte
        const bits = (744) | (1039 << 14);
        expect(sizeFromHeader(riff("VP8L", [0, 0, 0, 0, 0x2f, bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, (bits >>> 24) & 0xff, 0, 0, 0, 0, 0]))).toEqual({ width: 745, height: 1040 });
        // VP8: frame tag, start code, then 14-bit sizes at bytes 26 and 28
        expect(sizeFromHeader(riff("VP8 ", [0, 0, 0, 0, 0, 0, 0, 0x9d, 0x01, 0x2a, 0xe9, 0x02, 0x10, 0x04]))).toEqual({ width: 745, height: 1040 });
    });
    it("returns null for anything else", () => {
        expect(sizeFromHeader(new Uint8Array([1, 2, 3, 4, 5]))).toBeNull();
    });
    it("reads only the start of a blob", async () => {
        const blob = new Blob([png(3000, 4200) as BlobPart, new Uint8Array(1000) as BlobPart]);
        expect(await readImageSize(blob)).toEqual({ width: 3000, height: 4200 });
    });
});

describe("printed resolution", () => {
    it("knows Scryfall's image widths from the URL", () => {
        expect(widthFromKnownUrl("https://cards.scryfall.io/png/front/a/b/abc.png?123")).toBe(745);
        expect(widthFromKnownUrl("https://cards.scryfall.io/large/front/a/b/abc.jpg")).toBe(672);
        expect(widthFromKnownUrl("https://example.com/card.png")).toBeNull();
        expect(widthFromKnownUrl(undefined)).toBeNull();
    });
    it("counts the pixels across the card's printed width, bleed included", () => {
        expect(printedDpi(745, 0, 63)).toBeCloseTo(300.4, 1);
        // An image with 1/8 inch of bleed spreads its pixels over 69.35 mm
        expect(printedDpi(3277, 3.175, 63)).toBeCloseTo(1200, 0);
    });
});
