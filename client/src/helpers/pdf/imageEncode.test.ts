import { describe, it, expect } from "vitest";
import { encodeLosslessRows, pngFilterRows, readJpegInfo } from "./imageEncode";

/** Reverse of the Paeth filter, as a PDF reader applies it. */
function unfilter(filtered: Uint8Array, rowBytes: number, rows: number, bpp: number): Uint8Array {
    const out = new Uint8Array(rowBytes * rows);
    for (let r = 0; r < rows; r++) {
        const type = filtered[r * (rowBytes + 1)];
        expect(type).toBe(4);
        for (let i = 0; i < rowBytes; i++) {
            const x = filtered[r * (rowBytes + 1) + 1 + i];
            const a = i >= bpp ? out[r * rowBytes + i - bpp] : 0;
            const b = r > 0 ? out[(r - 1) * rowBytes + i] : 0;
            const c = r > 0 && i >= bpp ? out[(r - 1) * rowBytes + i - bpp] : 0;
            const p = a + b - c;
            const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
            const pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
            out[r * rowBytes + i] = (x + pred) & 0xff;
        }
    }
    return out;
}

describe("pngFilterRows", () => {
    it("round-trips through the Paeth filter, across strips", () => {
        const w = 7, h = 9, bpp = 3, rowBytes = w * bpp;
        const data = new Uint8Array(rowBytes * h);
        for (let i = 0; i < data.length; i++) data[i] = (i * 37 + (i % 11) * 13) & 0xff;
        const prev = new Uint8Array(rowBytes);
        // Two strips of 4 and 5 rows, carrying the previous row over
        const a = pngFilterRows(data.subarray(0, rowBytes * 4), rowBytes, 4, bpp, prev);
        const b = pngFilterRows(data.subarray(rowBytes * 4), rowBytes, 5, bpp, prev);
        const joined = new Uint8Array(a.length + b.length);
        joined.set(a); joined.set(b, a.length);
        expect(Array.from(unfilter(joined, rowBytes, h, bpp))).toEqual(Array.from(data));
        expect(Array.from(prev)).toEqual(Array.from(data.subarray(rowBytes * 8)));
    });
    it("handles single-channel (alpha) rows", () => {
        const data = new Uint8Array([0, 255, 128, 255, 0, 10]);
        const out = pngFilterRows(data, 3, 2, 1, new Uint8Array(3));
        expect(Array.from(unfilter(out, 3, 2, 1))).toEqual(Array.from(data));
    });
});

/** The Paeth filter as it was written before (a call per value): the bytes must not change. */
function paethFilterBefore(packed: Uint8Array, rowBytes: number, rows: number, bpp: number, prev: Uint8Array): Uint8Array {
    const paeth = (a: number, b: number, c: number) => {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    };
    const out = new Uint8Array(rows * (rowBytes + 1));
    let o = 0;
    for (let r = 0; r < rows; r++) {
        const base = r * rowBytes;
        out[o++] = 4;
        for (let i = 0; i < rowBytes; i++) {
            const a = i >= bpp ? packed[base + i - bpp] : 0, c = i >= bpp ? prev[i - bpp] : 0;
            out[o++] = (packed[base + i] - paeth(a, prev[i], c)) & 0xff;
        }
        prev.set(packed.subarray(base, base + rowBytes));
    }
    return out;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
    const ds = new DecompressionStream("deflate");
    const w = ds.writable.getWriter();
    void w.write(data as Uint8Array<ArrayBuffer>);
    void w.close();
    return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}

