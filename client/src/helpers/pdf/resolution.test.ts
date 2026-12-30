import { describe, it, expect } from "vitest";
import {
    aboutDpi, dpiOptions, formatBytes, formatDuration, formatElapsed, formatRemaining,
    preparedExportDpi, resolutionsToTry, DPI_STEPS, MAX_DPI, PREPARED_EXPORT_MAX_DPI,
    facePixelsAt, fillWorkingDpis, projectPreparedDpi, rendersWhole, WHOLE_FACE_MAX_PIXELS, PREPARED_BLEED_ALLOWANCE_MM,
    displayDpiFor, mayPrepareAlso, PREPARED_PIXELS_AT_ONCE,
} from "./resolution";

describe("dpiOptions", () => {
    it("offers every resolution up to 4400 on every device, none disabled", () => {
        const opts = dpiOptions(900);
        expect(opts.map((o) => o.value)).toEqual([300, 600, 900, 1200, 1800, 2400, 3600, 4400]);
        expect(opts.find((o) => o.value === 900)?.label).toBe("900 (Sharp)");
        expect(opts.find((o) => o.value === 4400)?.label).toBe("4400");
        expect(Object.keys(opts[0])).toEqual(["value", "label"]);
        expect(DPI_STEPS[DPI_STEPS.length - 1]).toBe(MAX_DPI);
    });
    it("keeps an older custom value visible", () => {
        expect(dpiOptions(1400).map((o) => o.value)).toEqual([300, 600, 900, 1200, 1400, 1800, 2400, 3600, 4400]);
    });
});

