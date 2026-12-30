import { describe, it, expect } from "vitest";
import { cutWhereClear, isClearAt, outsideBoxes, type ClearAreas, type Point } from "./clearAreas";
import { generatePerCardGuide, linesOfCommands, rectangleLine } from "./cutGuideUtils";

/** A card of 63 x 88 with 1 of bleed, in cells of a quarter: clear where `clear` says (from the card's top left corner) */
const FACE = { x: -1, y: -1, w: 65, h: 90 };
function areas(clear: (x: number, y: number) => boolean): ClearAreas {
    const width = 260, height = 360, bits = new Uint8Array((width * height) / 8);
    for (let i = 0; i < width * height; i++) {
        if (clear(((i % width) + 0.5) / 4 - 1, (Math.floor(i / width) + 0.5) / 4 - 1)) bits[i >> 3] |= 1 << (i & 7);
    }
    return { width, height, bits };
}
const token = areas((x, y) => Math.hypot(x - 31.5, y - 44) > 29);
const notch = areas((x, y) => x > 25 && x < 38 && y < 8);
const window = areas((x, y) => x > 20 && x < 40 && y > 20 && y < 40);
const cut = (lines: readonly (readonly Point[])[], a: ClearAreas) => cutWhereClear(lines, (x, y) => isClearAt(a, FACE, x, y), 0.1);
const corners = linesOfCommands(generatePerCardGuide(63, 88, 2.5, 0.26, "corners", "outside", 6.25));
const rounded = linesOfCommands(generatePerCardGuide(63, 88, 2.5, 0.26, "rounded-corners", "outside", 6.25));
const rectangle = [rectangleLine(-0.13, -0.13, 63.26, 88.26, 0)];
const length = (lines: readonly (readonly Point[])[]) => lines.reduce((sum, line) => sum + line.slice(1).reduce((s, [x, y], i) => s + Math.hypot(x - line[i][0], y - line[i][1]), 0), 0);

describe("isClearAt", () => {
    it("says what the picture is at a place, and beside it what its edge is", () => {
        expect(isClearAt(token, FACE, 1, 1)).toBe(true);
        expect(isClearAt(token, FACE, 31.5, 44)).toBe(false);
        expect(isClearAt(token, FACE, -5, 44)).toBe(true);
        expect(isClearAt(notch, FACE, 31, -3)).toBe(true);
        expect(isClearAt(notch, FACE, 5, -3)).toBe(false);
    });
});

describe("cutWhereClear", () => {
    it("leaves nothing of a round token's corner guides", () => {
        expect(corners.length).toBeGreaterThan(0);
        expect(cut(corners, token)).toEqual([]);
        expect(cut(rounded, token)).toEqual([]);
    });

    it("interrupts a rectangle at a notch, and only there", () => {
        const left = cut(rectangle, notch)!;
        expect(length(rectangle)).toBeCloseTo(2 * (63.26 + 88.26), 3);
        expect(length(left)).toBeCloseTo(length(rectangle) - 13, 0);
        // It ends at the notch's sides, on the guide's own line
        const top = left.flat().filter(([, y]) => y === -0.13).map(([x]) => x).sort((a, b) => a - b);
        expect(top).toHaveLength(4);
        expect(top[1]).toBeCloseTo(25, 0);
        expect(top[2]).toBeCloseTo(38, 0);
    });

    it("says that a guide is whole where the clear part is elsewhere, so that it stays as it was", () => {
        for (const lines of [corners, rounded, rectangle]) {
            expect(cut(lines, window)).toBeNull();
            expect(cut(lines, areas(() => false))).toBeNull();
        }
        expect(cut(corners, notch)).toBeNull();
    });
});

describe("rectangleLine", () => {
    it("goes round the rectangle once, by its corners or their arcs", () => {
        expect(rectangleLine(0, 0, 10, 20, 0)).toEqual([[5, 0], [10, 0], [10, 20], [0, 20], [0, 0], [5, 0]]);
        expect(length([rectangleLine(0, 0, 10, 20, 2)])).toBeCloseTo(60 - 16 + 4 * Math.PI, 1);
    });
});

describe("outsideBoxes", () => {
    it("stops a page's lines at the box, as an opaque picture on them would", () => {
        const box = { x: 10, y: 10, w: 20, h: 30 };
        expect(outsideBoxes([{ x: 12, y: 0, w: 1, h: 100 }], [box])).toEqual([{ x: 12, y: 0, w: 1, h: 10 }, { x: 12, y: 40, w: 1, h: 60 }]);
        expect(outsideBoxes([{ x: 0, y: 15, w: 100, h: 1 }], [box, { x: 30, y: 10, w: 20, h: 30 }])).toEqual([{ x: 0, y: 15, w: 10, h: 1 }, { x: 50, y: 15, w: 50, h: 1 }]);
    });

    it("leaves the others as they are", () => {
        const lines = [{ x: 0, y: 5, w: 100, h: 1 }, { x: 9, y: 0, w: 1, h: 100 }];
        expect(outsideBoxes(lines, [{ x: 10, y: 10, w: 20, h: 30 }])).toEqual(lines);
        expect(outsideBoxes(lines, [])).toEqual(lines);
    });
});
