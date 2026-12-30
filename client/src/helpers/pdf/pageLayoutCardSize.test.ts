import { describe, it, expect } from "vitest";
import type { CardOption } from "../../../../shared/types";
import {
    buildCardGuide, cardPixelSize, toLayoutSettings, uniformSlotTrims,
    type LayoutSourceSettings, type PlannedPage, type PathSeg, type Rect,
} from "./pageLayout";
import { planExportPages } from "./backPages";
import { CARD_SIZE_PRESETS, maxCardSizeMm, maxGrid, type CardSize } from "../cardSize";
import { generatePerCardGuide, type GuideStyle } from "../cutGuideUtils";

const A4 = { widthMm: 210, heightMm: 297 };
const SOURCE = { withBleedTargetMode: "global", withBleedTargetAmount: 3.175, noBleedTargetMode: "global", noBleedTargetAmount: 1 } as const;

/** The sizes far from a trading card, with the presets */
const SIZES: Array<{ name: string; card: CardSize }> = [
    ...CARD_SIZE_PRESETS.map((p) => ({ name: p.id, card: { widthMm: p.widthMm, heightMm: p.heightMm, cornerRadiusMm: p.cornerRadiusMm } })),
    { name: "landscape 88 x 63", card: { widthMm: 88, heightMm: 63, cornerRadiusMm: 2.5 } },
    { name: "chit 10 x 10", card: { widthMm: 10, heightMm: 10, cornerRadiusMm: 0 } },
    { name: "round token 30", card: { widthMm: 30, heightMm: 30, cornerRadiusMm: 15 } },
    { name: "board 200 x 280", card: { widthMm: 200, heightMm: 280, cornerRadiusMm: 4 } },
    { name: "largest on A4", card: { ...maxCardSizeMm(A4, 1), cornerRadiusMm: 2.5 } },
];

function settings(card: CardSize, over: Partial<LayoutSourceSettings> = {}): LayoutSourceSettings {
    const bleed = over.bleedEdge === false ? 0 : (over.bleedEdgeWidthMm ?? 1);
    const grid = maxGrid(A4, card, bleed, over.cardSpacingMm ?? 0);
    return {
        pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm",
        cardWidthMm: card.widthMm, cardHeightMm: card.heightMm, cardCornerRadiusMm: card.cornerRadiusMm,
        columns: grid.columns, rows: grid.rows, cardSpacingMm: 0, cardPositionX: 0, cardPositionY: 0,
        useCustomBackOffset: false, cardBackPositionX: 0, cardBackPositionY: 0, perCardBackOffsets: {},
        bleedEdge: true, bleedEdgeWidthMm: 1, sourceSettings: { ...SOURCE, noBleedTargetAmount: bleed },
        guideColor: "#39FF14", guideWidthCssPx: 1, cutLineStyle: "full", perCardGuideStyle: "corners",
        guidePlacement: "outside", cutGuideLengthMm: 6.25, registrationMarks: "none", registrationMarksPortrait: false,
        ...over,
    };
}

const card = (i: number, extra: Partial<CardOption> = {}): CardOption =>
    ({ uuid: `c${i}`, name: `Card ${i}`, order: i, imageId: `img${i}`, isUserUpload: true, ...extra }) as CardOption;
const cards = (n: number, extra: (i: number) => Partial<CardOption> = () => ({})) => Array.from({ length: n }, (_, i) => card(i, extra(i)));

function plan(s: LayoutSourceSettings, list: CardOption[], mode: "fronts" | "backs" | "duplex" = "fronts", flip: "long" | "short" = "long"): PlannedPage[] {
    const src = { fronts: list, backOf: (f: CardOption) => card(1000 + f.order, { uuid: `back-${f.uuid}`, linkedFrontId: f.uuid }), isFlipped: () => false };
    const two = mode === "duplex" ? { mode: "automatic" as const, flip, backOrder: "same" as const, correction: null, backs: "own" as const, backGuides: true } : null;
    return planExportPages(mode, src, toLayoutSettings(s), two).pages;
}

const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w - 1e-9 && b.x < a.x + a.w - 1e-9 && a.y < b.y + b.h - 1e-9 && b.y < a.y + a.h - 1e-9;