describe("resolutions", () => {
    it("prepares background images at most at the cap", () => {
        expect(preparedExportDpi(900)).toBe(900);
        expect(preparedExportDpi(3600)).toBe(PREPARED_EXPORT_MAX_DPI);
    });
    it("prepares a standard card as it always did, whatever its bleed", () => {
        const standard = { cardWidthMm: 63, cardHeightMm: 88 };
        for (const dpi of DPI_STEPS) expect(projectPreparedDpi({ dpi, ...standard })).toBe(Math.min(dpi, 1200));
        // The widest bleed of the panel on a standard card at 1200 dpi is still one piece
        const widest = { widthMm: 63 + 2 * PREPARED_BLEED_ALLOWANCE_MM, heightMm: 88 + 2 * PREPARED_BLEED_ALLOWANCE_MM };
        expect(facePixelsAt(1200, widest)).toBe(3921 * 5102);
        expect(facePixelsAt(1200, widest)).toBeLessThan(WHOLE_FACE_MAX_PIXELS);
        expect(rendersWhole(3921, 5102)).toBe(true);
        expect(fillWorkingDpis({ widthMm: 69.35, heightMm: 94.35 })).toEqual([1200, 900, 600]);
    });
    it("prepares a card too large for one piece at the highest resolution at which it is one", () => {
        // Every preset but the tallest keeps the chosen resolution
        expect(projectPreparedDpi({ dpi: 1200, cardWidthMm: 63.5, cardHeightMm: 88.9 })).toBe(1200);
        expect(projectPreparedDpi({ dpi: 1200, cardWidthMm: 59, cardHeightMm: 91 })).toBe(1200);
        expect(projectPreparedDpi({ dpi: 1200, cardWidthMm: 70, cardHeightMm: 120 })).toBe(900);
        expect(projectPreparedDpi({ dpi: 900, cardWidthMm: 70, cardHeightMm: 120 })).toBe(900);
        // A card that fills an A4 sheet
        expect(projectPreparedDpi({ dpi: 1200, cardWidthMm: 208, cardHeightMm: 295 })).toBe(300);
        expect(projectPreparedDpi({ dpi: 300, cardWidthMm: 208, cardHeightMm: 295 })).toBe(300);
        // A tiny one is never the reason for a lower resolution
        expect(projectPreparedDpi({ dpi: 4400, cardWidthMm: 10, cardHeightMm: 10 })).toBe(1200);
        // Never above the export resolution
        expect(preparedExportDpi(300, { widthMm: 150, heightMm: 200 })).toBe(300);
    });
    it("goes as low as a face needs to be prepared in one piece", () => {
        // A card that fills an A2 sheet: 34.8 million pixels at 300 DPI
        const a2 = { cardWidthMm: 418, cardHeightMm: 592 };
        expect(facePixelsAt(300, { widthMm: 420, heightMm: 594 })).toBeGreaterThan(WHOLE_FACE_MAX_PIXELS);
        for (const dpi of DPI_STEPS) {
            const prepared = projectPreparedDpi({ dpi, ...a2 });
            expect(prepared).toBe(200);
            expect(facePixelsAt(prepared, { widthMm: 418 + 2 * PREPARED_BLEED_ALLOWANCE_MM, heightMm: 592 + 2 * PREPARED_BLEED_ALLOWANCE_MM })).toBeLessThanOrEqual(WHOLE_FACE_MAX_PIXELS);
        }
        // The largest card there is: a square metre
        expect(projectPreparedDpi({ dpi: 300, cardWidthMm: 1000, cardHeightMm: 1000 })).toBe(100);
        expect(projectPreparedDpi({ dpi: 4400, cardWidthMm: 1000, cardHeightMm: 1000 })).toBe(100);
        // Whatever the size, the prepared face is one piece
        for (const side of [300, 450, 700, 1000]) {
            const prepared = projectPreparedDpi({ dpi: 1200, cardWidthMm: side, cardHeightMm: side });
            expect(facePixelsAt(prepared, { widthMm: side + 20, heightMm: side + 20 })).toBeLessThanOrEqual(WHOLE_FACE_MAX_PIXELS);
            expect(prepared).toBeGreaterThanOrEqual(25);
        }
    });
    it("renders in tiles what is too large for one piece, the fill at a resolution that is one", () => {
        expect(rendersWhole(4961, 7016)).toBe(false);
        expect(rendersWhole(5000, 5000)).toBe(true);
        const a4 = { widthMm: 210, heightMm: 297 };
        expect(fillWorkingDpis(a4)).toEqual([300, 150, 75]);
        expect(fillWorkingDpis({ widthMm: 152, heightMm: 202 })).toEqual([600]);
        expect(fillWorkingDpis({ widthMm: 72, heightMm: 122 })).toEqual([1200, 900, 600]);
        // Each is one piece, and below the resolution at which the face stopped being one
        for (const face of [a4, { widthMm: 152, heightMm: 202 }, { widthMm: 420, heightMm: 594 }]) {
            for (const d of fillWorkingDpis(face)) expect(facePixelsAt(d, face)).toBeLessThanOrEqual(WHOLE_FACE_MAX_PIXELS);
        }
    });
    it("shows a picture at 300 DPI, or at the resolution it is prepared at when that is lower", () => {
        for (const prepared of [300, 600, 900, 1200]) expect(displayDpiFor(prepared)).toBe(300);
        expect(displayDpiFor(200)).toBe(200);
        expect(displayDpiFor(100)).toBe(100);
        expect(displayDpiFor(900, 150)).toBe(150);
    });
    it("prepares standard faces eight at a time and larger ones fewer", () => {
        const standard1200 = facePixelsAt(1200, { widthMm: 65, heightMm: 90 });
        expect(8 * standard1200).toBeLessThanOrEqual(PREPARED_PIXELS_AT_ONCE);
        for (let running = 0; running < 8; running++) expect(mayPrepareAlso(running, running * standard1200, standard1200)).toBe(true);
        // The largest face prepared in one piece: four at a time
        expect(mayPrepareAlso(3, 3 * WHOLE_FACE_MAX_PIXELS, WHOLE_FACE_MAX_PIXELS)).toBe(true);
        expect(mayPrepareAlso(4, 4 * WHOLE_FACE_MAX_PIXELS, WHOLE_FACE_MAX_PIXELS)).toBe(false);
        // Nothing waits for nothing
        expect(mayPrepareAlso(0, 0, 10 * PREPARED_PIXELS_AT_ONCE)).toBe(true);
    });
    it("tries lower resolutions for real, one step at a time", () => {
        expect(resolutionsToTry(3600)).toEqual([3600, 2400, 1800, 1200, 900, 600, 300]);
        expect(resolutionsToTry(300)).toEqual([300]);
    });
    it("rounds a resolution the way people say it", () => {
        expect(aboutDpi(298)).toBe(300);
        expect(aboutDpi(642)).toBe(650);
        expect(aboutDpi(1187)).toBe(1200);
        expect(aboutDpi(10)).toBe(50);
    });
});

describe("formatting", () => {
    it("sizes, with a dot for decimals", () => {
        expect(formatBytes(500)).toBe("1 KB");
        expect(formatBytes(5.25 * 1024 * 1024)).toBe("5.3 MB");
        expect(formatBytes(250 * 1024 * 1024)).toBe("250 MB");
        expect(formatBytes(1.5 * 1024 * 1024 * 1024)).toBe("1.5 GB");
    });
    it("estimated durations", () => {
        expect(formatDuration(42)).toBe("40 seconds");
        expect(formatDuration(2)).toBe("5 seconds");
        expect(formatDuration(600)).toBe("10 minutes");
        expect(formatDuration(3 * 3600)).toBe("3.0 hours");
    });
    it("elapsed time", () => {
        expect(formatElapsed(8_400)).toBe("8 s");
        expect(formatElapsed(72_000)).toBe("1 min 12 s");
        expect(formatElapsed(3_900_000)).toBe("1 h 5 min");
    });
    it("time left", () => {
        expect(formatRemaining(4)).toBe("a few seconds left");
        expect(formatRemaining(42)).toBe("about 40 s left");
        expect(formatRemaining(190)).toBe("about 3 min left");
        expect(formatRemaining(7300)).toBe("about 2 h 2 min left");
    });
});
