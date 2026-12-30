import { describe, it, expect } from "vitest";
import { testSheetSites, type PrinterModel } from "@/helpers/duplex/model";
import { exaggerationFor } from "./format";
import { ALIGNED_MM, gridCorners, lensZoom, maxGapMm, planLens, worstCorner } from "./lens";
import { verdictFor } from "./verdict";

const A4 = { widthMm: 210, heightMm: 297 };
const A4L = { widthMm: 297, heightMm: 210 };
const LETTER = { widthMm: 215.9, heightMm: 279.4 };
const DEG = Math.PI / 180;
const model = (tx: number, ty: number, deg = 0): PrinterModel => ({ tx, ty, th: deg * DEG, ex: 0, ey: 0 });
/** The owner's printer after his first real print */
const OWNER = model(1.25, 0, -0.07);

describe("the lens of the result figure", () => {
    it("points at the grid corner where the back is furthest from the front", () => {
        // A pure shift is the same everywhere: the bottom right corner, which has no badge
        const pure = worstCorner(model(1.25, 0), A4);
        expect(pure.front).toEqual(gridCorners(A4)[0].at);
        expect(pure.gapMm).toBeCloseTo(1.25, 6);
        // With a turn the corner that moved most wins, and the gap includes the turn
        const turned = worstCorner(model(2.5, -1.5, 0.35), A4);
        expect(turned.front).toEqual(gridCorners(A4)[3].at);
        expect(turned.gapMm).toBeGreaterThan(Math.hypot(2.5, 1.5));
        expect(worstCorner(OWNER, A4).gapMm).toBeCloseTo(1.42, 1);
    });

    it("zooms so the gap shows at 10 to 16 pixels, with round factors", () => {
        const k = 236 / 210;
        expect(lensZoom(1.25, k)).toBe(10);
        for (const gap of [0.3, 0.6, 1, 1.42, 2, 3.85, 6]) {
            const z = lensZoom(gap, k);
            expect([2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50]).toContain(z);
            expect(gap * k * z).toBeGreaterThanOrEqual(10);
            expect(gap * k * z).toBeLessThanOrEqual(16);
        }
        // Very large or tiny gaps keep a sensible limit
        expect(lensZoom(20, k)).toBe(2);
        expect(lensZoom(0.13, k)).toBe(50);
        expect(lensZoom(0, k)).toBe(10);
    });

    it("never covers a badge or leaves the sheet, portrait and landscape", () => {
        const cases = [OWNER, model(2.5, -1.5, 0.35), model(-1, 2, -0.3), model(0, 0), model(-3, -3, 0.45), model(9.5, -1)];
        for (const [page, width] of [[A4, 236], [LETTER, 236], [A4L, 250]] as const) {
            const k = width / page.widthMm;
            const badges = testSheetSites(page).map((s) => ({ x: s.badge.x * k, y: s.badge.y * k }));
            for (const m of cases) {
                const p = planLens(m, page, width, 22);
                const W = page.widthMm * k;
                const H = page.heightMm * k;
                expect(p.center.x - p.radius).toBeGreaterThanOrEqual(0);
                expect(p.center.y - p.radius).toBeGreaterThanOrEqual(0);
                expect(p.center.x + p.radius).toBeLessThanOrEqual(W);
                expect(p.center.y + p.radius).toBeLessThanOrEqual(H);
                for (const b of badges) expect(Math.hypot(b.x - p.center.x, b.y - p.center.y)).toBeGreaterThan(p.radius + 13);
                const { x, y, w, h } = p.label;
                expect(x).toBeGreaterThanOrEqual(0);
                expect(x + w).toBeLessThanOrEqual(W);
                expect(y).toBeGreaterThanOrEqual(0);
                expect(y + h).toBeLessThanOrEqual(H);
                for (const b of badges) {
                    const nx = Math.max(x, Math.min(b.x, x + w));
                    const ny = Math.max(y, Math.min(b.y, y + h));
                    expect(Math.hypot(b.x - nx, b.y - ny)).toBeGreaterThan(10);
                }
            }
        }
    });

    it("a back that lines up is said to line up", () => {
        expect(planLens(model(0, 0), A4, 236, 8).aligned).toBe(true);
        expect(planLens(model(0.05, 0.05), A4, 236, 8).aligned).toBe(true);
        expect(planLens(OWNER, A4, 236, 8).aligned).toBe(false);
        expect(maxGapMm(model(0.08, 0), A4)).toBeLessThan(ALIGNED_MM);
    });
});

describe("the verdict under the facts", () => {
    it("small, usual, aligned, with the thresholds of the soft notes", () => {
        expect(verdictFor(OWNER, A4, "automatic", false)).toBe("usual");
        expect(verdictFor(model(2.5, -1.5, 0.35), A4, "automatic", false)).toBe("usual");
        expect(verdictFor(model(0.5, 0.25), A4, "automatic", false)).toBe("small");
        expect(verdictFor(model(0, 0), A4, "automatic", false)).toBe("aligned");
        // Beyond 4 mm or 0.5 degrees a soft note speaks for automatic printers: no verdict
        expect(verdictFor(model(4.5, 0), A4, "automatic", false)).toBeNull();
        expect(verdictFor(model(1, 0, 0.6), A4, "automatic", false)).toBeNull();
        // Manual two-sided has no note for a large shift: the verdict says it is common
        expect(verdictFor(model(4.5, 0), A4, "manual", false)).toBe("manual-large");
        // When readings disagree or a size is implausible the warning leads
        expect(verdictFor(OWNER, A4, "automatic", true)).toBeNull();
        expect(verdictFor(null, A4, "automatic", false)).toBeNull();
    });
});

describe("the small figures", () => {
    it("draw the shift 4 times larger, less when it would leave the figure", () => {
        expect(exaggerationFor([OWNER], A4)).toBe(4);
        expect(exaggerationFor([model(9.5, -1)], A4)).toBe(1);
        expect(exaggerationFor([model(5, 0)], A4)).toBe(3);
        expect(exaggerationFor([null], A4)).toBe(4);
    });
});
