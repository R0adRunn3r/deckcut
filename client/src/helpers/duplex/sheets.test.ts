import { describe, it, expect } from "vitest";
import { buildCheckSheet, buildTestSheet, checkSheetPages, checkSheetRoles, correctionSummary, testSheetPages, SheetSizeError } from "./sheets";
import { sheetPageContent, sheetPageToSvg, textWidthMm, wrapText, type DrawOp } from "./drawList";
import { NO_CORRECTION, backPageMatrix, testSheetSites } from "./model";
import { apply } from "./geometry";

const texts = (ops: DrawOp[]) => ops.filter((o): o is Extract<DrawOp, { kind: "text" }> => o.kind === "text");

describe("draw list", () => {
    it("measures Helvetica like the PDF viewer (standard metrics)", () => {
        // T 611 + O 778 + P 667 = 2056 / 1000 em at 22 pt, Helvetica-Bold
        expect(textWidthMm("TOP", 22, true)).toBeCloseTo(2.056 * 22 * 25.4 / 72, 9);
        expect(textWidthMm("left", 6)).toBeCloseTo((222 + 556 + 278 + 278) / 1000 * 6 * 25.4 / 72, 9);
        expect(wrapText("Hold it against a lamp, this side facing you.", 52, 7.5)).toEqual(["Hold it against a lamp, this side facing you."]);
        expect(wrapText("aaa bbb ccc", textWidthMm("aaa bbb", 8), 8)).toEqual(["aaa bbb", "ccc"]);
    });

    it("SVG and PDF content come from the same ops", () => {
        const page = testSheetPages({ widthMm: 210, heightMm: 297, flip: "long" }).pages[1];
        const svg = sheetPageToSvg(page, { title: "Back" });
        expect(svg.startsWith("<svg")).toBe(true);
        expect(svg).toContain('viewBox="0 0 210 297"');
        expect(svg).toContain('aria-label="Back"');
        expect((svg.match(/<path /g) ?? []).length).toBe(page.ops.filter((o) => o.kind === "path").length);
        expect((svg.match(/<text /g) ?? []).length).toBe(texts(page.ops).length);
        const pdf = sheetPageContent(page);
        expect(pdf).toContain("/F2");
        expect(pdf.split("Tj").length - 1).toBe(texts(page.ops).length);
    });
});

describe("test sheet", () => {
    it("puts every back line behind the zero of its scale (long and short edge)", () => {
        const page = { widthMm: 210, heightMm: 297 };
        for (const flip of ["long", "short"] as const) {
            const built = testSheetPages({ ...page, flip });
            expect(built.pages[1].transform).toBeNull();
            for (const s of testSheetSites(page)) {
                // The across pointer: a vertical line at the scale's zero, mirrored onto the back page
                const x = flip === "long" ? 210 - s.across.x : s.across.x;
                const y = flip === "long" ? s.across.y - 9 : 297 - (s.across.y - 9);
                const hit = built.pages[1].ops.some((o) => o.kind === "path" && o.segs[0].op === "M" &&
                    Math.abs(o.segs[0].x - x) < 1e-9 && Math.abs(o.segs[0].y - y) < 1e-9);
                expect(hit).toBe(true);
            }
        }
    });

    it("prints the paper and flip, and names the file", () => {
        const built = testSheetPages({ widthMm: 215.9, heightMm: 279.4, flip: "short" });
        expect(texts(built.pages[0].ops).map((t) => t.text)).toContain("Deckcut  |  Letter  |  flip on the short edge");
        expect(built.fileName).toBe("deckcut-test-sheet-Letter-short-edge.pdf");
        expect(built.mirror).toBe("y");
        expect(texts(built.pages[0].ops).some((t) => t.text === "over the top edge")).toBe(true);
    });

    it("landscape: a long-edge flip turns over the top edge, and everything stays on the page", () => {
        const built = testSheetPages({ widthMm: 297, heightMm: 210, flip: "long" });
        expect(built.mirror).toBe("y");
        expect(built.fileName).toBe("deckcut-test-sheet-A4-landscape-long-edge.pdf");
        for (const page of built.pages) {
            for (const o of page.ops) {
                const pts = o.kind === "text" ? [{ x: o.x, y: o.y }] : o.segs.filter((s) => s.op !== "Z") as Array<{ x: number; y: number }>;
                for (const p of pts) {
                    expect(p.x).toBeGreaterThanOrEqual(5);
                    expect(p.x).toBeLessThanOrEqual(292);
                    expect(p.y).toBeGreaterThanOrEqual(5);
                    expect(p.y).toBeLessThanOrEqual(205);
                }
            }
        }
    });

    it("a shifted test sheet moves the whole back by the shift, and says so", () => {
        const built = testSheetPages({ widthMm: 210, heightMm: 297, flip: "long", preShift: { xMm: -8, yMm: 0 } });
        // Front view 8 mm left is 8 mm right on a long-edge back page
        expect(built.pages[1].transform).toEqual([1, 0, 0, 1, 8, 0]);
        expect(texts(built.pages[0].ops).some((t) => t.text.includes("back shifted 8.00 mm left on purpose"))).toBe(true);
        expect(built.fileName).toBe("deckcut-test-sheet-A4-long-edge-shifted.pdf");
    });

    it("refuses pages that are too small", () => {
        expect(() => testSheetPages({ widthMm: 148, heightMm: 210, flip: "long" })).toThrow(SheetSizeError);
    });

    it("builds a two-page vector PDF", async () => {
        const file = await buildTestSheet({ widthMm: 210, heightMm: 297, flip: "long" });
        expect(new TextDecoder().decode(file.bytes.slice(0, 8))).toBe("%PDF-1.7");
        expect(new TextDecoder("latin1").decode(file.bytes)).toContain("/Count 2");
        expect(file.blob.type).toBe("application/pdf");
    });
});

