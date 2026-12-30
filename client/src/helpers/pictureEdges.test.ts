import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cornerReach, cornersOf, EDGE_RULES, hasEarlierEdges, isSoftEdge, makeEdgeSolid, softEdgeDepth, solidCorners, solidEdges, type EdgePixels } from "./pictureEdges";

type Rgba = [red: number, green: number, blue: number, alpha: number];

/** A bitmap over plain bytes, and the little of a canvas that reads and corrects one. */
class Pixels {
    closed = false;
    readonly width: number;
    readonly height: number;
    readonly data: Uint8ClampedArray<ArrayBuffer>;
    constructor(width: number, height: number, data = new Uint8ClampedArray(width * height * 4)) {
        this.width = width;
        this.height = height;
        this.data = data;
    }
    close() { this.closed = true; }
    at(x: number, y: number): Rgba { return [...this.data.subarray((y * this.width + x) * 4, (y * this.width + x) * 4 + 4)] as Rgba; }
    set(x: number, y: number, pixel: Rgba) { this.data.set(pixel, (y * this.width + x) * 4); }
    getContext() {
        return {
            imageSmoothingEnabled: true,
            drawImage: (source: Pixels, sx: number, sy: number, sw = source.width, sh = source.height) => {
                if (source.closed) throw new Error("The bitmap drawn is closed");
                for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) this.set(x, y, source.at(sx + x, sy + y));
            },
            getImageData: (x0: number, y0: number, w: number, h: number) => {
                const out = new Pixels(w, h);
                for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set(x, y, this.at(x0 + x, y0 + y));
                return out;
            },
            putImageData: (image: Pixels, x0: number, y0: number) => {
                for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) this.set(x0 + x, y0 + y, image.at(x, y));
            },
        };
    }
    transferToImageBitmap() { return new Pixels(this.width, this.height, this.data); }
}

const ART: Rgba = [200, 100, 50, 255];
const picture = (width: number, height: number, pixel: (x: number, y: number) => Rgba) => {
    const p = new Pixels(width, height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) p.set(x, y, pixel(x, y));
    return p;
};
/** Pixels to the nearest side */
const fromEdge = (x: number, y: number, w: number, h: number) => Math.min(x, y, w - 1 - x, h - 1 - y);
/** The share of a pixel inside a rounded rectangle, 0 to 255 */
const roundedAlpha = (x: number, y: number, w: number, h: number, r: number) => {
    const dx = Math.max(r - x - 0.5, x + 0.5 - (w - r), 0), dy = Math.max(r - y - 0.5, y + 0.5 - (h - r), 0);
    return Math.round(255 * Math.max(0, Math.min(1, r - Math.hypot(dx, dy) + 0.5)));
};
const bitmap = (p: Pixels) => p as unknown as ImageBitmap;
const solid = (p: Pixels) => solidEdges(bitmap(p)) as unknown as Pixels;

beforeEach(() => { vi.stubGlobal("OffscreenCanvas", Pixels); });
afterEach(() => vi.unstubAllGlobals());

