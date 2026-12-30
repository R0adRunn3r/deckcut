import { describe, it, expect } from "vitest";
import type { CardOption } from "../../../../shared/types";
import { buildPageContent, hexToRgb01, pathOps, PT_PER_MM } from "./pageContent";
import { planDocument, toLayoutSettings, BLANK_CARD_IMAGE_ID, type LayoutSourceSettings, type PrintSection } from "./pageLayout";

const card = (id: string, extra: Partial<CardOption> = {}): CardOption => ({ uuid: id, name: id, order: 0, isUserUpload: false, imageId: `img-${id}`, ...extra });

function page(overrides: Partial<LayoutSourceSettings> = {}, cards: CardOption[] = [card("a"), card("b")], section: Partial<PrintSection> = {}) {
    const s = toLayoutSettings({
        pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm", cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5, columns: 3, rows: 3, cardSpacingMm: 0,
        cardPositionX: 0, cardPositionY: 0, useCustomBackOffset: false, cardBackPositionX: 0, cardBackPositionY: 0,
        perCardBackOffsets: {}, bleedEdge: true, bleedEdgeWidthMm: 1,
        sourceSettings: { withBleedTargetMode: "global", withBleedTargetAmount: 3.175, noBleedTargetMode: "global", noBleedTargetAmount: 1 },
        guideColor: "#ff0000", guideWidthCssPx: 1, cutLineStyle: "full", perCardGuideStyle: "corners", guidePlacement: "outside",
        cutGuideLengthMm: 6.25, registrationMarks: "3", registrationMarksPortrait: false, ...overrides,
    });
    return planDocument([{ side: "front", cards, rightAlignRows: false, useBackPosition: false, applySlotOffsets: false, ...section }], s).pages[0];
}

/** What is drawn of the guides and of the page's lines, by the two cards of a page of which the first is `clear` */
describe("pictures with clear areas", () => {
    /** 1 cell a millimetre: a card of 63 x 88 with 1 of bleed */
    const areas = (isClear: (x: number, y: number) => boolean) => {
        const width = 65, height = 90, bits = new Uint8Array(Math.ceil((width * height) / 8));
        for (let i = 0; i < width * height; i++) if (isClear((i % width) - 0.5, Math.floor(i / width) - 0.5)) bits[i >> 3] |= 1 << (i & 7);
        return { width, height, bits };
    };
    const token = areas((x, y) => Math.hypot(x - 31.5, y - 44) > 29);
    const content = (p: ReturnType<typeof page>, clear?: ReturnType<typeof areas>) =>
        buildPageContent(p, (slot) => ({ kind: "image", name: `Im${slot.slotIndex}`, ...(slot.slotIndex === 0 && clear ? { clear } : {}) }));
    const guides = (ops: string) => ops.split("1 0 0 RG").length - 1;

    it("have no guide there, and the others keep theirs to the letter", () => {
        const p = page({ cutLineStyle: "none" });
        const before = content(p), after = content(p, token);
        expect([guides(before), guides(after)]).toEqual([2, 1]);
        const second = (ops: string) => ops.slice(ops.indexOf("/Im1 Do"));
        expect(second(after)).toBe(second(before));
    });

    it("keep the guide to the letter when it lies on none of them", () => {
        const p = page({ cutLineStyle: "none" });
        expect(content(p, areas((x, y) => x > 20 && x < 40 && y > 20 && y < 40))).toBe(content(p));
    });

    it("have the guide cut where the picture is, also when it is turned and the guide is not", () => {
        const p = page({ cutLineStyle: "none", perCardGuideStyle: "solid-squared-rect" });
        // Clear along the top only: the guide's top side is missing, or its bottom side when the picture is turned
        const top = areas((_x, y) => y < 4);
        const ys = (ops: string) => [...ops.slice(0, ops.indexOf("/Im1 Do")).matchAll(/ (-?[\d.]+) [ml]$/gm)].map((m) => Number(m[1]));
        const upright = ys(content(p, top));
        expect(Math.min(...upright)).toBeGreaterThan(3);
        expect(Math.max(...upright)).toBeGreaterThan(88);
        const turned = ys(content({ ...p, slots: p.slots.map((slot) => ({ ...slot, turned: true })) }, top));
        expect(Math.min(...turned)).toBeLessThan(0);
        expect(Math.max(...turned)).toBeLessThan(85);
    });

    it("stop the page's lines at their box, which an opaque picture hides", () => {
        const p = page();
        const lines = (ops: string) => {
            const block = ops.slice(ops.indexOf(" rg\n") + 4, ops.indexOf("\nf\n"));
            return block.split("\n").map((r) => r.split(" ").slice(0, 4).map(Number));
        };
        const box = p.slots[0].imageBox;
        const inside = (ops: string) => lines(ops).filter(([x, y, w, h]) => x + w > box.x + 0.01 && x < box.x + box.w - 0.01 && y + h > box.y + 0.01 && y < box.y + box.h - 0.01).length;
        expect(inside(content(p))).toBeGreaterThan(0);
        expect(inside(content(p, token))).toBe(0);
        const covered = (ops: string) => lines(ops).reduce((sum, [, , w, h]) => sum + w * h, 0);
        expect(covered(content(p, token))).toBeGreaterThan(0.6 * covered(content(p)));
    });
});

