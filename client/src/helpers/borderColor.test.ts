import { describe, it, expect } from "vitest";
import { borderColorFromPixels, groupBins, pictureBox, DOMINANT_SHARE, MAX_GROUPS } from "./borderColor";
import { cornerZoneMm } from "./bleedFill";
import { STANDARD_CARD_SIZE } from "@/helpers/cardSize";

type RGBA = [number, number, number, number];

/** An RGBA image painted by a function of the pixel position. */
function image(width: number, height: number, paint: (x: number, y: number) => RGBA): Uint8ClampedArray {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) data.set(paint(x, y), (y * width + x) * 4);
    }
    return data;
}

const W = 300;
const H = Math.round(W * STANDARD_CARD_SIZE.heightMm / STANDARD_CARD_SIZE.widthMm);
const BLACK: RGBA = [0, 0, 0, 255];
const GOLD: RGBA = [200, 160, 40, 255];

describe("borderColorFromPixels", () => {
    const STD = STANDARD_CARD_SIZE;
    const box = pictureBox(W, H, 0, STD);

    it("takes the largest colour group, never the mean", () => {
        // Black border, the right side gold (about a third of the ring)
        const data = image(W, H, (x) => (x > W - 12 ? GOLD : BLACK));
        const r = borderColorFromPixels(data, W, H, box, STD)!;
        expect(r.color).toBe("#000000");
        expect(r.coverage).toBeGreaterThan(0.6);
        expect(r.coverage).toBeLessThan(0.8);
        expect(r.dominant).toBe(true);
        expect(r.groups.map((g) => g.color)).toEqual(["#000000", "#c8a028"]);
        expect(r.groups[0].share + r.groups[1].share).toBeCloseTo(1, 6);
    });

    it("leaves the rounded-corner zones out", () => {
        // Just inside the corner zones (4.5 mm from each corner, both ways)
        const corner = Math.floor(cornerZoneMm(STD.cornerRadiusMm, STD.widthMm, STD.heightMm) * W / STANDARD_CARD_SIZE.widthMm);
        const red: RGBA = [255, 0, 0, 255];
        const data = image(W, H, (x, y) => ((x < corner || x >= W - corner) && (y < corner || y >= H - corner) ? red : BLACK));
        const r = borderColorFromPixels(data, W, H, box, STD)!;
        expect(r.coverage).toBe(1);
        expect(r.color).toBe("#000000");
    });

    it("leaves transparent pixels out", () => {
        const data = image(W, H, (x) => (x < W / 2 ? [255, 255, 255, 0] : GOLD));
        const r = borderColorFromPixels(data, W, H, box, STD)!;
        expect(r.color).toBe("#c8a028");
        expect(r.coverage).toBe(1);
        expect(borderColorFromPixels(image(W, H, () => [0, 0, 0, 0]), W, H, box, STD)).toBeNull();
    });

    it("reads the ring just inside the cut of an image with built-in bleed", () => {
        const bleedMm = 3.175;
        const w = Math.round(W * (STANDARD_CARD_SIZE.widthMm + 2 * bleedMm) / STANDARD_CARD_SIZE.widthMm);
        const h = Math.round(w * (STANDARD_CARD_SIZE.heightMm + 2 * bleedMm) / (STANDARD_CARD_SIZE.widthMm + 2 * bleedMm));
        const pic = pictureBox(w, h, bleedMm, STD);
        expect(pic.x).toBeCloseTo((bleedMm / (STANDARD_CARD_SIZE.widthMm + 2 * bleedMm)) * w, 6);
        // The bleed red, the card white: white, as the cut shows it
        const data = image(w, h, (x, y) => (x < pic.x || x >= pic.x + pic.w || y < pic.y || y >= pic.y + pic.h ? [255, 0, 0, 255] : [255, 255, 255, 255]));
        const r = borderColorFromPixels(data, w, h, pic, STD)!;
        expect(r.color).toBe("#ffffff");
        expect(r.coverage).toBe(1);
    });

    it("follows the card's size and corners", () => {
        // A 70 x 70 mm card with square corners: no corner zone, so a colour only in the corners counts
        const square = { widthMm: 70, heightMm: 70, cornerRadiusMm: 0 };
        const S = 280;
        const sbox = pictureBox(S, S, 0, square);
        expect(sbox).toEqual({ x: 0, y: 0, w: S, h: S });
        const red: RGBA = [255, 0, 0, 255];
        const cornersRed = image(S, S, (x, y) => ((x < 12 || x >= S - 12) && (y < 12 || y >= S - 12) ? red : BLACK));
        expect(borderColorFromPixels(cornersRed, S, S, sbox, square)!.coverage).toBeLessThan(1);
        // The same picture on a card with 3 mm corners leaves those corners out
        expect(borderColorFromPixels(cornersRed, S, S, sbox, { ...square, cornerRadiusMm: 3 })!.coverage).toBe(1);
    });

    it("measures the whole picture when it is shown whole", () => {
        // A 2 : 1 picture on a standard card: all of it is picture, its ring is its own edge
        const w = 400, h = 200;
        expect(pictureBox(w, h, 0, STD, true)).toEqual({ x: 0, y: 0, w, h });
        const data = image(w, h, (x, y) => (x < 4 || y < 4 || x >= w - 4 || y >= h - 4 ? GOLD : BLACK));
        const r = borderColorFromPixels(data, w, h, pictureBox(w, h, 0, STD, true), STD, true)!;
        expect(r.samples).toBeGreaterThan(0);
        // Filling the card instead, the ring sits inside the centred card-shaped crop
        const crop = pictureBox(w, h, 0, STD);
        expect(crop.w).toBeCloseTo(h * 63 / 88, 6);
        expect(borderColorFromPixels(data, w, h, crop, STD)!.color).toBe("#000000");
    });

    it("tells full art (no dominant colour) from a frame", () => {
        // Bands of many unrelated colours along the border
        const palette: RGBA[] = [[230, 30, 30, 255], [30, 200, 40, 255], [40, 60, 220, 255], [240, 230, 40, 255], [20, 20, 20, 255], [240, 240, 240, 255]];
        const data = image(W, H, (x, y) => palette[Math.floor((x + y) / 23) % palette.length]);
        const r = borderColorFromPixels(data, W, H, box, STD)!;
        expect(r.dominant).toBe(false);
        expect(r.coverage).toBeLessThan(DOMINANT_SHARE);
        expect(r.groups.length).toBeLessThanOrEqual(MAX_GROUPS);
    });
});