describe("soft edges", () => {
    const [W, H] = [300, 420];

    it("a last row that is half opaque becomes opaque, in the colours of the picture; nothing else changes", () => {
        const file = picture(W, H, (_x, y) => (y === 0 ? [40, 100, 50, 128] : ART));
        const out = solid(file);
        expect(out).not.toBe(file);
        expect(file.closed).toBe(true);
        // Its own colour as far as it is there, the row behind it for the rest
        expect(out.at(150, 0)).toEqual([Math.round(40 * (128 / 255) + 200 * (127 / 255)), 100, 50, 255]);
        for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) if (out.at(x, y).join() !== ART.join()) throw new Error(`changed at ${x}, ${y}`);
    });

    it("on every side, as deep as an edge can be, up to the corners where two of them meet", () => {
        for (const lines of [1, softEdgeDepth(W, H)]) {
            const out = solid(picture(W, H, (x, y) => (fromEdge(x, y, W, H) < lines ? [200, 100, 50, 100] : ART)));
            expect(new Set(Array.from({ length: W * H }, (_, i) => out.data[i * 4 + 3]))).toEqual(new Set([255]));
        }
    });

    it("a last row with nothing in it takes the row behind it", () => {
        expect(solid(picture(W, H, (_x, y) => (y === H - 1 ? [0, 0, 0, 0] : ART))).at(10, H - 1)).toEqual(ART);
    });

    it("a picture with rounded see-through corners keeps them, its sides made solid", () => {
        const r = 15, out = solid(picture(W, H, (x, y) => {
            const a = roundedAlpha(x, y, W, H, r);
            return [200, 100, 50, fromEdge(x, y, W, H) === 0 ? Math.round(a * 0.6) : a];
        }));
        expect(out.at(0, 0)[3]).toBe(0);
        expect(out.at(2, 2)[3]).toBe(0);
        for (let x = r; x < W - r; x++) expect(out.at(x, 0)).toEqual(ART);
    });

    for (const [what, pixel] of [
        ["opaque", () => ART],
        ["with rounded see-through corners", (x: number, y: number) => [200, 100, 50, roundedAlpha(x, y, W, H, 15)]],
        ["a round token", (x: number, y: number) => [200, 100, 50, roundedAlpha(x, y, W, H, W / 2)]],
        ["half see-through all over", () => [200, 100, 50, 128]],
        ["that fades out over a tenth of its height", (_x: number, y: number) => [200, 100, 50, Math.min(255, y * 6)]],
        ["with a hole that reaches a side", (x: number, y: number) => (x < 40 && y > 100 && y < 200 ? [0, 0, 0, 0] : ART)],
    ] as [string, (x: number, y: number) => Rgba][]) {
        it(`a picture ${what} is the very same bitmap`, () => {
            const file = picture(W, H, pixel);
            expect(solid(file)).toBe(file);
            expect(file.closed).toBe(false);
        });
    }

    it("a side is read from its edge inwards, whichever way its pixels run", () => {
        // Two lines of three pixels, the outermost one last in the data
        const data = new Uint8ClampedArray([9, 9, 9, 255, 9, 9, 9, 255, 9, 9, 9, 255, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 255]);
        const side: EdgePixels = { data, start: 12, along: 4, inward: -12, length: 3, depth: 2 };
        expect(isSoftEdge(side)).toBe(true);
        makeEdgeSolid(side);
        expect([...data.subarray(12)]).toEqual([9, 9, 9, 255, 9, 9, 9, 255, 1, 1, 1, 255]);
    });
});

