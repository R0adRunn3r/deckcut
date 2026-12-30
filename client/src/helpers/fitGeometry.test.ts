import { describe, it, expect } from "vitest";
import { bleedGeometry, shaderPictureBox, pictureMapping } from "./webglImageProcessing";
import { cardPixelSize } from "./pdf/pageLayout";
import { faceSource } from "./pdf/cardRender";
import type { FaceRenderSettings } from "./pdf/cardFace";
import { cornerZoneMm, cornerZonePx } from "./bleedFill";
import { MM_TO_PX } from "@/constants/commonConstants";
import { CARD_SIZE_PRESETS, STANDARD_CARD_SIZE, type CardSize } from "./cardSize";
import { DarkenMode, type CardOption } from "../../../shared/types";

const SIZES: CardSize[] = [
    ...CARD_SIZE_PRESETS.map((p) => ({ widthMm: p.widthMm, heightMm: p.heightMm, cornerRadiusMm: p.cornerRadiusMm })),
    { widthMm: 88, heightMm: 63, cornerRadiusMm: 2.5 },
    { widthMm: 10, heightMm: 10, cornerRadiusMm: 0 },
    { widthMm: 200, heightMm: 280, cornerRadiusMm: 4 },
];
const px300 = (mm: number) => Math.round((mm / 25.4) * 300);

describe("bleedGeometry at any card size", () => {
    for (const card of SIZES) {
        const name = `${card.widthMm} x ${card.heightMm}`;
        it(`${name}: the exact render is the face as the page lays it out, the picture on the trim`, () => {
            for (const [bleed, dpi] of [[0, 600], [1, 900], [3.175, 1200], [2, 2400]] as const) {
                const g = bleedGeometry(px300(card.widthMm), px300(card.heightMm), bleed, { card, unit: "mm", dpi, exact: true });
                const face = cardPixelSize(bleed, dpi, { cardWidthMm: card.widthMm, cardHeightMm: card.heightMm });
                expect([g.finalWidth, g.finalHeight]).toEqual([face.width, face.height]);
                // The trim: the card's millimetres at this face's pixels per millimetre
                expect(g.targetCardWidth).toBeCloseTo((card.widthMm * face.width) / (card.widthMm + 2 * bleed), 9);
                expect(g.targetCardHeight).toBeCloseTo((card.heightMm * face.height) / (card.heightMm + 2 * bleed), 9);
                expect(g.picWidth).toBeCloseTo(g.targetCardWidth, 9);
                expect(g.picHeight).toBeCloseTo(g.targetCardHeight, 9);
                expect(g.picOffsetX).toBeCloseTo((face.width - g.targetCardWidth) / 2, 9);
                expect(g.picOffsetY).toBeCloseTo((face.height - g.targetCardHeight) / 2, 9);
            }
        });

        it(`${name}: the rounded render sizes the card and its bleed in whole pixels`, () => {
            const g = bleedGeometry(px300(card.widthMm), px300(card.heightMm), 1, { card, unit: "mm", dpi: 600 });
            expect(g.targetCardWidth).toBe(MM_TO_PX(card.widthMm, 600));
            expect(g.targetCardHeight).toBe(MM_TO_PX(card.heightMm, 600));
            expect(g.finalWidth).toBe(MM_TO_PX(card.widthMm, 600) + 2 * MM_TO_PX(1, 600));
            expect(g.finalHeight).toBe(MM_TO_PX(card.heightMm, 600) + 2 * MM_TO_PX(1, 600));
        });

        it(`${name}: a print-ready picture's trim lands on the card's trim, one scale`, () => {
            const b = 3.175;
            const sw = px300(card.widthMm + 2 * b), sh = px300(card.heightMm + 2 * b);
            const g = bleedGeometry(sw, sh, 5, { card, unit: "mm", dpi: 600, inputBleed: b });
            expect(g.scaleX).toBe(g.scaleY);
            // The source's own bleed is b / (W + 2b) of its width
            const srcBleed = (b / (card.widthMm + 2 * b)) * sw;
            expect(g.sourceOffsetX).toBeCloseTo(srcBleed, 6);
            expect(g.picWidth).toBeCloseTo(sw * g.scaleX, 9);
            // The whole source is picture: it starts before the trim by its own bleed
            expect(g.bleed - g.picOffsetX).toBeCloseTo(srcBleed * g.scaleX, 6);
        });
    }

    it("the standard card's numbers are the ones every render had", () => {
        const g = bleedGeometry(745, 1040, 1, { card: STANDARD_CARD_SIZE, unit: "mm", dpi: 600 });
        expect([g.targetCardWidth, g.targetCardHeight, g.bleed, g.finalWidth, g.finalHeight]).toEqual([1488, 2079, 24, 1536, 2127]);
        const e = bleedGeometry(745, 1040, 1, { card: STANDARD_CARD_SIZE, unit: "mm", dpi: 600, exact: true });
        expect([e.finalWidth, e.finalHeight]).toEqual([1535, 2126]);
        // "cover" is the default and changes nothing
        expect(bleedGeometry(745, 1040, 1, { card: STANDARD_CARD_SIZE, fit: "cover", unit: "mm", dpi: 600, exact: true })).toEqual(e);
    });
});