describe("page layout at any card size", () => {
    for (const { name, card: size } of SIZES) {
        describe(name, () => {
            for (const variant of ["bleed 1", "no bleed", "bleed 3", "spacing 2"] as const) {
                it(`lays every card out at its size (${variant})`, () => {
                    const over: Partial<LayoutSourceSettings> = variant === "no bleed" ? { bleedEdge: false }
                        : variant === "bleed 3" ? { bleedEdgeWidthMm: 3 }
                            : variant === "spacing 2" ? { cardSpacingMm: 2 } : {};
                    // The largest card of the page is laid out with the bleed it was sized for
                    if (name === "largest on A4" && variant === "bleed 3") return;
                    const s = settings(size, over);
                    const bleed = s.bleedEdge ? s.bleedEdgeWidthMm : 0;
                    const perPage = s.columns * s.rows;
                    const pages = plan(s, cards(perPage + 1));
                    expect(pages).toHaveLength(2);
                    const full = pages[0];
                    expect(full.slots).toHaveLength(perPage);
                    for (const slot of full.slots) {
                        // The trim box is the card, to the last decimal
                        expect(slot.trim.w).toBe(size.widthMm);
                        expect(slot.trim.h).toBe(size.heightMm);
                        expect(slot.bleedMm).toBe(bleed);
                        expect(slot.imageBox.w).toBeCloseTo(size.widthMm + 2 * bleed, 9);
                        expect(slot.imageBox.h).toBeCloseTo(size.heightMm + 2 * bleed, 9);
                        expect(slot.imageBox.x).toBeCloseTo(slot.trim.x - bleed, 9);
                        // The bleed box stays on the page
                        expect(slot.imageBox.x).toBeGreaterThanOrEqual(-1e-9);
                        expect(slot.imageBox.y).toBeGreaterThanOrEqual(-1e-9);
                        expect(slot.imageBox.x + slot.imageBox.w).toBeLessThanOrEqual(210 + 1e-9);
                        expect(slot.imageBox.y + slot.imageBox.h).toBeLessThanOrEqual(297 + 1e-9);
                    }
                    // No two trim boxes overlap, and neighbours sit a spacing plus two bleeds apart
                    for (let i = 0; i < full.slots.length; i++) {
                        for (let j = i + 1; j < full.slots.length; j++) expect(overlap(full.slots[i].trim, full.slots[j].trim)).toBe(false);
                    }
                    if (s.columns > 1) {
                        const [a, b] = full.slots;
                        expect(b.trim.x - (a.trim.x + a.trim.w)).toBeCloseTo(2 * bleed + s.cardSpacingMm, 9);
                    }
                    if (s.rows > 1) {
                        const a = full.slots[0], b = full.slots[s.columns];
                        expect(b.trim.y - (a.trim.y + a.trim.h)).toBeCloseTo(2 * bleed + s.cardSpacingMm, 9);
                    }
                    // The grid is centred on the page
                    const left = Math.min(...full.slots.map((sl) => sl.imageBox.x));
                    const right = Math.max(...full.slots.map((sl) => sl.imageBox.x + sl.imageBox.w));
                    const top = Math.min(...full.slots.map((sl) => sl.imageBox.y));
                    const bottom = Math.max(...full.slots.map((sl) => sl.imageBox.y + sl.imageBox.h));
                    expect(left).toBeCloseTo(210 - right, 9);
                    expect(top).toBeCloseTo(297 - bottom, 9);
                    // A partial last page keeps its card where a full page has its first
                    expect(pages[1].slots).toHaveLength(1);
                    expect(pages[1].slots[0].trim).toEqual(full.slots[0].trim);
                    // The cutting template's slots are the same trim boxes
                    const trims = uniformSlotTrims(toLayoutSettings(s), bleed, { x: 0, y: 0 });
                    expect(trims).toHaveLength(perPage);
                    trims.forEach((t, i) => {
                        expect(t.x).toBeCloseTo(full.slots[i].trim.x, 9);
                        expect(t.y).toBeCloseTo(full.slots[i].trim.y, 9);
                        expect([t.w, t.h]).toEqual([size.widthMm, size.heightMm]);
                    });
                    // Cut lines run along trim edges
                    const edgesX = new Set(full.slots.flatMap((sl) => [sl.trim.x, sl.trim.x + sl.trim.w]).map((v) => v.toFixed(4)));
                    const vertical = full.cutLines.filter((r) => r.h > r.w);
                    expect(vertical.length).toBeGreaterThan(0);
                    const half = vertical[0].w / 2;
                    for (const line of vertical) {
                        const centre = line.x + half;
                        expect([...edgesX].some((e) => Math.abs(Number(e) - centre) <= half + 1e-3)).toBe(true);
                    }
                });
            }

            it("puts each back behind its front, for both flips", () => {
                const s = settings(size, { cardPositionX: 1.5, cardPositionY: -1 });
                const n = Math.min(5, s.columns * s.rows);
                for (const flip of ["long", "short"] as const) {
                    const pages = plan(s, cards(n), "duplex", flip);
                    const [front, back] = pages;
                    expect(back.side).toBe("back");
                    front.slots.forEach((f, i) => {
                        const b = back.slots[i];
                        expect([b.trim.w, b.trim.h]).toEqual([size.widthMm, size.heightMm]);
                        if (flip === "long") {
                            // Turned about the long edge of a portrait page: mirrored left to right
                            expect(b.trim.x).toBeCloseTo(210 - f.trim.x - f.trim.w, 9);
                            expect(b.trim.y).toBeCloseTo(f.trim.y, 9);
                            expect(b.turned).toBe(false);
                        } else {
                            expect(b.trim.x).toBeCloseTo(f.trim.x, 9);
                            expect(b.trim.y).toBeCloseTo(297 - f.trim.y - f.trim.h, 9);
                            expect(b.turned).toBe(true);
                        }
                    });
                }
                const backsOnly = plan(s, cards(n), "backs");
                const fronts = plan(s, cards(n));
                backsOnly[0].slots.forEach((b, i) => expect(b.trim.x).toBeCloseTo(210 - fronts[0].slots[i].trim.x - size.widthMm, 9));
            });

            it("gives the face its pixels at every resolution", () => {
                for (const dpi of [300, 900, 1200, 2400]) {
                    for (const bleed of [0, 1, 3.175]) {
                        const px = cardPixelSize(bleed, dpi, { cardWidthMm: size.widthMm, cardHeightMm: size.heightMm });
                        expect(px.width).toBe(Math.round(((size.widthMm + 2 * bleed) / 25.4) * dpi));
                        expect(px.height).toBe(Math.round(((size.heightMm + 2 * bleed) / 25.4) * dpi));
                    }
                }
            });
        });
    }

    it("grows a column and a row to a card with its own wider bleed, and centres the others in them", () => {
        const size = { widthMm: 59, heightMm: 86, cornerRadiusMm: 3 };
        const s = settings(size, { columns: 3, rows: 3 });
        const list = cards(9, (i) => (i === 4 ? { bleedMode: "generate", generateBleedMm: 3 } : i === 2 ? { bleedMode: "none" } : {}));
        const [page] = plan(s, list);
        expect(page.grid.colWidths).toEqual([61, 65, 61]);
        expect(page.grid.rowHeights).toEqual([88, 92, 88]);
        for (const slot of page.slots) expect([slot.trim.w, slot.trim.h]).toEqual([59, 86]);
        expect(page.slots[4].bleedMm).toBe(3);
        expect(page.slots[2].bleedMm).toBe(0);
        // Cards of one column share their trim's left edge; of one row, its top
        expect(page.slots[1].trim.x).toBeCloseTo(page.slots[4].trim.x, 9);
        expect(page.slots[7].trim.x).toBeCloseTo(page.slots[4].trim.x, 9);
        expect(page.slots[3].trim.y).toBeCloseTo(page.slots[4].trim.y, 9);
        expect(page.slots[2].trim.y).toBeCloseTo(page.slots[0].trim.y, 9);
        expect(page.slots[2].imageBox).toEqual(page.slots[2].trim);
    });
});

