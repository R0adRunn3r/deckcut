import { describe, it, expect } from "vitest";
import {
    NO_CORRECTION, RULES, affineToModel, backPageMatrix, checkCombSites, checkReadings, checkSheetGrid, correctionMatrix,
    correctionToModel, displacement, estimateFromPartial, exactFineReadings, exactTestReadings, finePassed, fitPrinter,
    fitTestReadings, landing, modelAffine, modelToCorrection, preShiftFor, refineCorrection, roundReadings, sheetsFitPage,
    summarizeAttempts, testReadingSites, testSheetMap, type PrinterModel,
} from "./model";
import { apply, compose, invert, mirrorAxisFor, mirrorMap } from "./geometry";
import type { SiteReadings } from "./types";

const A4 = { widthMm: 210, heightMm: 297 };
const LETTER = { widthMm: 215.9, heightMm: 279.4 };
const DEG = Math.PI / 180;

/** simulate_lamp.py "typical": 1.5 mm right, 0.9 mm up, 0.20 degrees clockwise, +0.15 % / -0.20 % */
const TYPICAL: PrinterModel = { tx: 1.5, ty: -0.9, th: 0.2 * DEG, ex: 0.0015, ey: -0.002 };
/** The rounded readings of that case: 1.5R 1.0U 2.0R 0.5U 1.0R 1.5U */
const TYPICAL_READ: SiteReadings = { A: [1.5, -1.0], B: [2.0, -0.5], C: [1.0, -1.5] };

describe("reading sites", () => {
    it("match the table of spec section 6", () => {
        const pts = (p: typeof A4) => testReadingSites(p).map((s) => [s.site, s.axis, +s.x.toFixed(1), +s.y.toFixed(1)]);
        expect(pts(A4)).toEqual([
            ["A", "across", 40, 52], ["A", "updown", 22, 70],
            ["B", "across", 162, 52], ["B", "updown", 184, 70],
            ["C", "across", 40, 257], ["C", "updown", 22, 235],
        ]);
        expect(pts(LETTER)).toEqual([
            ["A", "across", 40, 52], ["A", "updown", 22, 70],
            ["B", "across", 167.9, 52], ["B", "updown", 189.9, 70],
            ["C", "across", 40, 239.4], ["C", "updown", 22, 217.4],
        ]);
    });

    it("check sheet: 3 x 3 frames on A4 and Letter, 4 x 2 on landscape A4, none on A5", () => {
        const a4 = checkSheetGrid(A4)!;
        expect([a4.cols, a4.rows, a4.gx, a4.gy]).toEqual([3, 3, 10.5, 16.5]);
        const letter = checkSheetGrid(LETTER)!;
        expect([letter.cols, letter.rows]).toEqual([3, 3]);
        expect(letter.gy).toBeCloseTo(7.7, 9);
        const land = checkSheetGrid({ widthMm: 297, heightMm: 210 })!;
        expect([land.cols, land.rows, land.B, land.C]).toEqual([4, 2, 3, 4]);
        expect(checkSheetGrid({ widthMm: 148, heightMm: 210 })).toBeNull();
        expect(sheetsFitPage({ widthMm: 148, heightMm: 210 })).toBe(false);
        expect(sheetsFitPage({ widthMm: 297, heightMm: 210 })).toBe(true);
        expect(sheetsFitPage({ widthMm: 279.4, heightMm: 215.9 })).toBe(true);
        expect(sheetsFitPage({ widthMm: 215.9, heightMm: 279.4 })).toBe(true);
        // Near-square custom pages are too short for the test sheet's layout
        expect(sheetsFitPage({ widthMm: 210, heightMm: 250 })).toBe(false);
        expect(sheetsFitPage({ widthMm: 250, heightMm: 210 })).toBe(false);
    });

    it("fine combs sit where the prototype puts them", () => {
        const c = checkCombSites(A4);
        expect(c[0]).toEqual({ site: "A", axis: "across", x: 10.5 + 31.5, y: 16.5 + 17 });
        expect(c[3]).toEqual({ site: "B", axis: "updown", x: 10.5 + 126 + 63 - 9, y: 16.5 + 60 });
        expect(c[4]).toEqual({ site: "C", axis: "across", x: 10.5 + 31.5, y: 16.5 + 176 + 88 - 12 });
    });
});

