import { describe, it, expect } from "vitest";
import type { CardOption } from "../../../../shared/types";
import { faceKey, hasFaceAdjustments, pickFaceImage, resolveFaceDarken, type FaceJob, type FaceRenderSettings } from "./cardFace";

const settings: FaceRenderSettings = {
    cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5, dpi: 900, bleedEdge: true, bleedEdgeWidthMm: 1,
    sourceSettings: { withBleedTargetMode: "global", withBleedTargetAmount: 3.175, noBleedTargetMode: "global", noBleedTargetAmount: 1 },
    withBleedSourceAmount: 3.175, darkenMode: "contrast-edges", darkenThreshold: 30, darkenContrast: 2, darkenEdgeWidth: 0.1,
    darkenAmount: 1, darkenBrightness: -50, darkenAutoDetect: true, darkenApplyToScryfall: true, darkenApplyToMpc: false,
    darkenApplyToUploads: false, darkenApplyToCardbacks: false, apiBase: "", serverAvailable: true,
};
const card = (extra: Partial<CardOption> = {}): CardOption => ({ uuid: "u", name: "n", order: 0, isUserUpload: false, imageId: "img", ...extra });
const job = (c: CardOption, extra: Partial<FaceJob> = {}): FaceJob => ({
    card: c, image: { source: "scryfall" }, targetBleedMm: 1, width: 2303, height: 3185, settings, encoding: { kind: "jpeg", quality: 0.98 }, ...extra,
});

describe("resolveFaceDarken", () => {
    it("follows the global mode per image source", () => {
        expect(resolveFaceDarken(card(), "scryfall", settings).mode).toBe("contrast-edges");
        expect(resolveFaceDarken(card(), "mpc", settings).mode).toBe("none");
        expect(resolveFaceDarken(card(), "upload-library", settings).mode).toBe("none");
    });
    it("uses the card's own settings when it opts out of the global ones", () => {
        const c = card({ overrides: { darkenUseGlobalSettings: false, darkenMode: "darken-all", darkenThreshold: 50 } });
        const d = resolveFaceDarken(c, "mpc", settings);
        expect(d.mode).toBe("darken-all");
        expect(d.opts.darkenThreshold).toBe(50);
        expect(d.custom).toBe(true);
    });
    it("auto contrast pins contrast and brightness to their defaults", () => {
        const d = resolveFaceDarken(card(), "scryfall", { ...settings, darkenContrast: 1.2, darkenBrightness: -10 });
        expect(d.opts.darkenContrast).toBe(2);
        expect(d.opts.darkenBrightness).toBe(-50);
        expect(d.custom).toBe(false);
    });
    it("custom only when darkening is on", () => {
        expect(resolveFaceDarken(card(), "mpc", { ...settings, darkenThreshold: 10 }).custom).toBe(false);
        expect(resolveFaceDarken(card(), "scryfall", { ...settings, darkenThreshold: 10 }).custom).toBe(true);
    });
});

describe("faceKey", () => {
    it("is equal for the same art printed twice", () => {
        expect(faceKey(job(card({ uuid: "a" })))).toBe(faceKey(job(card({ uuid: "b", name: "other" }))));
    });
    it("differs when anything that changes pixels differs", () => {
        const base = faceKey(job(card()));
        expect(faceKey(job(card({ imageId: "img2" })))).not.toBe(base);
        expect(faceKey(job(card(), { targetBleedMm: 2 }))).not.toBe(base);
        expect(faceKey(job(card(), { width: 100 }))).not.toBe(base);
        expect(faceKey(job(card(), { encoding: { kind: "lossless" } }))).not.toBe(base);
        expect(faceKey(job(card(), { encoding: { kind: "jpeg", quality: 0.9 } }))).not.toBe(base);
        expect(faceKey(job(card({ overrides: { brightness: 10 } })))).not.toBe(base);
        expect(faceKey(job(card(), { effectBlob: new Blob(["x"]) }))).not.toBe(base);
        expect(faceKey(job(card({ hasBuiltInBleed: true })))).not.toBe(base);
        expect(faceKey(job(card(), { image: { source: "mpc" } }))).not.toBe(base); // no darkening for MPC
    });
    it("ignores override key order", () => {
        const a = card({ overrides: { brightness: 10, contrast: 1.2 } });
        const b = card({ overrides: { contrast: 1.2, brightness: 10 } });
        expect(faceKey(job(a))).toBe(faceKey(job(b)));
    });
});

describe("helpers", () => {
    it("detects adjustments that need a render pass", () => {
        expect(hasFaceAdjustments(undefined)).toBe(false);
        expect(hasFaceAdjustments({ darkenThreshold: 40 })).toBe(false);
        expect(hasFaceAdjustments({ holoEffect: "rainbow" })).toBe(true);
    });
    it("picks only what a render needs", () => {
        const img = pickFaceImage({ id: "x", refCount: 2, exportDpi: 900, sourceUrl: "s", displayDpi: 300 });
        expect(img).toEqual(expect.objectContaining({ exportDpi: 900, sourceUrl: "s" }));
        expect(img).not.toHaveProperty("displayDpi");
        expect(pickFaceImage(undefined)).toBeUndefined();
    });
});
