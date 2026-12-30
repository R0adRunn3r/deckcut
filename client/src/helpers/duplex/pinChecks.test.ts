import { describe, it, expect } from "vitest";
import { NO_CORRECTION, correctionMatrix, exactTestReadings, roundReadings, type PrinterModel } from "./model";
import { summarizePinTries } from "./pinChecks";
import type { Correction, SiteReadings } from "./types";

const A4 = { widthMm: 210, heightMm: 297 };
const ZERO: SiteReadings = { A: [0, 0], B: [0, 0], C: [0, 0] };

/** Readings a pin would give on a test sheet carrying `c`, printed by `truth`. */
function pinRead(truth: PrinterModel, c: Correction): SiteReadings {
    return roundReadings(exactTestReadings(truth, A4, correctionMatrix(c, A4)));
}

describe("summarizePinTries", () => {
    it("is null until a sheet is fully read", () => {
        expect(summarizePinTries([], A4)).toBeNull();
        expect(summarizePinTries([{ correction: NO_CORRECTION, readings: { A: [0, null], B: [0, 0], C: [0, 0] } }], A4)).toBeNull();
    });

    it("a steady printer does not vary; the best sheet is the one closest to 0", () => {
        const truth: PrinterModel = { tx: 1.5, ty: -1, th: 0, ex: 0, ey: 0 };
        const off: Correction = { ...NO_CORRECTION, shiftXmm: -1, shiftYmm: 1 };
        const good: Correction = { ...NO_CORRECTION, shiftXmm: -1.5, shiftYmm: 1 };
        const tries = [
            { correction: off, readings: pinRead(truth, off) },
            { correction: good, readings: pinRead(truth, good) },
        ];
        expect(tries[1].readings).toEqual(ZERO);
        const s = summarizePinTries(tries, A4)!;
        expect(s.varies).toBe(false);
        expect(s.stuck).toBe(false);
        expect(s.best).toBe(1);
        expect(s.bestMeanMm).toBe(0);
        expect(s.spreadMm).toBeLessThan(0.3);
    });

    it("a printer that lands 1 mm apart on two sheets varies", () => {
        const c: Correction = { ...NO_CORRECTION, shiftXmm: -1.5 };
        const a = pinRead({ tx: 1.5, ty: 0, th: 0, ex: 0, ey: 0 }, c);
        const b = pinRead({ tx: 2.5, ty: 0, th: 0, ex: 0, ey: 0 }, c);
        const s = summarizePinTries([{ correction: c, readings: a }, { correction: c, readings: b }], A4)!;
        expect(s.varies).toBe(true);
        expect(s.stuck).toBe(true);
        expect(s.spreadMm).toBeCloseTo(1, 1);
        expect(s.best).toBe(0);
    });

    it("three sheets are enough to stop", () => {
        const c = NO_CORRECTION;
        const r: SiteReadings = { A: [0.5, 0], B: [0.5, 0], C: [0.5, 0] };
        const s = summarizePinTries([{ correction: c, readings: r }, { correction: c, readings: r }, { correction: c, readings: r }], A4)!;
        expect(s.varies).toBe(false);
        expect(s.stuck).toBe(true);
        expect(s.bestMeanMm).toBeCloseTo(0.25, 6);
    });
});