describe("first pass fit", () => {
    it("exact readings of the typical printer are those of simulate_lamp.py", () => {
        const r = exactTestReadings(TYPICAL, A4);
        expect(r.A[0]).toBeCloseTo(1.7360821119137029, 9);
        expect(r.A[1]).toBeCloseTo(-1.038473931388097, 9);
        expect(r.B[0]).toBeCloseTo(1.92057162394633, 9);
        expect(r.C[1]).toBeCloseTo(-1.3664664676131792, 9);
        expect(roundReadings(r)).toEqual(TYPICAL_READ);
    });

    it("gives the spec's numbers for the typical case", () => {
        const fit = fitTestReadings(TYPICAL_READ, A4)!;
        // The printer: 1.52 right, 1.00 up, 0.15 degrees clockwise, +0.39 % / -0.32 %, rms 0.02 mm
        expect(fit.model.tx).toBeCloseTo(1.5189297568994795, 9);
        expect(fit.model.ty).toBeCloseTo(-0.9978606355340391, 9);
        expect(fit.model.th / DEG).toBeCloseTo(0.15400512004936218, 9);
        expect(fit.model.ex * 100).toBeCloseTo(0.388926736062678, 9);
        expect(fit.model.ey * 100).toBeCloseTo(-0.3225941762466142, 9);
        expect(fit.rmsMm).toBeCloseTo(0.023753962482447117, 9);
        expect(fit.residuals.map((r) => +r.toFixed(4) + 0)).toEqual([0.0255, 0.0323, 0, -0.0323, -0.0255, 0]);
        // What Deckcut applies to the backs: the opposite
        expect(fit.correction.shiftXmm).toBeCloseTo(-1.519, 3);
        expect(fit.correction.shiftYmm).toBeCloseTo(0.998, 3);
        expect(fit.correction.turnDeg).toBeCloseTo(-0.154, 3);
        expect(fit.correction.sizeXpct).toBeCloseTo(-0.389, 3);
        expect(fit.correction.sizeYpct).toBeCloseTo(0.323, 3);
    });

    it("recovers any printer from unrounded readings, to second order", () => {
        // A reading is taken where the landed line crosses the tick band, not at
        // the nominal site: the difference is about turn x shift (0.02 mm here)
        const truth: PrinterModel = { tx: -2.3, ty: 3.1, th: -0.4 * DEG, ex: -0.004, ey: 0.0025 };
        for (const page of [A4, LETTER, { widthMm: 297, heightMm: 210 }]) {
            const fit = fitTestReadings(exactTestReadings(truth, page), page)!;
            expect(Math.abs(fit.model.tx - truth.tx)).toBeLessThan(0.03);
            expect(Math.abs(fit.model.ty - truth.ty)).toBeLessThan(0.03);
            expect(Math.abs(fit.model.th - truth.th) / DEG).toBeLessThan(0.002);
            expect(Math.abs(fit.model.ex - truth.ex)).toBeLessThan(0.0002);
            expect(Math.abs(fit.model.ey - truth.ey)).toBeLessThan(0.0002);
            expect(fit.rmsMm).toBeLessThan(0.02);
        }
    });

    it("needs all six readings in range", () => {
        expect(fitTestReadings({ ...TYPICAL_READ, B: [null, -0.5] }, A4)).toBeNull();
        expect(fitTestReadings({ ...TYPICAL_READ, B: [8.5, -0.5] }, A4)).toBeNull();
    });

    it("a sheet shifted on purpose brings a far printer back on the scales", () => {
        const truth: PrinterModel = { tx: 10.2, ty: -1, th: 0.1 * DEG, ex: 0.001, ey: 0 };
        const plain = exactTestReadings(truth, A4);
        expect(plain.A[0]!).toBeGreaterThan(8);
        const check = checkReadings(roundReadings(plain), A4);
        expect(check.outOfScale.map((o) => [o.site, o.axis, o.side])).toContainEqual(["A", "across", "right"]);
        const preShift = preShiftFor(check.outOfScale);
        expect(preShift).toEqual({ xMm: -8, yMm: 0 });
        const shifted = exactTestReadings(truth, A4, testSheetMap(A4, { preShift }));
        expect(Math.abs(shifted.A[0]!)).toBeLessThan(8);
        const fit = fitTestReadings(shifted, A4, { preShift })!;
        expect(Math.abs(fit.model.tx - 10.2)).toBeLessThan(0.01);
        expect(Math.abs(fit.model.th - truth.th) / DEG).toBeLessThan(0.001);
    });
});