describe("a picture of another shape", () => {
    const card = STANDARD_CARD_SIZE;

    it("fill: covers the trim with one scale, the longer side trimmed evenly", () => {
        for (const exact of [false, true]) {
            const g = bleedGeometry(1400, 1000, 1, { card, unit: "mm", dpi: 600, exact });
            // One scale in millimetres (the exact layout spreads the rounding of the face per axis)
            const kx = g.finalWidth / (exact ? 65 : g.finalWidth / (g.finalWidth / 65)), ky = g.finalHeight / 90;
            if (!exact) expect(g.scaleX).toBe(g.scaleY);
            else expect(g.scaleX / kx).toBeCloseTo(g.scaleY / ky, 9);
            // The whole height of the source is used, the width trimmed equally on both sides
            expect(g.sourceOffsetY).toBeCloseTo(0, 6);
            expect(g.sourceOffsetX).toBeGreaterThan(0);
            expect(g.sourceOffsetX).toBeCloseTo((1400 - g.targetCardWidth / g.scaleX) / 2, 6);
            // The picture is the trim
            expect(g.picWidth).toBeCloseTo(g.targetCardWidth, 9);
            expect(g.picHeight).toBeCloseTo(g.targetCardHeight, 9);
        }
    });

    it("whole: fits inside the trim with one scale, centred, the source untrimmed", () => {
        for (const exact of [false, true]) {
            // A wide picture on a tall card: full width, a gap above and below
            const g = bleedGeometry(1400, 1000, 1, { card, fit: "contain", unit: "mm", dpi: 600, exact });
            const bleedY = exact ? (g as { bleedY?: number }).bleedY ?? g.bleed : g.bleed;
            expect(g.picWidth).toBeCloseTo(g.targetCardWidth, 6);
            expect(g.picHeight).toBeLessThan(g.targetCardHeight);
            expect(g.picOffsetX).toBeCloseTo(g.bleed, 6);
            expect(g.picOffsetY - bleedY).toBeCloseTo((g.targetCardHeight - g.picHeight) / 2, 6);
            expect(g.picSrcOffsetX).toBe(0);
            expect(g.picSrcOffsetY).toBe(0);
            // In proportion: the picture's box has the source's shape
            if (!exact) {
                expect(g.scaleX).toBe(g.scaleY);
                expect(g.picWidth / g.picHeight).toBeCloseTo(1.4, 9);
            } else {
                const kx = g.finalWidth / 65, ky = g.finalHeight / 90;
                expect((g.picWidth / kx) / (g.picHeight / ky)).toBeCloseTo(1.4, 9);
            }
            // The trim's corner maps outside the source above it: that is the gap
            expect(g.sourceOffsetY).toBeLessThan(0);
            expect(g.sourceOffsetX).toBeCloseTo(0, 6);
        }
        // A tall picture on a wide card: full height, a gap left and right
        const wide = { widthMm: 88, heightMm: 63, cornerRadiusMm: 2.5 };
        const t = bleedGeometry(600, 1200, 0, { card: wide, fit: "contain", unit: "mm", dpi: 300 });
        expect(t.picHeight).toBeCloseTo(t.targetCardHeight, 6);
        expect(t.picWidth).toBeCloseTo(t.targetCardHeight / 2, 6);
        expect(t.picOffsetX).toBeCloseTo((t.targetCardWidth - t.picWidth) / 2, 6);
    });

    it("whole on a picture that is the card's shape is the same as filling", () => {
        const a = bleedGeometry(630, 880, 1, { card, fit: "contain", unit: "mm", dpi: 600 });
        const b = bleedGeometry(630, 880, 1, { card, unit: "mm", dpi: 600 });
        // (to within the pixel the card's whole-pixel size is off the picture's exact shape)
        expect(Math.abs(a.picWidth - b.picWidth)).toBeLessThan(1);
        expect(Math.abs(a.picHeight - b.picHeight)).toBeLessThan(1);
        expect(Math.abs(a.picOffsetX - b.picOffsetX)).toBeLessThan(1);
        expect(a.scaleX).toBeCloseTo(b.scaleX, 2);
    });

    it("the shaders' picture box and the filter's mapping follow the fitted picture", () => {
        const g = bleedGeometry(1400, 1000, 3, { card, fit: "contain", unit: "mm", dpi: 900, exact: true });
        const box = shaderPictureBox(g, true);
        expect(Number.isInteger(box.x) && Number.isInteger(box.y) && Number.isInteger(box.w) && Number.isInteger(box.h)).toBe(true);
        expect(Math.abs(box.w - g.picWidth)).toBeLessThanOrEqual(1);
        expect(Math.abs(box.h - g.picHeight)).toBeLessThanOrEqual(1);
        const { mx, my } = pictureMapping(g, 1000);
        // The picture's left edge is the source's left edge, its right edge the source's right edge
        expect(mx.a * (g.picOffsetX + 0.5) + mx.b).toBeCloseTo(0.5 / g.scaleX - 0.5, 6);
        expect(mx.a * (g.picOffsetX + g.picWidth - 0.5) + mx.b).toBeCloseTo(1400 - 0.5 / g.scaleX - 0.5, 6);
        expect(Number.isFinite(my.a) && Number.isFinite(my.b)).toBe(true);
    });
});