describe("pictureBox", () => {
    it("is the centred card-shaped crop of an image without bleed", () => {
        const wide = pictureBox(1000, 1000, 0, STANDARD_CARD_SIZE);
        expect(wide.h).toBe(1000);
        expect(wide.w / wide.h).toBeCloseTo(STANDARD_CARD_SIZE.widthMm / STANDARD_CARD_SIZE.heightMm, 6);
        expect(wide.x).toBeCloseTo((1000 - wide.w) / 2, 6);
        const tall = pictureBox(630, 1000, 0, STANDARD_CARD_SIZE);
        expect(tall.w).toBe(630);
        expect(tall.y).toBeCloseTo((1000 - tall.h) / 2, 6);
    });
});

describe("groupBins", () => {
    it("merges near colours and keeps far ones apart", () => {
        const r = groupBins([
            { n: 10, r: 10 * 100, g: 10 * 100, b: 10 * 100 },
            { n: 8, r: 8 * 110, g: 8 * 105, b: 8 * 100 },
            { n: 15, r: 15 * 250, g: 0, b: 0 },
        ], 33);
        expect(r.groups).toHaveLength(2);
        expect(r.coverage).toBeCloseTo(18 / 33, 6);
        expect(r.rgb[0]).toBeGreaterThan(100);
        expect(r.rgb[0]).toBeLessThan(110);
    });
});