describe("correction maps", () => {
    const params: PrinterModel = { tx: 1.2, ty: -0.7, th: 0.3 * DEG, ex: 0.002, ey: -0.003 };

    it("model and correction are opposite, and the affine form round-trips", () => {
        const c = modelToCorrection(params);
        expect(correctionToModel(c)).toEqual(expect.objectContaining({ tx: 1.2, ty: -0.7 }));
        const back = affineToModel(modelAffine(params, A4), A4);
        for (const k of ["tx", "ty", "th", "ex", "ey"] as const) expect(back[k]).toBeCloseTo(params[k], 12);
    });

    it("the drawn back lands exactly where it should (exact inverse, not first order)", () => {
        const g = correctionMatrix(modelToCorrection(params), A4);
        const f = modelAffine(params, A4);
        for (const [x, y] of [[0, 0], [210, 297], [17, 250], [105, 148.5]]) {
            const p = apply(compose(f, g), x, y);
            expect(p.x).toBeCloseTo(x, 10);
            expect(p.y).toBeCloseTo(y, 10);
        }
        expect(correctionMatrix(NO_CORRECTION, A4)).toEqual([1, 0, 0, 1, 0, 0]);
    });

    it("on the back page a long-edge flip changes the sign of shift x and turn, a short-edge flip of shift y and turn", () => {
        const c = { shiftXmm: 1, shiftYmm: 2, turnDeg: 0.25, sizeXpct: 0.3, sizeYpct: -0.2 };
        const front = correctionMatrix(c, A4);
        const long = backPageMatrix(c, A4, "x");
        const short = backPageMatrix(c, A4, "y");
        // Same as S g S^-1
        const sx = mirrorMap("x", 210, 297);
        expect(long).toEqual(compose(sx, compose(front, sx)));
        // Linear parts: scales equal, the turn terms change sign
        expect(long[0]).toBeCloseTo(front[0], 12);
        expect(long[3]).toBeCloseTo(front[3], 12);
        expect(long[1]).toBeCloseTo(-front[1], 12);
        expect(long[2]).toBeCloseTo(-front[2], 12);
        expect(short[1]).toBeCloseTo(-front[1], 12);
        // A pure shift: x flips sign on the long edge, y on the short edge
        const shift = { ...NO_CORRECTION, shiftXmm: 1.5, shiftYmm: -0.5 };
        expect(backPageMatrix(shift, A4, "x").slice(4)).toEqual([-1.5, -0.5]);
        expect(backPageMatrix(shift, A4, "y").slice(4)).toEqual([1.5, 0.5]);
        expect(invert(long)).toBeDefined();
    });

    it("long edge mirrors x on portrait pages and y on landscape pages", () => {
        expect(mirrorAxisFor("long", 210, 297)).toBe("x");
        expect(mirrorAxisFor("short", 210, 297)).toBe("y");
        expect(mirrorAxisFor("long", 297, 210)).toBe("y");
        expect(mirrorAxisFor("short", 297, 210)).toBe("x");
    });

    it("displacement and landing follow the model", () => {
        const d = displacement(params, A4, 105, 148.5);
        expect(d).toEqual({ dx: 1.2, dy: -0.7 });
        const p = landing(params, A4, 105, 148.5, 10);
        expect(p.x).toBeCloseTo(117, 9);
    });
});

