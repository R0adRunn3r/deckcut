import { describe, it, expect } from "vitest";
import { fitStalePicture, STALE_SHAPE_TOLERANCE } from "./staleFit";

/** Display pictures are 300 DPI: a standard face with 1 mm of bleed is 768 x 1063, a Tarot one 850 x 1441 */
const STANDARD_FACE = [768, 1063] as const;
/** The Tarot cell on screen at 96 px per inch: 72 x 122 mm */
const TAROT_BOX = [272.13, 461.1] as const;

describe("a picture prepared for another card geometry", () => {
    it("is laid edge to edge when it is the box's shape (the picture prepared for this geometry)", () => {
        expect(fitStalePicture(850, 1441, ...TAROT_BOX, "cover")).toBeNull();
        expect(fitStalePicture(768, 1063, 245.67, 340.16, "contain")).toBeNull();
        // The rounding of a small face's pixel size is not another shape: 12 x 14 mm at 300 DPI is 142 x 165
        expect(fitStalePicture(142, 165, 45.35, 52.91, "cover")).toBeNull();
        expect(Math.abs((142 / 165) / (12 / 14) - 1)).toBeLessThan(STALE_SHAPE_TOLERANCE);
    });

    it("covers the new box in proportion, centred, its overflow left out", () => {
        const fit = fitStalePicture(...STANDARD_FACE, ...TAROT_BOX, "cover")!;
        expect(fit.place).toEqual({ x: 0, y: 0, width: TAROT_BOX[0], height: TAROT_BOX[1] });
        // The part drawn has the box's shape: nothing is stretched
        expect(fit.frame.width / fit.frame.height).toBeCloseTo(TAROT_BOX[0] / TAROT_BOX[1], 9);
        // A standard face is wider than a Tarot card: its whole height is used, the sides left out equally
        expect(fit.frame.height).toBe(1063);
        expect(fit.frame.y).toBe(0);
        expect(fit.frame.width).toBeCloseTo(1063 * (TAROT_BOX[0] / TAROT_BOX[1]), 6);
        expect(fit.frame.x).toBeCloseTo((768 - fit.frame.width) / 2, 9);
        // The other way: a Tarot face on a standard card keeps its width
        const back = fitStalePicture(850, 1441, 245.67, 340.16, "cover")!;
        expect(back.frame.width).toBe(850);
        expect(back.frame.y).toBeCloseTo((1441 - back.frame.height) / 2, 9);
        expect(back.frame.width / back.frame.height).toBeCloseTo(245.67 / 340.16, 9);
    });

    it("fits inside the new box in proportion, centred, when the project shows pictures whole", () => {
        const fit = fitStalePicture(...STANDARD_FACE, ...TAROT_BOX, "contain")!;
        expect(fit.frame).toEqual({ x: 0, y: 0, width: 768, height: 1063 });
        expect(fit.place.width / fit.place.height).toBeCloseTo(768 / 1063, 9);
        expect(fit.place.width).toBeCloseTo(TAROT_BOX[0], 9);
        expect(fit.place.x).toBeCloseTo(0, 9);
        expect(fit.place.y).toBeCloseTo((TAROT_BOX[1] - fit.place.height) / 2, 9);
        expect(fit.place.height).toBeLessThan(TAROT_BOX[1]);
    });

    it("never stretches, whatever the two shapes", () => {
        for (const [pw, ph] of [[768, 1063], [1063, 768], [900, 900], [142, 1000]]) {
            for (const [bw, bh] of [[272, 461], [340, 246], [300, 300], [45, 45]]) {
                for (const mode of ["cover", "contain"] as const) {
                    const fit = fitStalePicture(pw, ph, bw, bh, mode);
                    if (!fit) { expect(Math.abs((pw / ph) / (bw / bh) - 1)).toBeLessThanOrEqual(STALE_SHAPE_TOLERANCE); continue; }
                    expect((fit.frame.width / fit.frame.height) / (fit.place.width / fit.place.height)).toBeCloseTo(1, 9);
                    // Within the picture and within the box
                    expect(fit.frame.x).toBeGreaterThanOrEqual(-1e-9);
                    expect(fit.frame.x + fit.frame.width).toBeLessThanOrEqual(pw + 1e-9);
                    expect(fit.place.y + fit.place.height).toBeLessThanOrEqual(bh + 1e-9);
                }
            }
        }
        expect(fitStalePicture(0, 100, 10, 10, "cover")).toBeNull();
        expect(fitStalePicture(100, 100, 0, 10, "contain")).toBeNull();
    });
});
