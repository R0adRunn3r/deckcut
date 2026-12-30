import { describe, it, expect } from "vitest";
import type { CardOption } from "../../../../shared/types";
import {
    BLANK_CARD_IMAGE_ID, DEFAULT_TWO_SIDED, applyMatrix, toLayoutSettings,
    type ExportSourceCards, type LayoutSourceSettings, type PlannedPage, type TwoSidedLayout,
} from "./pageLayout";
import { planBacksOnly, planTwoSided } from "./backPages";
import { buildPageContent, slotFaceMatrix } from "./pageContent";
import { backPageMatrix, correctionToModel, modelAffine } from "../duplex/model";
import { apply, mirrorMap } from "../duplex/geometry";
import type { Correction } from "../duplex/types";

const card = (id: string, extra: Partial<CardOption> = {}): CardOption => ({ uuid: id, name: id, order: 0, isUserUpload: false, imageId: `img-${id}`, ...extra });

function source(o: Partial<LayoutSourceSettings> = {}): LayoutSourceSettings {
    return {
        pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm",
        cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5,
        columns: 3, rows: 3, cardSpacingMm: 0, cardPositionX: 0, cardPositionY: 0,
        useCustomBackOffset: false, cardBackPositionX: 0, cardBackPositionY: 0, perCardBackOffsets: {},
        bleedEdge: true, bleedEdgeWidthMm: 1,
        sourceSettings: { withBleedTargetMode: "global", withBleedTargetAmount: 3.175, noBleedTargetMode: "global", noBleedTargetAmount: 1 },
        guideColor: "#39FF14", guideWidthCssPx: 1, cutLineStyle: "full", perCardGuideStyle: "corners",
        guidePlacement: "outside", cutGuideLengthMm: 6.25, registrationMarks: "3", registrationMarksPortrait: false,
        ...o,
    };
}

function deck(n: number): ExportSourceCards {
    const fronts = Array.from({ length: n }, (_, i) => card(`f${i}`, { linkedBackId: `b${i}` }));
    const backs = new Map(fronts.map((f, i) => [`b${i}`, card(`b${i}`, { linkedFrontId: f.uuid })]));
    return { fronts, backOf: (f) => backs.get(f.linkedBackId!), isFlipped: () => false };
}

const CORRECTION: Correction = { shiftXmm: -1.5, shiftYmm: 0.9, turnDeg: -0.2, sizeXpct: -0.15, sizeYpct: 0.2 };
const layout = (o: Partial<TwoSidedLayout> = {}): TwoSidedLayout => ({ ...DEFAULT_TWO_SIDED, ...o });

/** Where a back-page point lands, seen from the front, on a printer with the given error. */
function landed(page: PlannedPage, axis: "x" | "y", truth: Correction | null, x: number, y: number) {
    const W = page.widthMm;
    const H = page.heightMm;
    const t = page.transform ? applyMatrix(page.transform, x, y) : { x, y };
    const front = apply(mirrorMap(axis, W, H), t.x, t.y);
    if (!truth) return front;
    // The printer moves a back mark the opposite way of the correction that cancels it
    return apply(modelAffine(correctionToModel(truth), { widthMm: W, heightMm: H }), front.x, front.y);
}

function corners(r: { x: number; y: number; w: number; h: number }) {
    return [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]] as const;
}