describe("second pass", () => {
    const first = fitTestReadings(TYPICAL_READ, A4)!;

    it("fine pairs of the first check sheet, refined, reach the printer", () => {
        const fine = exactFineReadings(TYPICAL, first.correction, A4);
        expect(fine).toEqual({ A: [1, 0], B: [0, 0], C: [0, 1] });
        expect(finePassed(fine)).toBe(true);
        const refined = refineCorrection(first.correction, fine, A4)!;
        expect(exactFineReadings(TYPICAL, refined.correction, A4)).toEqual({ A: [0, 0], B: [0, 0], C: [0, 0] });
        // Composed exactly: continuous fine readings give the printer back to second order
        // (the composite of two five-parameter maps has a tiny shear the model leaves out)
        const g = correctionMatrix(first.correction, A4);
        const composite = compose(modelAffine(TYPICAL, A4), g);
        const values = checkCombSites(A4).map((s) => {
            const p = apply(composite, s.x, s.y);
            return s.axis === "across" ? p.x - s.x : p.y - s.y;
        });
        const exact = fitPrinter(values, checkCombSites(A4), A4, g)!;
        expect(Math.abs(exact.model.tx - TYPICAL.tx)).toBeLessThan(0.001);
        expect(Math.abs(exact.model.ty - TYPICAL.ty)).toBeLessThan(0.001);
        expect(Math.abs(exact.model.th - TYPICAL.th) / DEG).toBeLessThan(0.0005);
        expect(Math.abs(exact.model.ex - TYPICAL.ex)).toBeLessThan(0.00002);
        expect(Math.abs(exact.model.ey - TYPICAL.ey)).toBeLessThan(0.00002);
    });

    it("fails beyond one pair and keeps pairs within -5..5", () => {
        expect(finePassed({ A: [2, 0], B: [0, 0], C: [0, 0] })).toBe(false);
        expect(finePassed({ A: [0, null], B: [0, 0], C: [0, 0] })).toBe(false);
        const far = exactFineReadings({ ...TYPICAL, tx: 9 }, first.correction, A4);
        expect(far.A[0]).toBe(5);
    });

    it("spots a printer that varies from sheet to sheet, and the best sheet", () => {
        const c = first.correction;
        const steady = summarizeAttempts([
            { A: [1, 0], B: [0, 0], C: [0, 1], correction: c },
        ], A4)!;
        expect(steady.varies).toBe(false);
        expect(steady.stuck).toBe(false);
        const moving = summarizeAttempts([
            { A: [1, 0], B: [0, 0], C: [0, 1], correction: c },
            { A: [4, 3], B: [4, 3], C: [4, 3], correction: c },
        ], A4)!;
        expect(moving.varies).toBe(true);
        expect(moving.stuck).toBe(true);
        expect(moving.spreadMm).toBeGreaterThan(RULES.sheetSpreadMm);
        expect(moving.best).toBe(0);
        expect(moving.bestMeanMm).toBeCloseTo(0.5 * 0.25 * 2 / 6 * 2, 9);
        const three = summarizeAttempts([
            { A: [1, 0], B: [0, 0], C: [0, 1], correction: c },
            { A: [0, 0], B: [0, 1], C: [0, 0], correction: c },
            { A: [1, 1], B: [0, 0], C: [0, 0], correction: c },
        ], A4)!;
        expect(three.stuck).toBe(true);
        expect(three.best).toBe(1);
    });
});