describe("card guides at any size and corner radius", () => {
    const STYLES: GuideStyle[] = ["corners", "rounded-corners", "dashed-corners", "dashed-rounded-corners", "solid-rounded-rect", "dashed-rounded-rect", "solid-squared-rect", "dashed-squared-rect"];
    const finite = (path: PathSeg[]) => path.every((s) => Object.values(s).every((v) => typeof v !== "number" || Number.isFinite(v)));

    for (const { name, card: size } of SIZES) {
        it(`${name}: every style and placement gives a finite path within the card and its bleed`, () => {
            for (const style of STYLES) {
                for (const placement of ["inside", "outside", "center"] as const) {
                    const guide = buildCardGuide(toLayoutSettings(settings(size, { perCardGuideStyle: style, guidePlacement: placement, guideWidthCssPx: 2 })))!;
                    expect(guide).not.toBeNull();
                    expect(guide.path.length).toBeGreaterThan(0);
                    expect(finite(guide.path)).toBe(true);
                    expect(guide.clip).toEqual({ x: -1, y: -1, w: size.widthMm + 2, h: size.heightMm + 2 });
                    const reach = guide.widthMm + 1e-6;
                    for (const seg of guide.path) {
                        if (seg.op === "Z") continue;
                        expect(seg.x).toBeGreaterThanOrEqual(-reach);
                        expect(seg.x).toBeLessThanOrEqual(size.widthMm + reach);
                        expect(seg.y).toBeGreaterThanOrEqual(-reach);
                        expect(seg.y).toBeLessThanOrEqual(size.heightMm + reach);
                    }
                }
            }
        });
    }

    it("square corners: the rounded styles draw no arc", () => {
        for (const style of ["rounded-corners", "dashed-rounded-corners", "dashed-rounded-rect"] as const) {
            const commands = generatePerCardGuide(63, 88, 0, 0.5, style, "outside", 6.25);
            expect(commands.length).toBeGreaterThan(0);
            expect(commands.some((c) => c.type === "arc")).toBe(false);
        }
        const guide = buildCardGuide(toLayoutSettings(settings({ widthMm: 63, heightMm: 88, cornerRadiusMm: 0 }, { perCardGuideStyle: "solid-rounded-rect", guidePlacement: "center" })))!;
        expect(guide.path.some((s) => s.op === "C")).toBe(false);
    });

    it("a round token: the arcs have the card's radius and the legs do not cross the middle", () => {
        const commands = generatePerCardGuide(30, 30, 15, 0.5, "dashed-rounded-rect", "center", 6.25);
        const arcs = commands.filter((c) => c.type === "arc");
        expect(arcs.length).toBeGreaterThan(0);
        for (const c of arcs) if (c.type === "arc") expect(c.r).toBeCloseTo(15, 9);
        for (const c of commands) {
            if (c.type === "arc") continue;
            expect(c.x).toBeGreaterThanOrEqual(-1e-9);
            expect(c.x).toBeLessThanOrEqual(30 + 1e-9);
        }
        // A radius beyond half the side is drawn as half the side
        const over = generatePerCardGuide(30, 30, 40, 0.5, "rounded-corners", "center", 6.25);
        for (const c of over) if (c.type === "arc") expect(c.r).toBeCloseTo(15, 9);
    });

    it("a chit smaller than the corner marks: the legs stop at the middle of each side", () => {
        const commands = generatePerCardGuide(10, 10, 0, 0.26, "corners", "center", 6.25);
        for (const c of commands) {
            if (c.type === "arc") continue;
            expect(c.x).toBeGreaterThanOrEqual(-1e-9);
            expect(c.x).toBeLessThanOrEqual(10 + 1e-9);
            expect(c.y).toBeGreaterThanOrEqual(-1e-9);
            expect(c.y).toBeLessThanOrEqual(10 + 1e-9);
        }
        // Each corner's legs are 5 mm: none reaches past the middle of a side into the next corner's
        const lines = commands.filter((c) => c.type === "lineTo" || c.type === "moveTo") as Array<{ x: number; y: number }>;
        expect(lines.some((p) => Math.abs(p.x - 5) < 1e-9 || Math.abs(p.y - 5) < 1e-9)).toBe(true);
    });

    it("the standard card's guides are what they always were", () => {
        const commands = generatePerCardGuide(63, 88, 2.5, 0.2645833333333333, "rounded-corners", "outside", 6.25);
        const arcs = commands.filter((c) => c.type === "arc");
        expect(arcs).toHaveLength(4);
        for (const c of arcs) if (c.type === "arc") expect(c.r).toBeCloseTo(2.5 + 0.2645833333333333 / 2, 12);
    });
});