describe("the see-through corners of a picture", () => {
    // A standard card at four pixels a millimetre, 252 x 352
    const mm = 4, [W, H] = [63 * mm, 88 * mm];
    const CLEAR: Rgba = [0, 0, 0, 0];
    type Shape = (x: number, y: number) => Rgba;
    /** The zone filled on every card with 2.5 mm corners, in the picture's pixels */
    const ZONE = 4.5 * mm;
    const rounded = (r: number): Shape => (x, y) => [200, 100, 50, roundedAlpha(x, y, W, H, r)];
    const toSide = (x: number, y: number) => [Math.min(x, W - 1 - x), Math.min(y, H - 1 - y)];
    const corners = (pixel: Shape, isPersons: boolean, zone = ZONE) => cornersOf(bitmap(picture(W, H, pixel)), isPersons, zone);
    const NONE = { fill: { side: 0, diagonal: 0 }, isKept: false }, KEPT = { ...NONE, isKept: true };

    it("reach as far as they are rounded, with a pixel to spare", () => {
        for (const r of [6, 12, 25]) {
            for (const { fill, isKept } of corners(rounded(r), true)) {
                expect(isKept).toBe(false);
                expect(fill.side).toBeGreaterThanOrEqual(r);
                expect(fill.side).toBeLessThanOrEqual(r + 2);
                // Away from both sides at once it reaches no further: the arc bends towards the corner
                expect(fill.diagonal).toBeLessThanOrEqual(r + 4);
            }
        }
    });

    it("are told one by one, from the top left along the top and then along the bottom", () => {
        for (const [i, [cx, cy]] of [[0, 0], [W - 1, 0], [0, H - 1], [W - 1, H - 1]].entries()) {
            const found = corners((x, y) => (Math.abs(x - cx) + Math.abs(y - cy) < 10 ? CLEAR : ART), true);
            expect(found[i]).toEqual({ fill: { side: 11, diagonal: 13 }, isKept: false });
            expect(found.filter((_, other) => other !== i)).toEqual([NONE, NONE, NONE]);
        }
    });

    it("are not mistaken for the barely missing opacity some encoders leave", () => {
        expect(cornerReach({ data: new Uint8ClampedArray([0, 0, 0, 252, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]), start: 0, along: 4, inward: 8, length: 2, depth: 2 }).side).toBe(0);
    });

    for (const [what, pixel] of [
        ["corners rounded by 10 mm", rounded(10 * mm)],
        ["corners rounded by 15 mm", rounded(15 * mm)],
        ["corners rounded by 17 mm", rounded(17 * mm)],
        ["a tag's corners, cut off at 12 mm", (x, y) => (toSide(x, y)[0] + toSide(x, y)[1] < 12 * mm ? CLEAR : ART)],
        ["square notches of 8 mm", (x, y) => (Math.max(...toSide(x, y)) < 8 * mm ? CLEAR : ART)],
        ["a round token as wide as its file", (x, y) => (Math.hypot(x + 0.5 - W / 2, y + 0.5 - W / 2) < W / 2 || (y > W / 2 && y < H - W / 2) || Math.hypot(x + 0.5 - W / 2, y + 0.5 - (H - W / 2)) < W / 2 ? ART : CLEAR)],
    ] as [string, Shape][]) {
        it(`stay clear in a person's own picture where they are a shape, and are filled in a source's picture whatever they are: ${what}`, () => {
            expect(corners(pixel, true)).toEqual([KEPT, KEPT, KEPT, KEPT]);
            const own = picture(W, H, pixel);
            expect(solidCorners(bitmap(own), true, ZONE)).toBe(own);
            for (const { fill, isKept } of corners(pixel, false)) {
                expect(isKept).toBe(false);
                expect(fill.side).toBeGreaterThan(7 * mm);
            }
            const out = solidCorners(bitmap(picture(W, H, pixel)), false, ZONE) as unknown as Pixels;
            for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (out.at(x, y)[3] < 250) throw new Error(`${x}, ${y}: ${out.at(x, y)}`);
        });
    }

    it("are filled in both when they are those of a scanned card, and in a person's own up to the rounding of the card itself", () => {
        for (const r of [3, 5, 6, 7.5]) for (const isPersons of [true, false]) {
            expect(corners(rounded(r * mm), isPersons).map(({ isKept }) => isKept)).toEqual([false, false, false, false]);
            expect(corners(rounded(r * mm), isPersons)[0].fill.side).toBeGreaterThanOrEqual(r * mm - 1);
        }
        // A picture as round as its card is no other shape: 15 mm corners for a card with 15 mm corners
        expect(corners(rounded(15 * mm), true, 17 * mm)[0].isKept).toBe(false);
    });

    for (const [what, pixel, corner] of [
        ["a round token on a see-through ground", (x, y) => (Math.hypot(x - W / 2, y - H / 2) < 25 * mm ? ART : CLEAR), KEPT],
        ["a picture inside a wide see-through margin", (x, y) => (fromEdge(x, y, W, H) < 4 * mm ? CLEAR : ART), KEPT],
        ["one with rounded corners inside such a margin", (x, y) => [200, 100, 50, roundedAlpha(x - 4 * mm, y - 4 * mm, W - 8 * mm, H - 8 * mm, 3 * mm)], KEPT],
        ["one with a margin at its sides only", (x) => (Math.min(x, W - 1 - x) < 4 * mm ? CLEAR : ART), KEPT],
        ["a glow that fades out over 3 mm", (x, y) => [200, 100, 50, Math.min(255, Math.round((fromEdge(x, y, W, H) / (3 * mm)) * 255))], KEPT],
        ["half see-through all over", () => [200, 100, 50, 128], KEPT],
        ["a card with a window in its middle", (x, y) => (x > 10 * mm && x < W - 10 * mm && y > 12 * mm && y < 50 * mm ? CLEAR : ART), NONE],
        ["an opaque card", () => ART, NONE],
    ] as [string, Shape, typeof NONE][]) {
        it(`a picture that is see-through on purpose is not altered: ${what}`, () => {
            const file = picture(W, H, pixel);
            expect(solid(file)).toBe(file);
            expect(corners(pixel, true)).toEqual([corner, corner, corner, corner]);
            for (const isPersons of [true, false]) expect(solidCorners(bitmap(file), isPersons, ZONE)).toBe(file);
        });
    }

    it("are filled without a window that comes near them", () => {
        const r = 3 * mm, inWindow = (x: number, y: number) => x >= 2 * mm && x < 20 * mm && y >= 2 * mm && y < 20 * mm;
        const pixel: Shape = (x, y) => (inWindow(x, y) ? CLEAR : rounded(r)(x, y));
        // The render tells the two apart by the distance from both sides together
        expect(corners(pixel, true)[0].fill.diagonal).toBeLessThanOrEqual(2 * mm + 2 * mm);
        const out = solidCorners(bitmap(picture(W, H, pixel)), true, ZONE) as unknown as Pixels;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (out.at(x, y)[3] !== (inWindow(x, y) ? 0 : 255)) throw new Error(`${x}, ${y}: ${out.at(x, y)}`);
    });
});