describe("two-sided sheets", () => {
    const cases = [
        { name: "A4 portrait, long edge", src: source(), flip: "long" as const, axis: "x" as const },
        { name: "A4 portrait, short edge", src: source(), flip: "short" as const, axis: "y" as const },
        { name: "A4 landscape, long edge", src: source({ pageWidth: 297, pageHeight: 210, columns: 4, rows: 2 }), flip: "long" as const, axis: "y" as const },
        { name: "Letter landscape, short edge", src: source({ pageWidth: 11, pageHeight: 8.5, pageSizeUnit: "in", columns: 4, rows: 2 }), flip: "short" as const, axis: "x" as const },
    ];

    for (const c of cases) {
        it(`${c.name}: every back trim lands on its front trim once the printer moves it`, () => {
            const s = toLayoutSettings({ ...c.src, cardPositionX: 2.5, cardPositionY: -1.5, cardSpacingMm: 1 });
            const plan = planTwoSided(deck(11), s, layout({ flip: c.flip, correction: CORRECTION }));
            expect(plan.twoSided?.axis).toBe(c.axis);
            const page = { widthMm: s.pageWidthMm, heightMm: s.pageHeightMm };
            for (let i = 0; i < plan.pages.length; i += 2) {
                const front = plan.pages[i];
                const back = plan.pages[i + 1];
                expect(front.transform ?? null).toBeNull();
                expect(back.transform).toEqual(backPageMatrix(CORRECTION, page, c.axis));
                back.slots.forEach((b, k) => {
                    expect(b.card.uuid).toBe(`b${front.slots[k].card.uuid.slice(1)}`);
                    const f = front.slots[k].trim;
                    corners(b.trim).forEach(([x, y]) => {
                        const p = landed(back, c.axis, CORRECTION, x, y);
                        const near = corners(f).some(([fx, fy]) => Math.hypot(fx - p.x, fy - p.y) < 1e-9);
                        expect(near).toBe(true);
                    });
                });
            }
        });
    }

    it("without a correction the back page is the plain mirror, partial sheet included", () => {
        const s = toLayoutSettings(source());
        const plan = planTwoSided(deck(4), s, layout());
        const [front, back] = plan.pages;
        expect(back.transform).toBeNull();
        back.slots.forEach((b, k) => {
            const f = front.slots[k].trim;
            expect(b.trim.x).toBeCloseTo(210 - f.x - f.w, 9);
            expect(b.trim.y).toBeCloseTo(f.y, 9);
        });
    });

    it("the separate back offset keeps its old meaning: the back grid's place on the back page", () => {
        const s = toLayoutSettings(source({ cardPositionX: 2, useCustomBackOffset: true, cardBackPositionX: 1.5, cardBackPositionY: -0.5 }));
        const plain = toLayoutSettings(source({ cardPositionX: 2 }));
        const shifted = planTwoSided(deck(9), s, layout()).pages[1];
        const mirror = planTwoSided(deck(9), plain, layout()).pages[1];
        // Without it the back grid sits at -2 (the mirror of +2); with it, at +1.5 / -0.5
        expect(shifted.slots[0].trim.x - mirror.slots[0].trim.x).toBeCloseTo(3.5, 9);
        expect(shifted.slots[0].trim.y - mirror.slots[0].trim.y).toBeCloseTo(-0.5, 9);
        expect(shifted.grid.startX - mirror.grid.startX).toBeCloseTo(3.5, 9);
    });

    it("cut guides on backs: hidden by default, shown on request; fronts always keep theirs", () => {
        const s = toLayoutSettings(source());
        const hidden = planTwoSided(deck(9), s, layout());
        expect(hidden.pages[0].cutLines.length).toBeGreaterThan(0);
        expect(hidden.pages[0].registrationMarks.length).toBeGreaterThan(0);
        expect(hidden.pages[0].slots[0].guide).not.toBeNull();
        expect(hidden.pages[1].cutLines).toEqual([]);
        expect(hidden.pages[1].registrationMarks).toEqual([]);
        expect(hidden.pages[1].slots.every((sl) => sl.guide === null)).toBe(true);
        const shown = planTwoSided(deck(9), s, layout({ backGuides: true }));
        expect(shown.pages[1].cutLines.length).toBe(hidden.pages[0].cutLines.length);
        expect(shown.pages[1].registrationMarks).toEqual(hidden.pages[0].registrationMarks);
        expect(shown.pages[1].slots.every((sl) => sl.guide !== null)).toBe(true);
        const content = buildPageContent(shown.pages[1], () => ({ kind: "none" }));
        expect(content).toContain(" re\nf");
    });

    it("cut guides on the backs only: the fronts lose cut lines, card guides and marks, the backs keep them", () => {
        const s = toLayoutSettings(source());
        const both = planTwoSided(deck(9), s, layout({ backGuides: true }));
        for (const mode of ["automatic", "manual"] as const) {
            const only = planTwoSided(deck(9), s, layout({ mode, backGuides: true, frontGuides: false }));
            const front = only.pages.find((p) => p.side === "front")!;
            const back = only.pages.find((p) => p.side === "back")!;
            expect(front.cutLines).toEqual([]);
            expect(front.registrationMarks).toEqual([]);
            expect(front.slots.every((sl) => sl.guide === null)).toBe(true);
            // Nothing else on the front moves
            expect(front.slots.map((sl) => sl.trim)).toEqual(both.pages[0].slots.map((sl) => sl.trim));
            expect(back.cutLines).toEqual(both.pages[1].cutLines);
            expect(back.registrationMarks).toEqual(both.pages[1].registrationMarks);
            expect(back.slots.every((sl) => sl.guide !== null)).toBe(true);
        }
        // What is written to the PDF: the front page draws no mark at all, the back page does
        const auto = planTwoSided(deck(9), s, layout({ backGuides: true, frontGuides: false }));
        expect(buildPageContent(both.pages[0], () => ({ kind: "none" }))).toContain(" re\nf");
        expect(buildPageContent(auto.pages[0], () => ({ kind: "none" }))).not.toContain(" re\nf");
        expect(buildPageContent(auto.pages[1], () => ({ kind: "none" }))).toContain(" re\nf");
        // A manual fronts page still carries its sheet number
        const manual = planTwoSided(deck(9), s, layout({ mode: "manual", backGuides: true, frontGuides: false }));
        expect(manual.pages[0].labels?.[0].text).toBe("Sheet 1 of 1, front");
    });

    it("card backs: own, one for all, or blank", () => {
        const s = toLayoutSettings(source());
        const same = card("cardback", { imageId: "cardback_builtin_mtg" });
        expect(planTwoSided(deck(3), s, layout({ backs: "same", sameBack: same })).pages[1].slots.map((sl) => sl.card.imageId))
            .toEqual(["cardback_builtin_mtg", "cardback_builtin_mtg", "cardback_builtin_mtg"]);
        expect(planTwoSided(deck(3), s, layout({ backs: "blank" })).pages[1].slots.every((sl) => sl.card.imageId === BLANK_CARD_IMAGE_ID)).toBe(true);
        const dfc = { ...deck(2), backOf: (f: CardOption) => (f.uuid === "f0" ? card("dfc-back") : undefined) };
        expect(planTwoSided(dfc, s, layout()).pages[1].slots.map((sl) => sl.card.imageId)).toEqual(["img-dfc-back", BLANK_CARD_IMAGE_ID]);
    });

    it("a back with more bleed than its front is kept off the neighbouring cards", () => {
        const fronts = [card("a", { linkedBackId: "x" }), card("b")];
        const big = card("x", { bleedMode: "generate", generateBleedMm: 3 });
        const src = { fronts, backOf: (f: CardOption) => (f.uuid === "a" ? big : undefined), isFlipped: () => false };
        const back = planTwoSided(src, toLayoutSettings(source()), layout()).pages[1];
        const s = back.slots[0];
        expect(s.imageBleedMm).toBe(3);
        expect(s.imageClip).not.toBeNull();
        // Towards card b (1 mm bleed each, touching): 1 mm
        expect(s.trim.x - s.imageClip!.x).toBeCloseTo(1, 9);
    });

    it("manual: two files, the backs in reverse when the profile says so, sheet numbers in the widest margin", () => {
        const s = toLayoutSettings(source({ pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in" }));
        const plan = planTwoSided(deck(20), s, layout({ mode: "manual", flip: "short", backOrder: "reverse" }));
        // Manual two-sided turns about the long edge
        expect(plan.twoSided?.axis).toBe("x");
        expect(plan.documents?.map((d) => [d.role, d.suffix, d.pages.length])).toEqual([["fronts", "-fronts", 3], ["backs", "-backs", 3]]);
        expect(plan.documents![1].pages.map((p) => p.sheet)).toEqual([3, 2, 1]);
        const label = plan.documents![0].pages[0].labels![0];
        // Letter with 3 x 3 cards: 4.7 mm above and below, 10.45 mm at the sides
        expect(label.text).toBe("Sheet 1 of 3, front");
        expect(Math.abs(label.rotateDeg)).toBe(90);
        expect(buildPageContent(plan.documents![1].pages[0], () => ({ kind: "none" }))).toContain("(Sheet 3 of 3, back) Tj");
        const a4 = planTwoSided(deck(9), toLayoutSettings(source()), layout({ mode: "manual" }));
        expect(a4.pages[0].labels![0].rotateDeg).toBe(0);
    });

    describe("a cut card's back keeps its front's top edge", () => {
        // Image space corners: (u, v) with the image's top row at v = 1
        const TL: [number, number] = [0, 1];
        const TR: [number, number] = [1, 1];
        const BL: [number, number] = [0, 0];
        const BR: [number, number] = [1, 0];
        const cases = [
            { name: "A4 portrait, long edge (x mirror)", src: source(), layout: layout({ flip: "long" }), turned: false },
            { name: "A4 portrait, short edge (y mirror)", src: source(), layout: layout({ flip: "short" }), turned: true },
            { name: "A4 landscape, long edge (y mirror)", src: source({ pageWidth: 297, pageHeight: 210, columns: 4, rows: 2 }), layout: layout({ flip: "long" }), turned: true },
            { name: "A4 landscape, short edge (x mirror)", src: source({ pageWidth: 297, pageHeight: 210, columns: 4, rows: 2 }), layout: layout({ flip: "short" }), turned: false },
            { name: "Letter landscape, manual (y mirror)", src: source({ pageWidth: 11, pageHeight: 8.5, pageSizeUnit: "in", columns: 4, rows: 2 }), layout: layout({ mode: "manual" }), turned: true },
        ];
        for (const c of cases) {
            it(`${c.name}: seen through the sheet, each back is its front's left-right mirror image`, () => {
                const s = toLayoutSettings({ ...c.src, cardPositionX: 1.5 });
                const plan = planTwoSided(deck(11), s, { ...c.layout, correction: CORRECTION });
                const axis = plan.twoSided!.axis;
                const fronts = plan.pages.filter((p) => p.side === "front");
                const backs = plan.pages.filter((p) => p.side === "back");
                for (const back of backs) {
                    const front = fronts.find((f) => f.sheet === back.sheet)!;
                    back.slots.forEach((b, k) => {
                        expect(b.turned).toBe(c.turned);
                        const f = front.slots[k];
                        const at = (m: number[], [u, v]: [number, number]) => applyMatrix(m as never, u, v);
                        const seen = ([u, v]: [number, number]) => {
                            const p = at(slotFaceMatrix(b), [u, v]);
                            return landed(back, axis, CORRECTION, p.x, p.y);
                        };
                        // Top-left of the back shows behind the front's top-right, and so on
                        for (const [backCorner, frontCorner] of [[TL, TR], [TR, TL], [BL, BR], [BR, BL]] as const) {
                            const p = seen(backCorner);
                            const q = at(slotFaceMatrix(f), frontCorner);
                            expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(1e-9);
                        }
                    });
                }
            });
        }

        it("the turn sits inside the hand offsets: a per-slot offset and rotation move the turned face as a whole", () => {
            const plain = planTwoSided(deck(9), toLayoutSettings(source()), layout({ flip: "short" })).pages[1];
            const offset = planTwoSided(deck(9), toLayoutSettings(source({ perCardBackOffsets: { 7: { x: 0.8, y: -0.4, rotation: 1.5 } } })), layout({ flip: "short" })).pages[1];
            const k = offset.slots.findIndex((sl) => sl.slotIndex === 7);
            const a = plain.slots[k];
            const b = offset.slots[k];
            expect(b.turned).toBe(true);
            for (const [u, v] of [[0, 1], [1, 0], [0.3, 0.8]]) {
                const p = applyMatrix(slotFaceMatrix(a), u, v);
                const expected = applyMatrix(b.transform, p.x, p.y);
                const got = applyMatrix(slotFaceMatrix(b), u, v);
                expect(got.x).toBeCloseTo(expected.x, 9);
                expect(got.y).toBeCloseTo(expected.y, 9);
            }
        });

        it("a back with more bleed keeps its clip on the physical sides, and placeholders turn with the face", () => {
            // Short edge: the bottom-left front (f6) has its back in the top-left slot of the back page
            const src = deck(9);
            const big = card("b6", { linkedFrontId: "f6", bleedMode: "generate", generateBleedMm: 2 });
            const backOf = (f: CardOption) => (f.uuid === "f6" ? big : src.backOf(f));
            const back = planTwoSided({ ...src, backOf }, toLayoutSettings(source()), layout({ flip: "short" })).pages[1];
            // Top-left slot of the back page: paper edge on the left and top, cards on the right and below
            const corner = back.slots.find((sl) => sl.row === 0 && sl.col === 0)!;
            expect(corner.card.uuid).toBe("b6");
            expect(corner.turned).toBe(true);
            const clip = corner.imageClip!;
            expect(corner.trim.x - clip.x).toBeCloseTo(2, 9);
            expect(corner.trim.y - clip.y).toBeCloseTo(2, 9);
            expect(clip.x + clip.w - corner.trim.x - corner.trim.w).toBeCloseTo(1, 9);
            // The other backs carry the same bleed as their fronts: nothing to clip
            expect(back.slots.filter((sl) => sl !== corner).every((sl) => sl.imageClip === null && sl.imageBleedMm === 1)).toBe(true);
            const content = buildPageContent(back, (sl) => (sl === corner ? { kind: "image", name: "Im1" } : { kind: "placeholder", label: "x", why: "No picture yet" }));
            const r = (v: number) => String(Math.round(v * 1e4) / 1e4);
            // The clip is written before the turned placement, in page coordinates
            const clipOp = `${r(clip.x)} ${r(clip.y)} ${r(clip.w)} ${r(clip.h)} re W n`;
            expect(content).toContain(clipOp);
            expect(content.indexOf(clipOp)).toBeLessThan(content.indexOf("/Im1 Do"));
            // Placeholders get the same 180-degree turn about their trim centre
            const other = back.slots.find((sl) => sl !== corner)!;
            const turn = `-1 0 0 -1 ${r(2 * (other.trim.x + other.trim.w / 2))} ${r(2 * (other.trim.y + other.trim.h / 2))} cm\n1 1 1 rg`;
            expect(content).toContain(turn);
        });

        it("the extra bleed on backs is gone: every back carries its own bleed, as its front", () => {
            const back = planTwoSided(deck(9), toLayoutSettings(source({ cardSpacingMm: 4 })), layout()).pages[1];
            expect(back.slots.every((sl) => sl.imageClip === null && sl.imageBleedMm === 1)).toBe(true);
            expect(DEFAULT_TWO_SIDED).not.toHaveProperty("backExtraBleedMm");
        });

        it("backs only keeps its long-edge mirror and upright backs", () => {
            const [page] = planBacksOnly(deck(4), toLayoutSettings(source())).pages;
            expect(page.slots.every((sl) => !sl.turned)).toBe(true);
        });
    });
});
