import { describe, it, expect } from "vitest";
import {
    BLEED_FILLS, cornerZoneMm, DEFAULT_BLEED_FILL, MIRROR_BLEND_MM, SOFT_BLUR_MAX_MM,
    distanceOutside, exactBleedBandMm, exactFillEdgesMm, wholePictureGapMm, generatedBleedWidthMm, hexToRgb255, insideRoundedBy, isBleedFill, mirrorWeight, normaliseHexColor,
    preparedFillKey, reflectIntoBox, resolveBleedFill, rgb255ToHex, softBlurRadiusMm,
} from "./bleedFill";
import { BLEED_FILL_GLSL, FS_FINAL } from "./webgl/shaders";
import { bleedGeometry } from "./webglImageProcessing";
import { MM_TO_PX } from "@/constants/commonConstants";
import { STANDARD_CARD_SIZE } from "@/helpers/cardSize";

const project = (extra: Partial<typeof DEFAULT_BLEED_FILL> = {}) => ({ ...DEFAULT_BLEED_FILL, ...extra });

describe("resolveBleedFill", () => {
    it("is extend by default, for cards and projects that predate fills", () => {
        expect(resolveBleedFill({}, project())).toEqual({ type: "extend", color: null, colorSource: null, key: "extend", darkenBleed: true });
        expect(resolveBleedFill(undefined, undefined).key).toBe("extend");
        expect(preparedFillKey({})).toBe("extend");
        expect(preparedFillKey(undefined)).toBe("extend");
    });
    it("takes the card's own type before the project's", () => {
        expect(resolveBleedFill({}, project({ bleedFill: "mirror" })).key).toBe("mirror");
        expect(resolveBleedFill({ bleedFill: "mirror-soft" }, project({ bleedFill: "mirror" })).key).toBe("mirror-soft");
        expect(resolveBleedFill({ bleedFill: "extend" }, project({ bleedFill: "solid" })).key).toBe("extend");
    });
    it("ignores values that are not fills", () => {
        expect(resolveBleedFill({ bleedFill: "blur" as never }, project({ bleedFill: "mirror" })).key).toBe("mirror");
        expect(resolveBleedFill({}, { bleedFill: "nonsense" as never }).key).toBe("extend");
    });
    it("solid colour: the card's, else the project's fixed one, else the border", () => {
        const fixed = project({ bleedFill: "solid", bleedSolidMode: "fixed", bleedSolidColor: "#336699" });
        expect(resolveBleedFill({ bleedFillColor: "#ABC" }, fixed)).toEqual({ type: "solid", color: "#aabbcc", colorSource: "card", key: "solid:#aabbcc", darkenBleed: false });
        expect(resolveBleedFill({}, fixed)).toEqual({ type: "solid", color: "#336699", colorSource: "project", key: "solid:#336699", darkenBleed: false });
        const border = project({ bleedFill: "solid", bleedSolidMode: "border", bleedSolidColor: "#336699" });
        expect(resolveBleedFill({}, border)).toEqual({ type: "solid", color: null, colorSource: "border", key: "solid:border", darkenBleed: true });
        // A card's colour wins even when the project takes colours from the border
        expect(resolveBleedFill({ bleedFillColor: "#102030" }, border).colorSource).toBe("card");
        // An unreadable colour falls through to the next source
        expect(resolveBleedFill({ bleedFillColor: "red" }, fixed).colorSource).toBe("project");
        expect(resolveBleedFill({}, { ...fixed, bleedSolidColor: "nope" }).colorSource).toBe("border");
    });
    it("prints a chosen colour exactly and darkens a border colour like the border", () => {
        expect(resolveBleedFill({ bleedFill: "solid", bleedFillColor: "#123456" }, project()).darkenBleed).toBe(false);
        expect(resolveBleedFill({}, project({ bleedFill: "solid", bleedSolidMode: "fixed", bleedSolidColor: "#123456" })).darkenBleed).toBe(false);
        expect(resolveBleedFill({}, project({ bleedFill: "solid" })).darkenBleed).toBe(true);
        for (const f of ["extend", "mirror", "mirror-soft"] as const) expect(resolveBleedFill({ bleedFill: f }, project()).darkenBleed).toBe(true);
        // The two cases never share a key (prepared images, export faces, effect cache)
        expect(resolveBleedFill({}, project({ bleedFill: "solid" })).key).not.toBe(resolveBleedFill({}, project({ bleedFill: "solid", bleedSolidMode: "fixed" })).key);
        expect(generatedBleedWidthMm(5, 3.175)).toBeCloseTo(1.825, 6);
        expect(generatedBleedWidthMm(1, 3.175)).toBe(0);
        expect(generatedBleedWidthMm(3, 0)).toBe(3);
    });

    it("knows the band a chosen colour covers, as the export generates it", () => {
        const s = { ...project({ bleedFill: "solid" as const }), withBleedSourceAmount: 3.175, withBleedTargetMode: "global" as const, noBleedTargetMode: "global" as const };
        const chosen = { uuid: "u", name: "n", order: 0, isUserUpload: true, bleedFillColor: "#ff0000" };
        expect(exactBleedBandMm(chosen, 3, s)).toBe(3);
        // Border colour: darkened like the border, nothing to keep
        expect(exactBleedBandMm({ ...chosen, bleedFillColor: undefined }, 3, s)).toBe(0);
        // Built-in bleed: only the part generated beyond it
        expect(exactBleedBandMm({ ...chosen, hasBuiltInBleed: true }, 5, s)).toBeCloseTo(1.825, 6);
        expect(exactBleedBandMm({ ...chosen, hasBuiltInBleed: true }, 1, s)).toBe(0);
        expect(exactBleedBandMm({ ...chosen, hasBuiltInBleed: true, existingBleedMm: 2 }, 3, s)).toBe(1);
        // No bleed generated
        expect(exactBleedBandMm({ ...chosen, bleedMode: "none" }, 0, s)).toBe(0);
        expect(exactBleedBandMm({ ...chosen, bleedMode: "existing", existingBleedMm: 2 }, 2, s)).toBe(0);
    });

    it("keeps the gap beside a picture shown whole with the bleed band: both are the chosen colour", () => {
        const card63 = { cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5 };
        const s = { ...project({ bleedFill: "solid" as const }), withBleedSourceAmount: 3.175, withBleedTargetMode: "global" as const, noBleedTargetMode: "global" as const, ...card63 };
        const chosen = { uuid: "u", name: "n", order: 0, isUserUpload: true, bleedFillColor: "#101010", hasBuiltInBleed: false };
        const wide = { sourceWidth: 1400, sourceHeight: 1000 };
        const tall = { sourceWidth: 600, sourceHeight: 1200 };
        const scan = { sourceWidth: 745, sourceHeight: 1040 };
        // Filling the card: the band alone, the same on both axes
        expect(exactFillEdgesMm(chosen, 2, s, wide)).toEqual({ x: 2, y: 2 });
        expect(wholePictureGapMm(chosen, s, wide)).toBeNull();
        // Shown whole: a 1400 x 1000 picture is 63 x 45 mm on the card, 21.5 mm of gap above and below
        const whole = { ...s, pictureFit: "whole" as const };
        expect(wholePictureGapMm(chosen, whole, wide)).toEqual({ x: 0, y: 21.5 });
        expect(exactFillEdgesMm(chosen, 2, whole, wide)).toEqual({ x: 2, y: 23.5 });
        // A tall one: 44 x 88 mm, 9.5 mm at each side
        expect(exactFillEdgesMm(chosen, 1, whole, tall)).toEqual({ x: 10.5, y: 1 });
        // The bleed of a picture shown whole is generated whatever the card's bleed mode, and a flag is not built-in bleed
        expect(exactFillEdgesMm({ ...chosen, bleedMode: "existing", hasBuiltInBleed: true }, 2, whole, wide)).toEqual({ x: 2, y: 23.5 });
        // Without bleed the gap is blank paper: nothing of the chosen colour to keep
        expect(exactFillEdgesMm({ ...chosen, bleedMode: "none" }, 0, whole, wide)).toEqual({ x: 0, y: 0 });
        // A card-shaped picture has no gap, nor one whose size is not known
        expect(exactFillEdgesMm(chosen, 2, whole, scan)).toEqual({ x: 2, y: 2 });
        expect(exactFillEdgesMm(chosen, 2, whole, undefined)).toEqual({ x: 2, y: 2 });
        expect(wholePictureGapMm(chosen, whole, {})).toBeNull();
        // A fill that is darkened like the picture (the border's colour, a mirror) keeps nothing
        expect(exactFillEdgesMm({ ...chosen, bleedFillColor: undefined }, 2, whole, wide)).toEqual({ x: 0, y: 0 });
        expect(exactFillEdgesMm(chosen, 2, { ...whole, bleedFill: "mirror" as const }, wide)).toEqual({ x: 0, y: 0 });
        // Another shape, filling the card, flagged as carrying bleed: it has none, so the whole bleed is the chosen colour
        expect(exactFillEdgesMm({ ...chosen, hasBuiltInBleed: true }, 5, s, wide)).toEqual({ x: 5, y: 5 });
    });

    it("a card's colour only matters for solid", () => {
        expect(resolveBleedFill({ bleedFillColor: "#ff0000" }, project({ bleedFill: "mirror" })).key).toBe("mirror");
    });
    it("gives every distinct fill a distinct key", () => {
        const keys = new Set([
            ...BLEED_FILLS.filter((f) => f !== "solid").map((f) => resolveBleedFill({ bleedFill: f }, project()).key),
            resolveBleedFill({ bleedFill: "solid" }, project()).key,
            resolveBleedFill({ bleedFill: "solid", bleedFillColor: "#000000" }, project()).key,
            resolveBleedFill({ bleedFill: "solid", bleedFillColor: "#ffffff" }, project()).key,
        ]);
        expect(keys.size).toBe(6);
    });
});