describe("how a face's source is read (faceSource)", () => {
    const settings = (over: Partial<FaceRenderSettings> = {}): FaceRenderSettings => ({
        dpi: 600, bleedEdge: true, bleedEdgeWidthMm: 1,
        sourceSettings: { withBleedTargetMode: "global", withBleedTargetAmount: 3.175, noBleedTargetMode: "global", noBleedTargetAmount: 1 },
        withBleedSourceAmount: 3.175, darkenMode: DarkenMode.None, darkenThreshold: 30, darkenContrast: 2, darkenEdgeWidth: 0.1,
        darkenAmount: 1, darkenBrightness: -50, darkenAutoDetect: true, darkenApplyToScryfall: true, darkenApplyToMpc: false,
        darkenApplyToUploads: false, darkenApplyToCardbacks: false, apiBase: "", serverAvailable: false,
        cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5, ...over,
    });
    const card = (extra: Partial<CardOption> = {}): CardOption => ({ uuid: "c", name: "c", order: 0, isUserUpload: true, imageId: "i", ...extra }) as CardOption;

    it("keeps a card-shaped picture as its card declares it", () => {
        expect(faceSource({ card: card(), settings: settings() }, { width: 745, height: 1040 })).toEqual({ hasBuiltInBleed: false, existingBleedMm: 0, whole: false });
        expect(faceSource({ card: card({ hasBuiltInBleed: true }), settings: settings() }, { width: 816, height: 1110 }))
            .toEqual({ hasBuiltInBleed: true, existingBleedMm: 3.175, whole: false });
        expect(faceSource({ card: card({ hasBuiltInBleed: true, existingBleedMm: 2 }), settings: settings() }, { width: 670, height: 920 }))
            .toEqual({ hasBuiltInBleed: true, existingBleedMm: 2, whole: false });
    });

    it("takes the built-in bleed away from a picture of another shape, whatever its flag", () => {
        const square = { width: 1000, height: 1000 };
        expect(faceSource({ card: card({ hasBuiltInBleed: true }), settings: settings() }, square)).toEqual({ hasBuiltInBleed: false, existingBleedMm: 0, whole: false });
        expect(faceSource({ card: card(), settings: settings() }, square)).toEqual({ hasBuiltInBleed: false, existingBleedMm: 0, whole: false });
    });

    it("shows it whole only when the project says so", () => {
        const square = { width: 1000, height: 1000 };
        expect(faceSource({ card: card({ hasBuiltInBleed: true }), settings: settings({ pictureFit: "whole" }) }, square).whole).toBe(true);
        expect(faceSource({ card: card(), settings: settings({ pictureFit: "fill" }) }, square).whole).toBe(false);
        // A card-shaped picture is never "whole": it already is the card
        expect(faceSource({ card: card(), settings: settings({ pictureFit: "whole" }) }, { width: 745, height: 1040 }).whole).toBe(false);
        // 600 x 825 is 1.59 % off: still the card's shape
        expect(faceSource({ card: card(), settings: settings({ pictureFit: "whole" }) }, { width: 600, height: 825 }).whole).toBe(false);
    });

    it("reads an automatic card from its picture against this card size, whatever its last reading was", () => {
        const tarot = settings({ cardWidthMm: 70, cardHeightMm: 120, cardCornerRadiusMm: 3, pictureFit: "whole" });
        // A print-ready Tarot picture uploaded in Auto while the project was Standard: last read as "no bleed"
        const stale = card({ hasBuiltInBleed: false, autoBleed: true });
        expect(faceSource({ card: stale, settings: tarot }, { width: 902, height: 1492 })).toEqual({ hasBuiltInBleed: true, existingBleedMm: 3.175, whole: false });
        // The same card declared "no bleed" by a person is another shape there
        expect(faceSource({ card: card({ hasBuiltInBleed: false, autoBleed: false }), settings: tarot }, { width: 902, height: 1492 }))
            .toEqual({ hasBuiltInBleed: false, existingBleedMm: 0, whole: true });
        // And the other way: last read as print-ready under Tarot, now on a standard card
        expect(faceSource({ card: card({ hasBuiltInBleed: true, autoBleed: true }), settings: settings() }, { width: 745, height: 1040 }))
            .toEqual({ hasBuiltInBleed: false, existingBleedMm: 0, whole: false });
        // The project's own bleed amount is what a print-ready picture carries
        expect(faceSource({ card: stale, settings: { ...tarot, withBleedSourceAmount: 3 } }, { width: 898, height: 1488 }).existingBleedMm).toBe(3);
    });

    it("draws a card-shaped picture declared \"with bleed\" as the card, without cutting anything away", () => {
        // A custom back kept in the library is always "with bleed"; this one is exactly the card's shape
        const back = card({ imageId: "cardback_1700000000_abc", hasBuiltInBleed: true, isUserUpload: false });
        for (const fit of ["fill", "whole"] as const) {
            expect(faceSource({ card: back, settings: settings({ pictureFit: fit }) }, { width: 745, height: 1040 })).toEqual({ hasBuiltInBleed: false, existingBleedMm: 0, whole: false });
        }
        // One that is the bleed shape is drawn with its bleed, as declared
        expect(faceSource({ card: back, settings: settings() }, { width: 816, height: 1110 })).toEqual({ hasBuiltInBleed: true, existingBleedMm: 3.175, whole: false });
    });

    it("always fills the card with a back that comes with the app", () => {
        const tarot = settings({ cardWidthMm: 70, cardHeightMm: 120, cardCornerRadiusMm: 3, pictureFit: "whole" });
        const own = card({ imageId: "cardback_builtin_mtg", hasBuiltInBleed: false, isUserUpload: false });
        expect(faceSource({ card: own, settings: tarot }, { width: 1104, height: 1616 })).toEqual({ hasBuiltInBleed: false, existingBleedMm: 0, whole: false });
        expect(faceSource({ card: own, settings: settings({ pictureFit: "whole" }) }, { width: 1104, height: 1616 }).whole).toBe(false);
        // A back the user added is the user's picture: it follows the project's fit
        const users = card({ imageId: "cardback_1700000000_abc", hasBuiltInBleed: false, isUserUpload: false });
        expect(faceSource({ card: users, settings: tarot }, { width: 1104, height: 1616 }).whole).toBe(true);
    });

    it("follows the card size", () => {
        const tarot = settings({ cardWidthMm: 70, cardHeightMm: 120, cardCornerRadiusMm: 3, pictureFit: "whole" });
        expect(faceSource({ card: card(), settings: tarot }, { width: 745, height: 1040 }).whole).toBe(true);
        expect(faceSource({ card: card(), settings: tarot }, { width: 827, height: 1417 }).whole).toBe(false);
    });
});

