import { afterEach, describe, it, expect, vi } from "vitest";
import { downloadCuttingTemplate, downloadCuttingTemplatePDF, generateCuttingTemplateSVG, settingsToCuttingTemplate } from "./exportCuttingTemplate";
import { planDocument, toLayoutSettings } from "./pdf/pageLayout";

function rects(svg: string): Array<{ x: number; y: number; w: number; h: number }> {
    return [...svg.matchAll(/<rect class="cut-line" x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/g)]
        .map((m) => ({ x: Number(m[1]), y: Number(m[2]), w: Number(m[3]), h: Number(m[4]) }));
}

describe("the name of the cutting template's file", () => {
    afterEach(() => vi.restoreAllMocks());

    it.each([
        ["a portrait page", 210, 297, false, "cutting_template_a4_3x3_1mm_bleed_portrait.svg", "cutting_template_a4_3x3_1mm_bleed_portrait_duplex.pdf"],
        ["a landscape page", 297, 210, false, "cutting_template_a4_landscape_3x3_1mm_bleed_landscape.svg", "cutting_template_a4_landscape_3x3_1mm_bleed_landscape_duplex.pdf"],
        ["paper loaded upright for the cutter", 297, 210, true, "cutting_template_a4_landscape_3x3_1mm_bleed_portrait.svg", "cutting_template_a4_landscape_3x3_1mm_bleed_landscape_duplex.pdf"],
    ] as const)("says how %s lies", async (_what, width, height, upright, svgName, pdfName) => {
        URL.createObjectURL = vi.fn(() => "blob:template");
        URL.revokeObjectURL = vi.fn();
        const names: string[] = [];
        vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
        const template = settingsToCuttingTemplate(width, height, "mm", 3, 3, true, 1, "mm", 0, 0, 0, upright);
        downloadCuttingTemplate(template);
        await downloadCuttingTemplatePDF(template);
        expect(names).toEqual([svgName, pdfName]);
    });
});

describe("cutting template", () => {
    it("draws one rounded cut rectangle per slot where the PDF prints the card", () => {
        const s = settingsToCuttingTemplate(8.5, 11, "in", 3, 3, true, 1, "mm", 2, 1.5, -1, false);
        const svg = generateCuttingTemplateSVG(s);
        const r = rects(svg);
        expect(r).toHaveLength(9);
        expect(svg).toContain('width="215.89999999999998mm"');

        // The PDF layout for a full page with the same settings
        const layout = toLayoutSettings({
            pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in", cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5, columns: 3, rows: 3, cardSpacingMm: 2,
            cardPositionX: 1.5, cardPositionY: -1, useCustomBackOffset: false, cardBackPositionX: 0, cardBackPositionY: 0,
            perCardBackOffsets: {}, bleedEdge: true, bleedEdgeWidthMm: 1,
            sourceSettings: { withBleedTargetMode: "global", withBleedTargetAmount: 3.175, noBleedTargetMode: "global", noBleedTargetAmount: 1 },
            guideColor: "#000", guideWidthCssPx: 1, cutLineStyle: "none", perCardGuideStyle: "none", guidePlacement: "outside",
            cutGuideLengthMm: 6.25, registrationMarks: "none", registrationMarksPortrait: false,
        });
        const cards = Array.from({ length: 9 }, (_, i) => ({ uuid: `c${i}`, name: "c", order: i, isUserUpload: false, imageId: "x" }));
        const trims = planDocument([{ side: "front", cards, rightAlignRows: false, useBackPosition: false, applySlotOffsets: false }], layout)
            .pages[0].slots.map((sl) => sl.trim);
        r.forEach((rect, i) => {
            expect(rect.x).toBeCloseTo(trims[i].x, 2);
            expect(rect.y).toBeCloseTo(trims[i].y, 2);
            expect(rect.w).toBe(63);
            expect(rect.h).toBe(88);
        });
        // Grid 3 x 65 + 2 x 2 = 199 wide on 215.9
        expect(r[0].x).toBeCloseTo((215.9 - 199) / 2 + 1.5 + 1, 2);
    });

    it("rotates the template for portrait loading", () => {
        const s = settingsToCuttingTemplate(210, 297, "mm", 1, 1, false, 1, "mm", 0, 0, 0, true);
        const [r] = rects(generateCuttingTemplateSVG(s));
        expect(r.w).toBe(88);
        expect(r.h).toBe(63);
        // (x, y) -> (y, pageWidth - x - cardWidth)
        expect(r.x).toBeCloseTo((297 - 88) / 2, 2);
        expect(r.y).toBeCloseTo(210 - (210 - 63) / 2 - 63, 2);
    });
});
