import { describe, it, expect } from "vitest";
import type { CardOption } from "../../../../shared/types";
import {
    BLANK_CARD_IMAGE_ID,
    applyMatrix,
    buildCardGuide,
    buildSections,
    cardPixelSize,
    cutLineRects,
    guideWidthMm,
    mirroredBacks,
    planDocument,
    registrationMarkRects,
    slotTransform,
    toLayoutSettings,
    uniformSlotTrims,
    REGISTRATION_MARK,
    type ExportSourceCards,
    type LayoutSourceSettings,
    type PrintLayoutSettings,
    type PrintSection,
} from "./pageLayout";
import { planBacksOnly, planTwoSided } from "./backPages";

const card = (id: string, extra: Partial<CardOption> = {}): CardOption => ({
    uuid: id, name: id, order: 0, isUserUpload: false, imageId: `img-${id}`, ...extra,
});

const STD = { cardWidthMm: 63, cardHeightMm: 88 };

function source(overrides: Partial<LayoutSourceSettings> = {}): LayoutSourceSettings {
    return {
        pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in",
        cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5,
        columns: 3, rows: 3, cardSpacingMm: 0, cardPositionX: 0, cardPositionY: 0,
        useCustomBackOffset: false, cardBackPositionX: 0, cardBackPositionY: 0, perCardBackOffsets: {},
        bleedEdge: true, bleedEdgeWidthMm: 1,
        sourceSettings: { withBleedTargetMode: "global", withBleedTargetAmount: 3.175, noBleedTargetMode: "global", noBleedTargetAmount: 1 },
        guideColor: "#39FF14", guideWidthCssPx: 1, cutLineStyle: "full", perCardGuideStyle: "corners",
        guidePlacement: "outside", cutGuideLengthMm: 6.25, registrationMarks: "none", registrationMarksPortrait: false,
        ...overrides,
    };
}

const settings = (o: Partial<LayoutSourceSettings> = {}): PrintLayoutSettings => toLayoutSettings(source(o));
const fronts = (cards: CardOption[]): PrintSection[] => [{ side: "front", cards, rightAlignRows: false, useBackPosition: false, applySlotOffsets: false }];
const many = (n: number, prefix = "c") => Array.from({ length: n }, (_, i) => card(`${prefix}${i + 1}`));