describe("the rounded-corner zone", () => {
    it("is 4.5 mm on a standard card, in the pixels every render used", () => {
        expect(cornerZoneMm(2.5, 63, 88)).toBe(4.5);
        for (const dpi of [72, 300, 600, 900, 1200, 2400, 4400]) {
            expect(cornerZonePx(2.5, MM_TO_PX(63, dpi), MM_TO_PX(88, dpi), dpi)).toBe(MM_TO_PX(4.5, dpi));
        }
    });

    it("is none for square corners: the picture is kept to its corners", () => {
        expect(cornerZoneMm(0, 63, 88)).toBe(0);
        expect(cornerZonePx(0, 1488, 2079, 600)).toBe(0);
    });

    it("stops at half the shorter side: a round token", () => {
        expect(cornerZoneMm(35, 70, 70)).toBe(35);
        expect(cornerZoneMm(15, 30, 40)).toBe(15);
        expect(cornerZoneMm(4, 10, 10)).toBe(5);
        expect(cornerZonePx(35, 827, 827, 300)).toBe(413);
        // The zone never crosses the middle of the picture box, whatever the rounding
        for (const side of [101, 118, 827, 1001]) expect(cornerZonePx(side, side, side, 300) * 2).toBeLessThanOrEqual(side);
    });

    it("follows the corner radius", () => {
        expect(cornerZoneMm(3, 59, 86)).toBe(5);
        expect(cornerZoneMm(3.175, 63.5, 88.9)).toBeCloseTo(5.175, 12);
    });
});