describe("colours", () => {
    it("normalises hex colours", () => {
        expect(normaliseHexColor("#AbC")).toBe("#aabbcc");
        expect(normaliseHexColor(" 12ab3F ")).toBe("#12ab3f");
        expect(normaliseHexColor("#12345")).toBeNull();
        expect(normaliseHexColor(undefined)).toBeNull();
        expect(hexToRgb255("#ff8000")).toEqual([255, 128, 0]);
        expect(rgb255ToHex([255, 128, 0])).toBe("#ff8000");
        expect(rgb255ToHex([300, -4, 0.4])).toBe("#ff0000");
        expect(isBleedFill("mirror-soft")).toBe(true);
        expect(isBleedFill("mirror_soft")).toBe(false);
    });
});

describe("mirror geometry", () => {
    const W = 630, H = 880;
    it("maps a point d outside an edge to d inside it, on all four sides", () => {
        for (const d of [0.5, 3, 37]) {
            expect(reflectIntoBox(-d, 400, W, H)).toEqual({ x: d, y: 400 });
            expect(reflectIntoBox(W + d, 400, W, H)).toEqual({ x: W - d, y: 400 });
            expect(reflectIntoBox(300, -d, W, H)).toEqual({ x: 300, y: d });
            expect(reflectIntoBox(300, H + d, W, H)).toEqual({ x: 300, y: H - d });
        }
    });
    it("reflects both ways outside a corner", () => {
        expect(reflectIntoBox(-4, -7, W, H)).toEqual({ x: 4, y: 7 });
        expect(reflectIntoBox(W + 4, H + 7, W, H)).toEqual({ x: W - 4, y: H - 7 });
        expect(reflectIntoBox(-4, H + 7, W, H)).toEqual({ x: 4, y: H - 7 });
    });
    it("leaves points inside alone and reflects again beyond a whole picture width", () => {
        expect(reflectIntoBox(10, 20, W, H)).toEqual({ x: 10, y: 20 });
        // The gap beside a picture shown whole can be wider than the picture: the mirror repeats
        expect(reflectIntoBox(-1.5 * W, 5, W, H).x).toBeCloseTo(0.5 * W, 9);
        expect(reflectIntoBox(-2 * W, 5, W, H).x).toBeCloseTo(0, 9);
        expect(reflectIntoBox(2.5 * W, 5, W, H).x).toBeCloseTo(0.5 * W, 9);
        expect(reflectIntoBox(3 * W, 5, W, H).x).toBeCloseTo(W, 9);
        expect(reflectIntoBox(5, -2.25 * H, W, H).y).toBeCloseTo(0.25 * H, 9);
        // Within one picture width of an edge nothing changes: one reflection, as the bleed always had
        expect(reflectIntoBox(-W, 5, W, H).x).toBe(W);
        expect(reflectIntoBox(2 * W, 5, W, H).x).toBe(0);
    });
    it("measures the distance outside the picture", () => {
        expect(distanceOutside(-3, 100, W, H)).toBe(3);
        expect(distanceOutside(W + 3, H + 4, W, H)).toBe(5);
        expect(distanceOutside(10, 10, W, H)).toBe(0);
    });
    it("knows the rounded-corner zones, which fall back to extend", () => {
        const r = 45;
        expect(insideRoundedBy(300, 400, W, H, r)).toBe(Infinity);
        expect(insideRoundedBy(2, 2, W, H, r)).toBeLessThan(0); // outside the arc
        expect(insideRoundedBy(r - 1, r - 1, W, H, r)).toBeCloseTo(r - Math.SQRT2, 6);
        expect(mirrorWeight(insideRoundedBy(2, 2, W, H, r), 1, 5)).toBe(0);
        expect(mirrorWeight(Infinity, 1, 5)).toBe(1);
        expect(mirrorWeight(Infinity, 0, 5)).toBe(0); // transparent: extend
        expect(mirrorWeight(2.5, 1, 5)).toBeCloseTo(0.5, 6); // smooth ramp, no seam
        expect(mirrorWeight(Infinity, 0.25, 5)).toBe(0.25);
        expect(cornerZoneMm(STANDARD_CARD_SIZE.cornerRadiusMm, STANDARD_CARD_SIZE.widthMm, STANDARD_CARD_SIZE.heightMm)).toBe(STANDARD_CARD_SIZE.cornerRadiusMm + 2);
        expect(MIRROR_BLEND_MM).toBeGreaterThan(0);
    });
});