describe("warning rules", () => {
    it("correct typical readings raise nothing (+0.39 % / -0.32 %, rms 0.02 mm)", () => {
        const check = checkReadings(TYPICAL_READ, A4);
        expect(check.ok).toBe(true);
        expect(check.problem).toBeNull();
        expect(check.implausibleSize).toEqual([]);
        expect(check.notes).toEqual([]);
    });

    it("B across read on the wrong side: size -2.9 %, the rule proposes exactly B across", () => {
        const wrong: SiteReadings = { ...TYPICAL_READ, B: [-2.0, -0.5] };
        const check = checkReadings(wrong, A4);
        expect(check.fit!.model.ex * 100).toBeCloseTo(-2.889761788527656, 6);
        expect(check.implausibleSize).toEqual(["x"]);
        expect(check.ok).toBe(false);
        expect(check.problem).toMatchObject({ code: "single-flip", site: "B", axis: "across", value: -2, suggested: 2 });
    });

    it("readings that no single flip explains: the farthest ones are marked", () => {
        const check = checkReadings({ A: [1.5, -1.0], B: [-3.0, 2.5], C: [4.0, -1.5] }, A4);
        expect(check.problem?.code).toBe("disagree");
        if (check.problem?.code === "disagree") expect(check.problem.worst.length).toBeGreaterThanOrEqual(2);
    });

    it("manual two-sided with a scaled page asks about Actual size", () => {
        // One page printed at about 97 %: every mark moves towards the centre
        const truth: PrinterModel = { tx: 0.5, ty: 0.5, th: 0, ex: -0.03, ey: -0.03 };
        const r = roundReadings(exactTestReadings(truth, A4));
        expect(checkReadings(r, A4, { mode: "manual" }).problem).toMatchObject({ code: "manual-size" });
        expect(checkReadings(r, A4, { mode: "automatic" }).problem?.code).toBe("disagree");
    });

    it("large shift (automatic only) and large turn are soft notes", () => {
        const truth: PrinterModel = { tx: 4.5, ty: 0.5, th: 0.6 * DEG, ex: 0, ey: 0 };
        const r = exactTestReadings(truth, A4);
        const auto = checkReadings(r, A4, { mode: "automatic" });
        expect(auto.ok).toBe(true);
        expect(auto.notes.map((n) => n.code)).toEqual(["large-shift", "large-turn"]);
        expect(checkReadings(r, A4, { mode: "manual" }).notes.map((n) => n.code)).toEqual(["large-turn"]);
    });

    it("incomplete readings and the live estimate", () => {
        const partial: SiteReadings = { A: [1.5, null], B: [2.0, -0.5], C: [null, null] };
        const check = checkReadings(partial, A4);
        expect(check.complete).toBe(false);
        expect(check.fit).toBeNull();
        expect(estimateFromPartial(partial, A4)).toEqual({ tx: 1.75, ty: -0.5, th: 0, ex: 0, ey: 0 });
        expect(estimateFromPartial({ A: [null, null], B: [null, null], C: [null, null] }, A4)).toBeNull();
        expect(estimateFromPartial(TYPICAL_READ, A4)!.tx).toBeCloseTo(1.519, 3);
    });

    it("the live estimate takes a deliberately shifted sheet into account", () => {
        const truth: PrinterModel = { tx: 9.5, ty: 0.5, th: 0, ex: 0, ey: 0 };
        const preShift = { xMm: -8, yMm: 0 };
        const shifted = roundReadings(exactTestReadings(truth, A4, testSheetMap(A4, { preShift })));
        const partial: SiteReadings = { A: [shifted.A[0], shifted.A[1]], B: [null, null], C: [null, null] };
        expect(estimateFromPartial(partial, A4, { preShift })).toEqual({ tx: 9.5, ty: 0.5, th: 0, ex: 0, ey: 0 });
        expect(estimateFromPartial(shifted, A4, { preShift })!.tx).toBeCloseTo(9.5, 1);
        // Without the shift the same readings would say the back barely moved
        expect(estimateFromPartial(partial, A4)!.tx).toBeCloseTo(1.5, 6);
    });
});