function rnd(seed: number) {
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

describe("pngFilterRows, written out", () => {
    it("gives the same bytes as before, for colour and alpha rows, flat and noisy", () => {
        const r = rnd(7);
        for (const [w, h, bpp] of [[13, 9, 3], [1, 5, 3], [40, 6, 1], [2, 2, 1]] as const) {
            const data = new Uint8Array(w * h * bpp);
            for (let i = 0; i < data.length; i++) data[i] = r() < 0.3 ? 255 : r() < 0.5 ? 0 : Math.floor(r() * 256);
            const p1 = new Uint8Array(w * bpp), p2 = new Uint8Array(w * bpp);
            expect(Array.from(pngFilterRows(data, w * bpp, h, bpp, p1))).toEqual(Array.from(paethFilterBefore(data, w * bpp, h, bpp, p2)));
            expect(Array.from(p1)).toEqual(Array.from(p2));
        }
    });
});

describe("encodeLosslessRows", () => {
    /** RGBA pixels: noise and flat areas; `alphaFrom`: the first row with a pixel that is not opaque (none: opaque). */
    function pixels(w: number, h: number, alphaFrom?: number): Uint8ClampedArray {
        const r = rnd(w * 31 + h), out = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            out[i] = x < w / 2 ? 200 : r() * 256; out[i + 1] = (x * 7 + y) & 255; out[i + 2] = r() * 256;
            out[i + 3] = alphaFrom !== undefined && y >= alphaFrom && (x + y) % 5 === 0 ? Math.floor(r() * 255) : 255;
        }
        return out;
    }

    async function decode(img: Awaited<ReturnType<typeof encodeLosslessRows>>): Promise<Uint8ClampedArray> {
        const { width: w, height: h } = img;
        const unpaeth = (data: Uint8Array, bpp: number) => {
            const line = w * bpp, out = new Uint8Array(line * h);
            for (let y = 0; y < h; y++) {
                expect(data[y * (line + 1)]).toBe(4);
                for (let i = 0; i < line; i++) {
                    const a = i >= bpp ? out[y * line + i - bpp] : 0, b = y ? out[(y - 1) * line + i] : 0, c = y && i >= bpp ? out[(y - 1) * line + i - bpp] : 0;
                    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
                    out[y * line + i] = (data[y * (line + 1) + 1 + i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
                }
            }
            return out;
        };
        const rgb = unpaeth(await inflate(img.color.data), 3);
        const alpha = img.alpha ? unpaeth(await inflate(img.alpha.data), 1) : null;
        const out = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < w * h; i++) {
            out[i * 4] = rgb[i * 3]; out[i * 4 + 1] = rgb[i * 3 + 1]; out[i * 4 + 2] = rgb[i * 3 + 2];
            out[i * 4 + 3] = alpha ? alpha[i] : 255;
        }
        return out;
    }

    const reader = (px: Uint8ClampedArray, w: number) => (y: number, rows: number) => px.slice(y * w * 4, (y + rows) * w * 4);

    for (const step of [1, 3, 7, 100]) {
        it(`decodes to the very pixels, opaque without a mask (strips of ${step} rows)`, async () => {
            const w = 23, h = 17, px = pixels(w, h);
            const img = await encodeLosslessRows(w, h, reader(px, w), step);
            expect(img.alpha).toBeUndefined();
            expect(img.color).toMatchObject({ filter: "FlateDecode", components: 3, predictor: true });
            expect(await decode(img)).toEqual(px);
        });

        for (const alphaFrom of [0, 5, 16]) {
            it(`decodes to the very pixels with transparency from row ${alphaFrom} (strips of ${step} rows)`, async () => {
                const w = 23, h = 17, px = pixels(w, h, alphaFrom);
                const img = await encodeLosslessRows(w, h, reader(px, w), step);
                expect(img.alpha).toBeDefined();
                expect(await decode(img)).toEqual(px);
            });
        }
    }
});

describe("readJpegInfo", () => {
    it("reads size and components from the frame header", () => {
        const bytes = new Uint8Array([
            0xff, 0xd8,
            0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, // APP0 with 2 bytes payload
            0xff, 0xc0, 0x00, 0x11, 0x08, 0x08, 0x4d, 0x05, 0xff, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0,
            0xff, 0xd9,
        ]);
        expect(readJpegInfo(bytes)).toEqual({ height: 0x084d, width: 0x05ff, components: 3 });
    });
    it("rejects data that is not a JPEG", () => {
        expect(readJpegInfo(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
        expect(readJpegInfo(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
    });
});