describe("mirror-soft blur", () => {
    it("is zero on the cut line, grows outwards and stops at a size in millimetres", () => {
        expect(softBlurRadiusMm(0)).toBe(0);
        expect(softBlurRadiusMm(-1)).toBe(0);
        expect(softBlurRadiusMm(1)).toBeGreaterThan(softBlurRadiusMm(0.5));
        expect(softBlurRadiusMm(100)).toBe(SOFT_BLUR_MAX_MM);
    });
});

describe("shaders", () => {
    it("implement the same rules with the same constants", () => {
        expect(FS_FINAL).toContain(BLEED_FILL_GLSL);
        expect(BLEED_FILL_GLSL).toContain(`MIRROR_BLEND_MM = ${MIRROR_BLEND_MM}`);
        expect(BLEED_FILL_GLSL).toMatch(/SOFT_MAX_MM = 1\.5\b/);
        // Extend does not touch the colour; the fill only applies outside the picture
        expect(FS_FINAL).toMatch(/if \(!insideContent && u_fillType != 0\)/);
        // A chosen solid colour skips darkening
        expect(FS_FINAL).toMatch(/exactColor = u_fillType == 3 && u_fillExact == 1/);
    });
});

describe("bleedGeometry", () => {
    it("without built-in bleed the picture is the trim, at the bleed offset", () => {
        const g = bleedGeometry(745, 1040, 3, { card: STANDARD_CARD_SIZE, unit: "mm", dpi: 300 });
        expect(g.picWidth).toBe(g.targetCardWidth);
        expect(g.picHeight).toBe(g.targetCardHeight);
        expect(g.picOffsetX).toBe(g.bleed);
        expect(g.picSrcOffsetX).toBe(g.sourceOffsetX);
    });
    it("with built-in bleed the whole source is the picture, its trim on the target's trim", () => {
        // A 63 x 88 mm card with 3.175 mm of bleed each side, at 300 dpi
        const srcW = Math.round(MM_TO_PX(STANDARD_CARD_SIZE.widthMm + 6.35, 300));
        const srcH = Math.round(MM_TO_PX(STANDARD_CARD_SIZE.heightMm + 6.35, 300));
        const g = bleedGeometry(srcW, srcH, 5, { card: STANDARD_CARD_SIZE, unit: "mm", dpi: 600, inputBleed: 3.175 });
        expect(g.scaleX).toBeCloseTo(2, 2);
        expect(g.picWidth).toBeCloseTo(srcW * g.scaleX, 6);
        // The source's own bleed sits around the trim, centred
        const srcBleedPx = MM_TO_PX(3.175, 600);
        // (within a pixel: the source's size is rounded)
        expect(Math.abs(g.picOffsetX - (g.bleed - srcBleedPx))).toBeLessThan(1);
        expect(Math.abs(g.picOffsetY - (g.bleed - srcBleedPx))).toBeLessThan(1);
        // The trim's corner maps to the source's trim corner
        expect(Math.abs(g.sourceOffsetX - MM_TO_PX(3.175, 300))).toBeLessThan(1);
        expect(Math.abs(g.picOffsetX + g.picWidth - (g.finalWidth - g.picOffsetX))).toBeLessThan(1);
    });
});