describe("toLayoutSettings", () => {
    it("converts inch pages to millimetres", () => {
        const s = settings();
        expect(s.pageWidthMm).toBeCloseTo(215.9, 6);
        expect(s.pageHeightMm).toBeCloseTo(279.4, 6);
    });
    it("keeps millimetre pages and guards the grid", () => {
        const s = settings({ pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm", columns: 0, rows: 2.7 });
        expect(s.pageWidthMm).toBe(210);
        expect(s.columns).toBe(1);
        expect(s.rows).toBe(2);
    });
});

describe("export modes", () => {
    const a = card("a", { linkedBackId: "a-b" });
    const b = card("b");
    const c = card("c", { linkedBackId: "c-b" });
    const d = card("d", { linkedBackId: "d-b" });
    const backs: Record<string, CardOption> = {
        "a-b": card("a-b", { linkedFrontId: "a" }),
        "c-b": card("c-b", { linkedFrontId: "c", usesDefaultCardback: true, imageId: "cardback_mtg" }),
        "d-b": card("d-b", { linkedFrontId: "d", imageId: BLANK_CARD_IMAGE_ID }),
    };
    const src: ExportSourceCards = {
        fronts: [a, b, c, d],
        backOf: (f) => (f.linkedBackId ? backs[f.linkedBackId] : undefined),
        isFlipped: (f) => f.uuid === "a",
    };
    const ids = (s: PrintSection) => s.cards.map((x) => x.uuid);

    it("fronts", () => {
        const [s] = buildSections("fronts", src, 3);
        expect(ids(s)).toEqual(["a", "b", "c", "d"]);
        expect(s.side).toBe("front");
    });
    it("interleaved all skips missing and blank backs", () => {
        expect(ids(buildSections("interleaved-all", src, 3)[0])).toEqual(["a", "a-b", "b", "c", "c-b", "d"]);
    });
    it("interleaved custom also skips default cardbacks", () => {
        expect(ids(buildSections("interleaved-custom", src, 3)[0])).toEqual(["a", "a-b", "b", "c", "d"]);
    });
    it("visible faces follow flips", () => {
        expect(ids(buildSections("visible_faces", src, 3)[0])).toEqual(["a-b", "b", "c", "d"]);
    });
    it("backs only: each back behind its front (rows mirrored, a short row on the right), blank where a card has no back", () => {
        const [page] = planBacksOnly(src, settings()).pages;
        const at = page.slots.map((s) => [s.card.uuid, s.row, s.col]);
        expect(at).toEqual([["a-b", 0, 2], ["blank-back-b", 0, 1], ["c-b", 0, 0], ["d-b", 1, 2]]);
        expect(page.side).toBe("back");
        expect(page.transform).toBeNull();
    });
    it("backs only now applies the per-slot back offsets (they were ignored)", () => {
        const s = settings({ perCardBackOffsets: { 5: { x: 0.5, y: -1, rotation: 0 } } });
        const [page] = planBacksOnly(src, s).pages;
        const d = page.slots.find((sl) => sl.card.uuid === "d-b")!;
        expect(d.slotIndex).toBe(5);
        expect(d.transform).toEqual([1, 0, 0, 1, 0.5, -1]);
    });
    it("two-sided is front and back of each sheet in turn, backs with the slot calibration", () => {
        const s = settings({ perCardBackOffsets: { 2: { x: 1, y: 0, rotation: 0 } } });
        const plan = planTwoSided(src, s);
        expect(plan.pages.map((p) => [p.side, p.sheet])).toEqual([["front", 1], ["back", 1]]);
        expect(plan.pages[1].slots.find((sl) => sl.card.uuid === "a-b")!.transform).toEqual([1, 0, 0, 1, 1, 0]);
        expect(plan.documents).toHaveLength(1);
    });
    it("mirrors whole rows independently", () => {
        const list = many(5);
        const out = mirroredBacks({ fronts: list, backOf: () => undefined, isFlipped: () => false }, 2);
        expect(out.map((x) => x.linkedFrontId)).toEqual(["c2", "c1", "c4", "c3", "c5"]);
        expect(out.every((x) => x.imageId === BLANK_CARD_IMAGE_ID)).toBe(true);
    });
});

describe("planDocument", () => {
    it("centres a 3x3 grid with 1 mm bleed on Letter", () => {
        const plan = planDocument(fronts(many(9)), settings());
        expect(plan.pages).toHaveLength(1);
        const s0 = plan.pages[0].slots[0];
        // Grid 3 x 65 mm by 3 x 90 mm on 215.9 x 279.4
        expect(s0.trim.x).toBeCloseTo(10.45 + 1, 6);
        expect(s0.trim.y).toBeCloseTo(4.7 + 1, 6);
        expect(s0.trim.w).toBe(63);
        expect(s0.trim.h).toBe(88);
        expect(s0.imageBox).toEqual({ x: s0.trim.x - 1, y: s0.trim.y - 1, w: 65, h: 90 });
        const s8 = plan.pages[0].slots[8];
        expect(s8.trim.x).toBeCloseTo(11.45 + 130, 6);
        expect(s8.trim.y).toBeCloseTo(5.7 + 180, 6);
        expect(s8.slotIndex).toBe(8);
    });

    it("splits into pages; a partly filled last page keeps the full page's grid", () => {
        const plan = planDocument(fronts(many(13)), settings());
        expect(plan.pages.map((p) => p.slots.length)).toEqual([9, 4]);
        expect(plan.pages[1].slots[0].cardIndex).toBe(9);
        // Its empty row takes the size of the page's cards (90 mm with bleed), so
        // every card sits where the cutting template puts it (it used to move 1 mm)
        plan.pages[1].slots.forEach((sl, i) => {
            expect(sl.trim.x).toBeCloseTo(plan.pages[0].slots[i].trim.x, 9);
            expect(sl.trim.y).toBeCloseTo(plan.pages[0].slots[i].trim.y, 9);
        });
        const uniform = uniformSlotTrims(settings(), 1, { x: 0, y: 0 });
        expect(plan.pages[1].slots[3].trim.y).toBeCloseTo(uniform[3].y, 9);
        // A single card on the last page too
        const one = planDocument(fronts(many(10)), settings()).pages[1].slots[0];
        expect([one.trim.x, one.trim.y]).toEqual([expect.closeTo(uniform[0].x, 9), expect.closeTo(uniform[0].y, 9)]);
    });

    it("applies spacing and the card position offset", () => {
        const plan = planDocument(fronts(many(9)), settings({ cardSpacingMm: 2, cardPositionX: 3, cardPositionY: -2 }));
        const [a, b] = plan.pages[0].slots;
        // Grid 3 x 65 + 2 x 2 = 199 wide; 3 x 90 + 2 x 2 = 274 high
        expect(a.trim.x).toBeCloseTo((215.9 - 199) / 2 + 3 + 1, 6);
        expect(a.trim.y).toBeCloseTo((279.4 - 274) / 2 - 2 + 1, 6);
        expect(b.trim.x - a.trim.x).toBeCloseTo(67, 6);
    });

    it("uses the separate back offset on back pages only", () => {
        const s = settings({ useCustomBackOffset: true, cardBackPositionX: 5, cardBackPositionY: -4 });
        const sections: PrintSection[] = [
            ...fronts([card("f")]),
            { side: "back", cards: [card("b")], rightAlignRows: false, useBackPosition: true, applySlotOffsets: false },
        ];
        const [front, back] = planDocument(sections, s).pages;
        expect(back.slots[0].trim.x - front.slots[0].trim.x).toBeCloseTo(5, 6);
        expect(back.slots[0].trim.y - front.slots[0].trim.y).toBeCloseTo(-4, 6);
        expect(back.side).toBe("back");
    });

    it("right-aligns an incomplete row and indexes slots by printed position", () => {
        const s = settings({ perCardBackOffsets: { 5: { x: 0, y: 1.5, rotation: 0 } } });
        const back: PrintSection = { side: "back", cards: many(4), rightAlignRows: true, useBackPosition: true, applySlotOffsets: true };
        const [page] = planDocument([back], s).pages;
        const last = page.slots[3];
        expect([last.row, last.col, last.slotIndex]).toEqual([1, 2, 5]);
        expect(last.offset).toEqual({ x: 0, y: 1.5 });
        expect(last.transform).toEqual([1, 0, 0, 1, 0, 1.5]);
        expect(page.slots[0].offset).toEqual({ x: 0, y: 0 });
    });

    it("rotates a calibrated slot about the card centre, then offsets it", () => {
        const s = settings({ perCardBackOffsets: { 0: { x: 1, y: -1, rotation: 90 } } });
        const back: PrintSection = { side: "back", cards: many(1), rightAlignRows: false, useBackPosition: false, applySlotOffsets: true };
        const slot = planDocument([back], s).pages[0].slots[0];
        const cx = slot.trim.x + slot.trim.w / 2;
        const cy = slot.trim.y + slot.trim.h / 2;
        const c = applyMatrix(slot.transform, cx, cy);
        expect(c.x).toBeCloseTo(cx + 1, 6);
        expect(c.y).toBeCloseTo(cy - 1, 6);
        // Clockwise on paper (y down): a point right of centre moves below it
        const p = applyMatrix(slot.transform, cx + 10, cy);
        expect(p.x).toBeCloseTo(cx + 1, 6);
        expect(p.y).toBeCloseTo(cy - 1 + 10, 6);
    });

    it("ignores slot calibration outside duplex back pages", () => {
        const s = settings({ perCardBackOffsets: { 0: { x: 3, y: 3, rotation: 5 } } });
        const slot = planDocument(fronts([card("x", { imageId: "cardback_any" })]), s).pages[0].slots[0];
        expect(slot.transform).toEqual([1, 0, 0, 1, 0, 0]);
    });

    it("sizes columns by their widest card and centres smaller cards", () => {
        const s = settings({ columns: 2, rows: 1 });
        const big = card("big", { bleedMode: "generate", generateBleedMm: 3 });
        const small = card("small", { bleedMode: "none" });
        const page = planDocument(fronts([big, small]), s).pages[0];
        const [b, sm] = page.slots;
        expect(b.bleedMm).toBe(3);
        expect(sm.bleedMm).toBe(0);
        // Column 2 is 63 wide (no bleed); grid = 69 + 63
        const startX = (215.9 - 132) / 2;
        expect(b.trim.x).toBeCloseTo(startX + 3, 6);
        expect(sm.trim.x).toBeCloseTo(startX + 69, 6);
        // Row height is 94 (the big card), so the small card sits 3 mm lower
        expect(sm.trim.y - b.trim.y).toBeCloseTo(0, 6);
    });

    it("keeps the image without bleed when bleed is off but a slot reserves some", () => {
        const s = settings({ bleedEdge: false, sourceSettings: { withBleedTargetMode: "global", withBleedTargetAmount: 3.175, noBleedTargetMode: "manual", noBleedTargetAmount: 2 } });
        const slot = planDocument(fronts([card("m")]), s).pages[0].slots[0];
        expect(slot.bleedMm).toBe(2);
        expect(slot.imageBleedMm).toBe(0);
        expect(slot.imageBox).toEqual(slot.trim);
    });

    it("marks blank backs: no guide, no cut lines from them", () => {
        const s = settings({ columns: 2, rows: 1 });
        const page = planDocument(fronts([card("x"), card("blank", { imageId: BLANK_CARD_IMAGE_ID })]), s).pages[0];
        expect(page.slots[1].blank).toBe(true);
        expect(page.slots[1].guide).toBeNull();
        expect(page.slots[0].guide).not.toBeNull();
        // Only the printed card's 2 vertical + 2 horizontal edges
        expect(page.cutLines).toHaveLength(4);
    });
});

describe("cut lines", () => {
    const w = guideWidthMm({ guideWidthCssPx: 1 });

    it("full lines run across the page at each trim edge, outside the card", () => {
        const page = planDocument(fronts([card("a")]), settings({ columns: 1, rows: 1 })).pages[0];
        const t = page.slots[0].trim;
        const verticals = page.cutLines.filter((r) => Math.abs(r.h - 279.4) < 1e-6);
        expect(verticals.map((r) => r.x + r.w)).toEqual([expect.closeTo(t.x, 6), expect.closeTo(t.x + 63 + w, 6)]);
        expect(page.cutLines.filter((r) => Math.abs(r.w - 215.9) < 1e-6)).toHaveLength(2);
    });

    it("edge stubs stop at the grid", () => {
        const page = planDocument(fronts([card("a")]), settings({ columns: 1, rows: 1, cutLineStyle: "edges" })).pages[0];
        const t = page.slots[0].trim;
        const top = page.cutLines.filter((r) => r.y === 0 && r.h < 270);
        expect(top).toHaveLength(2);
        expect(top[0].h).toBeCloseTo(t.y - 1, 6);
        expect(page.cutLines).toHaveLength(8);
    });

    it("none draws nothing", () => {
        expect(planDocument(fronts(many(3)), settings({ cutLineStyle: "none" })).pages[0].cutLines).toEqual([]);
    });

    it("shared edges without bleed draw on both sides when outside, once when centred", () => {
        const base = { columns: 2, rows: 1, bleedEdge: false } as const;
        const outside = planDocument(fronts(many(2)), settings({ ...base, guidePlacement: "outside" })).pages[0];
        const centre = planDocument(fronts(many(2)), settings({ ...base, guidePlacement: "center" })).pages[0];
        const vert = (p: typeof outside) => p.cutLines.filter((r) => r.h > 200).length;
        expect(vert(outside)).toBe(4); // left, shared (twice), right
        expect(vert(centre)).toBe(3);
    });

    it("a shared edge has both lines however many cards lie along it", () => {
        const shared = { bleedEdge: false, guidePlacement: "outside" } as const;
        for (const count of [4, 5, 6, 7, 8, 9]) {
            const page = planDocument(fronts(many(count)), settings(shared)).pages[0];
            const [first, , , below] = page.slots.map((sl) => sl.trim);
            const right = page.slots[1].trim;
            const at = (edge: number, start: (r: { x: number; y: number }) => number, across: (r: { w: number; h: number }) => number) =>
                page.cutLines.filter((r) => Math.abs(across(r) - w) < 1e-6 && Math.abs(start(r) + w / 2 - edge) < w).map((r) => start(r) - edge).sort((a, b) => a - b);
            expect(at(below.y, (r) => r.y, (r) => r.h), `${count} cards, horizontal`).toEqual([expect.closeTo(-w, 6), expect.closeTo(0, 6)]);
            expect(at(right.x, (r) => r.x, (r) => r.w), `${count} cards, vertical`).toEqual([expect.closeTo(-w, 6), expect.closeTo(0, 6)]);
            expect(first.y + first.h).toBeCloseTo(below.y, 6);
        }
    });

    it("the order of the cards on the page does not move a line", () => {
        const s = settings({ bleedEdge: false, guidePlacement: "outside" });
        const page = planDocument(fronts(many(7)), s).pages[0];
        const lines = (slots: typeof page.slots) => cutLineRects(s, page.grid, slots).map((r) => [r.x, r.y, r.w, r.h].map((v) => v.toFixed(4)).join(" ")).sort();
        expect(lines([...page.slots].reverse())).toEqual(lines(page.slots));
    });
});

describe("card guide", () => {
    it("is absent for style none or zero width", () => {
        expect(buildCardGuide(settings({ perCardGuideStyle: "none" }))).toBeNull();
        expect(buildCardGuide(settings({ guideWidthCssPx: 0 }))).toBeNull();
    });
    it("corners are straight segments clipped to trim plus bleed width", () => {
        const g = buildCardGuide(settings({ bleedEdgeWidthMm: 2 }))!;
        expect(g.path.some((p) => p.op === "C")).toBe(false);
        expect(g.path.filter((p) => p.op === "M")).toHaveLength(4);
        expect(g.clip).toEqual({ x: -2, y: -2, w: 67, h: 92 });
        expect(g.widthMm).toBeCloseTo(25.4 / 96, 9);
    });
    it("rounded styles use Bézier arcs", () => {
        for (const style of ["rounded-corners", "dashed-rounded-corners", "dashed-rounded-rect"] as const) {
            expect(buildCardGuide(settings({ perCardGuideStyle: style }))!.path.some((p) => p.op === "C")).toBe(true);
        }
    });
    it("solid rectangles are one closed path", () => {
        const g = buildCardGuide(settings({ perCardGuideStyle: "solid-squared-rect", guidePlacement: "inside" }))!;
        expect(g.path[0].op).toBe("M");
        expect(g.path[g.path.length - 1].op).toBe("Z");
    });
    it("solid rectangles: centre straddles the cut line (it used to be drawn like inside)", () => {
        const w = guideWidthMm({ guideWidthCssPx: 1 });
        const left = (placement: "inside" | "outside" | "center") => {
            const g = buildCardGuide(settings({ perCardGuideStyle: "solid-squared-rect", guidePlacement: placement }))!;
            return Math.min(...g.path.filter((p) => p.op === "M" || p.op === "L").map((p) => (p as { x: number }).x));
        };
        expect(left("outside")).toBeCloseTo(-w / 2, 9);
        expect(left("center")).toBeCloseTo(0, 9);
        expect(left("inside")).toBeCloseTo(w / 2, 9);
        const g = buildCardGuide(settings({ perCardGuideStyle: "solid-squared-rect", guidePlacement: "center" }))!;
        const xs = g.path.filter((p) => p.op === "L").map((p) => (p as { x: number }).x);
        expect(Math.max(...xs)).toBeCloseTo(63, 9);
    });
    it("rounded arcs stay on their circle", () => {
        const g = buildCardGuide(settings({ perCardGuideStyle: "rounded-corners", guidePlacement: "center" }))!;
        const c = g.path.find((p) => p.op === "C");
        if (!c || c.op !== "C") throw new Error("no curve");
        // Centre placement: radius 2.5 around (2.5, 2.5) for the first corner
        expect(Math.hypot(c.x - 2.5, c.y - 2.5)).toBeCloseTo(2.5, 6);
    });
});

describe("registration marks", () => {
    const { offsetMm: o, squareMm: sq, armMm: arm, lineMm: lw } = REGISTRATION_MARK;
    it("3-point landscape: square top-left and two L shapes", () => {
        const r = registrationMarkRects(279.4, 215.9, "3", false);
        expect(r).toHaveLength(5);
        expect(r[0]).toEqual({ x: o, y: o, w: sq, h: sq });
        // Top-right L: vertical bar going down, horizontal going left
        expect(r[1]).toEqual({ x: 279.4 - o - lw / 2, y: o - lw / 2, w: lw, h: arm + lw });
        expect(r[2]).toEqual({ x: 279.4 - o - arm - lw / 2, y: o - lw / 2, w: arm + lw, h: lw });
    });
    it("4-point portrait: four L shapes", () => {
        const r = registrationMarkRects(215.9, 279.4, "4", true);
        expect(r).toHaveLength(8);
        // Bottom-left L goes up and right
        expect(r[0]).toEqual({ x: o - lw / 2, y: 279.4 - o - arm - lw / 2, w: lw, h: arm + lw });
    });
    it("3-point portrait puts the square bottom-left", () => {
        const r = registrationMarkRects(215.9, 279.4, "3", true);
        expect(r[0]).toEqual({ x: o, y: 279.4 - o - sq, w: sq, h: sq });
    });
    it("none adds nothing; marks appear on every page", () => {
        expect(registrationMarkRects(100, 100, "none", false)).toEqual([]);
        const plan = planDocument(fronts(many(10)), settings({ registrationMarks: "4" }));
        expect(plan.pages.every((p) => p.registrationMarks.length === 8)).toBe(true);
    });
});

describe("helpers", () => {
    it("uniform slot trims match the planned trims of a full page", () => {
        const s = settings({ cardSpacingMm: 1.5, cardPositionX: 2 });
        const planned = planDocument(fronts(many(9)), s).pages[0].slots.map((sl) => sl.trim);
        const uniform = uniformSlotTrims(s, 1, { x: 2, y: 0 });
        uniform.forEach((t, i) => {
            expect(t.x).toBeCloseTo(planned[i].x, 9);
            expect(t.y).toBeCloseTo(planned[i].y, 9);
        });
    });
    it("card pixel size follows the resolution", () => {
        expect(cardPixelSize(1, 600, STD)).toEqual({ width: 1535, height: 2126 });
        expect(cardPixelSize(0, 300, STD)).toEqual({ width: 744, height: 1039 });
    });
    it("slot transform without rotation is a translation", () => {
        expect(slotTransform(10, 10, 0, 2, 3)).toEqual([1, 0, 0, 1, 2, 3]);
    });
});