describe("a picture laid edge to edge on its card", () => {
    const [W, H] = [120, 160];
    const filled = (p: Pixels) => solidCorners(bitmap(p), true, 0) as unknown as Pixels;

    it("has its see-through corners filled, each pixel with the nearest colour of the picture; nothing else changes", () => {
        // Another colour along each half of the picture, so that each corner has its own
        const file = picture(W, H, (x, y) => [x < W / 2 ? 200 : 20, y < H / 2 ? 100 : 10, 50, roundedAlpha(x, y, W, H, 14)]);
        const out = filled(file);
        expect(out).not.toBe(file);
        expect(file.closed).toBe(true);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            const [red, green, blue, alpha] = out.at(x, y);
            if (alpha !== 255 || red !== (x < W / 2 ? 200 : 20) || green !== (y < H / 2 ? 100 : 10) || blue !== 50) throw new Error(`${x}, ${y}: ${out.at(x, y)}`);
        }
    });

    it("takes the colour from the pixel nearest in any direction", () => {
        // A corner cut at 45 degrees through stripes: over the first stripe, and beside the second
        const out = filled(picture(W, H, (x, y) => (x + y < 9 ? [0, 0, 0, 0] : [y < 3 ? 10 : y < 6 ? 60 : 110, x, 0, 255])));
        expect(out.at(8, 0)[0]).toBe(10);
        expect(out.at(0, 8)[0]).toBe(110);
        // The corner itself is as far from (5, 4) as from (4, 5), and farther from any other
        expect([[60, 5], [60, 4]]).toContainEqual(out.at(0, 0).slice(0, 2));
    });

    for (const [what, pixel] of [
        ["whose corners are opaque, whatever is drawn in them", (x: number, y: number) => (roundedAlpha(x, y, W, H, 14) < 128 ? [255, 255, 255, 255] : ART)],
        ["with a hole in it", (x: number, y: number) => (x > 40 && x < 60 && y > 40 && y < 60 ? [0, 0, 0, 0] : ART)],
        ["of a round token", (x: number, y: number) => [200, 100, 50, roundedAlpha(x, y, W, H, W / 2)]],
    ] as [string, (x: number, y: number) => Rgba][]) {
        it(`is the very same bitmap when it is one ${what}`, () => {
            const file = picture(W, H, pixel);
            expect(filled(file)).toBe(file);
            expect(file.closed).toBe(false);
        });
    }
});

describe("a picture prepared by earlier rules", () => {
    /** The first bytes of a file as browsers save their canvases: a WebP that says whether it has an alpha channel */
    const webp = (kind: "VP8 " | "VP8X", flags = 0) => new Blob([new Uint8Array([..."RIFF\0\0\0\0WEBP" + kind + "\n\0\0\0"].map((c) => c.charCodeAt(0)).concat(flags, 0, 0, 0))], { type: "image/webp" });
    const files = new Map<Blob, Pixels>();
    const png = (alpha: number) => {
        const file = new Blob(["png"], { type: "image/png" });
        files.set(file, picture(20, 30, (x, y) => (x === 19 && y === 29 ? [9, 9, 9, alpha] : ART)));
        return file;
    };
    beforeEach(() => {
        vi.stubGlobal("createImageBitmap", vi.fn(async (file: Blob) => {
            const p = files.get(file);
            if (!p) throw new DOMException("The source image could not be decoded.", "InvalidStateError");
            return p;
        }));
    });

    it("may gain from the rules of now when something in it is see-through, which its display version says without being decoded", async () => {
        expect(await hasEarlierEdges({ displayBlob: webp("VP8X", 0x10) })).toBe(true);
        expect(await hasEarlierEdges({ displayBlob: webp("VP8 ") })).toBe(false);
        // Extended for a colour profile, not for an alpha channel
        expect(await hasEarlierEdges({ displayBlob: webp("VP8X", 0x20) })).toBe(false);
        expect(createImageBitmap).not.toHaveBeenCalled();
    });

    it("is looked at where the browser saved another kind of file", async () => {
        expect(await hasEarlierEdges({ displayBlob: png(254) })).toBe(true);
        expect(await hasEarlierEdges({ displayBlob: png(255) })).toBe(false);
    });

    it("is none when it was made by the rules of now, was never made, or cannot be read", async () => {
        expect(await hasEarlierEdges({ displayBlob: webp("VP8X", 0x10), generatedEdges: EDGE_RULES })).toBe(false);
        expect(await hasEarlierEdges({})).toBe(false);
        expect(await hasEarlierEdges({ displayBlob: new Blob(["?"]) })).toBe(false);
    });
});