describe("buildPageContent", () => {
    it("maps millimetres (y down) to points and paints in order: cut lines, cards with guides, marks", () => {
        const p = page();
        const ops = buildPageContent(p, (slot) => ({ kind: "image", name: `Im${slot.slotIndex}` }));
        expect(ops.startsWith(`q\n${PT_PER_MM.toFixed(8)} 0 0 -${PT_PER_MM.toFixed(8)} 0 ${(297 * PT_PER_MM).toFixed(6).replace(/0+$/, "")} cm`)).toBe(true);
        const cut = ops.indexOf(" re\n");
        const firstImage = ops.indexOf("/Im0 Do");
        const firstGuide = ops.indexOf("1 0 0 RG");
        const secondImage = ops.indexOf("/Im1 Do");
        const marks = ops.lastIndexOf("0 0 0 rg");
        expect(cut).toBeGreaterThan(0);
        expect(firstImage).toBeGreaterThan(cut);
        expect(firstGuide).toBeGreaterThan(firstImage);
        expect(secondImage).toBeGreaterThan(firstGuide);
        expect(marks).toBeGreaterThan(secondImage);
        expect(ops.trimEnd().endsWith("Q")).toBe(true);
    });

    it("places each image over its image box, top row up", () => {
        const p = page();
        const b = p.slots[0].imageBox;
        const ops = buildPageContent(p, () => ({ kind: "image", name: "ImX" }));
        expect(ops).toContain(`${b.w} 0 0 -${b.h} ${+b.x.toFixed(6)} ${+(b.y + b.h).toFixed(6)} cm\n/ImX Do`);
    });

    it("clips guides to the trim box grown by the bleed width and strokes them with round caps", () => {
        const ops = buildPageContent(page(), () => ({ kind: "image", name: "ImX" }));
        expect(ops).toContain("-1 -1 65 90 re W n");
        expect(ops).toMatch(/1 0 0 RG 0\.26458 w 1 J 0 j 10 M/);
    });

    it("draws a vector placeholder with why there is no picture and the card's name", () => {
        const ops = buildPageContent(page(), () => ({ kind: "placeholder", label: "Lightning (Bolt)", why: "Not found" }), "F1");
        expect(ops).toContain("(Not found) Tj");
        expect(ops).toContain("(Lightning \\(Bolt\\)) Tj");
        expect(ops).toContain("/F1 3.6 Tf 1 0 0 -1");
    });

    /** The lines of text of the placeholder, and where each begins (mm) */
    const box = (label: string, why: string, size: Partial<LayoutSourceSettings> = {}) => {
        const p = page(size, [card("a")]);
        const texts = [...buildPageContent(p, () => ({ kind: "placeholder", label, why }), "F1").matchAll(/ Tf 1 0 0 -1 ([\d.]+) ([\d.]+) Tm \((.*)\) Tj/g)];
        return { trim: p.slots[0].trim, lines: texts.map(([, x, y, text]) => ({ x: Number(x), y: Number(y), text })) };
    };

    it("a placeholder's long name is cut at a word, with an ellipsis", () => {
        const { lines } = box("Rooster (Uncommon) of the Seven Lanterns of the Tide", "Waiting for your choice");
        expect(lines.map(({ text }) => text)).toEqual(["Waiting for your choice", "Rooster \\(Uncommon\\) of the Seven\\205"]);
        expect(box("Rooster (Uncommon)", "").lines[0].text).toBe("Rooster \\(Uncommon\\)");
    });

    it("a placeholder's text stays inside the card, on the usual size and on a small one", () => {
        for (const size of [{}, { cardWidthMm: 41, cardHeightMm: 63 }, { cardWidthMm: 25, cardHeightMm: 25, columns: 1, rows: 1 }]) {
            const { trim, lines } = box("Rooster (Uncommon) of the Seven Lanterns", "Could not reach the catalogue. Check your connection.", size);
            expect(lines.length).toBeGreaterThan(2);
            for (const { x, y } of lines) {
                // Centred: as far from the right edge as from the left
                expect(x).toBeGreaterThan(trim.x + 1.5);
                expect(y).toBeGreaterThan(trim.y + 1.5);
                expect(y).toBeLessThan(trim.y + trim.h - 1.5);
            }
        }
    });

    it("skips blank cards entirely", () => {
        const p = page({}, [card("blank", { imageId: BLANK_CARD_IMAGE_ID })]);
        const ops = buildPageContent(p, () => ({ kind: "image", name: "ImX" }));
        expect(ops).not.toContain("Do");
        expect(ops).not.toContain("RG");
    });

    it("rotated slots carry their transform", () => {
        const p = page({ perCardBackOffsets: { 0: { x: 0, y: 0, rotation: 90 } } }, [card("a")], { side: "back", applySlotOffsets: true });
        const ops = buildPageContent(p, () => ({ kind: "image", name: "ImX" }));
        // A 90 degree rotation maps the image's width onto the y axis
        expect(ops).toMatch(/\n0 65 90 0 [-\d.]+ [-\d.]+ cm\n\/ImX Do/);
    });
});

describe("helpers", () => {
    it("parses colours", () => {
        expect(hexToRgb01("#39FF14")).toEqual([57 / 255, 1, 20 / 255]);
        expect(hexToRgb01("#f00")).toEqual([1, 0, 0]);
        expect(hexToRgb01("")).toEqual([0, 0, 0]);
    });
    it("writes path operators", () => {
        expect(pathOps([{ op: "M", x: 1, y: 2 }, { op: "L", x: 3, y: 4 }, { op: "C", x1: 1, y1: 1, x2: 2, y2: 2, x: 3, y: 3 }, { op: "Z" }]))
            .toBe("1 2 m\n3 4 l\n1 1 2 2 3 3 c\nh");
    });
});