describe("check sheet", () => {
    it("3 x 3: the prototype's frames (FRONT top middle, text centre, note below)", () => {
        expect(checkSheetRoles(3, 3, "x")).toEqual({ frontTag: 1, text: 4, note: 7, backTop: 1, backTopCol: 1 });
        expect(checkSheetRoles(3, 3, "y")).toEqual({ frontTag: 1, text: 4, note: 7, backTop: 7, backTopCol: 1 });
    });

    it("4 x 2 (landscape): instructions never sit behind the back's TOP", () => {
        for (const axis of ["x", "y"] as const) {
            const r = checkSheetRoles(4, 2, axis);
            expect([0, 3, 4]).not.toContain(r.text);
            expect(r.text).not.toBe(r.backTop);
            expect(r.text).not.toBe(r.frontTag);
            expect(r.note).not.toBe(r.text);
        }
    });

    it("carries its correction as the back page's transform, for either flip", () => {
        const correction = { shiftXmm: -1.5, shiftYmm: 0.9, turnDeg: -0.2, sizeXpct: -0.15, sizeYpct: 0.2 };
        for (const flip of ["long", "short"] as const) {
            const built = checkSheetPages({ widthMm: 210, heightMm: 297, flip, correction, attempt: 2 });
            const axis = flip === "long" ? "x" : "y";
            expect(built.pages[1].transform).toEqual(backPageMatrix(correction, { widthMm: 210, heightMm: 297 }, axis));
            expect(built.fileName).toBe(`deckcut-check-sheet-A4-${flip}-edge-try2.pdf`);
            const words = texts(built.pages[0].ops).map((t) => t.text).join(" ");
            expect(words).toContain("Corrections in this sheet: backs moved 1.50 mm left and 0.90 mm down");
            expect(words).toContain("Try 2 of 3");
        }
        const plain = checkSheetPages({ widthMm: 210, heightMm: 297, flip: "long", correction: NO_CORRECTION });
        expect(plain.pages[1].transform).toBeNull();
        // A pure shift moves the back's circle exactly
        const shifted = checkSheetPages({ widthMm: 210, heightMm: 297, flip: "long", correction: { ...NO_CORRECTION, shiftXmm: 1 } });
        const p = apply(shifted.pages[1].transform!, 100, 100);
        expect(p.x).toBeCloseTo(99, 12);
    });

    it("summarises a correction in words", () => {
        expect(correctionSummary(NO_CORRECTION)).toBe("none");
        expect(correctionSummary({ shiftXmm: 0.25, shiftYmm: 0, turnDeg: 0.1, sizeXpct: 0, sizeYpct: -0.3 }))
            .toBe("backs moved 0.25 mm right, turned 0.10 degrees clockwise, size +0.00% across and -0.30% down");
    });

    it("builds a two-page PDF", async () => {
        const file = await buildCheckSheet({ widthMm: 297, heightMm: 210, flip: "short", correction: NO_CORRECTION, attempt: 1 });
        expect(file.fileName).toBe("deckcut-check-sheet-A4-landscape-short-edge.pdf");
        expect(new TextDecoder("latin1").decode(file.bytes)).toContain("/Count 2");
    });
});
