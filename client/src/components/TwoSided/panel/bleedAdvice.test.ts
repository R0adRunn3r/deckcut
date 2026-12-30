import { describe, it, expect } from "vitest";
import type { CardOption } from "@/types";
import { bleedAdvice, type BleedSettings } from "./bleedAdvice";

const card = (id: string, extra: Partial<CardOption> = {}): CardOption => ({ uuid: id, name: id, order: 0, isUserUpload: false, ...extra });

/** The app's defaults: bleed on, 1 mm, every source following it. */
const defaults: BleedSettings = {
    bleedEdge: true, bleedEdgeWidth: 1, bleedEdgeUnit: "mm",
    withBleedTargetMode: "global", withBleedTargetAmount: 3.175,
    noBleedTargetMode: "global", noBleedTargetAmount: 1,
};

describe("bleed advice in the Two-Sided Printing panel", () => {
    const scryfall = card("bolt");
    const mpc = card("mpc", { hasBuiltInBleed: true });

    it("says nothing with the default 1 mm, or more", () => {
        expect(bleedAdvice([scryfall, mpc], defaults, true)).toBeNull();
        expect(bleedAdvice([scryfall], { ...defaults, bleedEdgeWidth: 0.125, bleedEdgeUnit: "in" }, true)).toBeNull();
        // No cards yet: the rule for cards without built-in bleed stands in
        expect(bleedAdvice([], defaults, true)).toBeNull();
    });

    it("bleed switched off: off for every card, whatever the sources say", () => {
        expect(bleedAdvice([scryfall, mpc], { ...defaults, bleedEdge: false }, true)).toEqual({ kind: "off", mm: 0, some: false });
        expect(bleedAdvice([], { ...defaults, bleedEdge: false }, true)).toEqual({ kind: "off", mm: 0, some: false });
    });

    it("under 1 mm: low, with the width the cards get (inches converted)", () => {
        expect(bleedAdvice([scryfall], { ...defaults, bleedEdgeWidth: 0.5 }, true)).toEqual({ kind: "low", mm: 0.5, some: false });
        const inch = bleedAdvice([scryfall], { ...defaults, bleedEdgeWidth: 0.02, bleedEdgeUnit: "in" }, true);
        expect(inch?.kind).toBe("low");
        expect(inch?.mm).toBeCloseTo(0.508, 3);
    });

    it("follows each source's own rule, as the export does", () => {
        // Images with built-in bleed set to none: those cards print without bleed, the others with 1 mm
        expect(bleedAdvice([scryfall, mpc], { ...defaults, withBleedTargetMode: "none" }, true)).toEqual({ kind: "off", mm: 0, some: true });
        // Images without bleed set to 0.5 mm by hand
        expect(bleedAdvice([scryfall, mpc], { ...defaults, noBleedTargetMode: "manual", noBleedTargetAmount: 0.5 }, true)).toEqual({ kind: "low", mm: 0.5, some: true });
        // A card's own override counts too
        expect(bleedAdvice([scryfall, card("x", { bleedMode: "none" })], defaults, true)).toEqual({ kind: "off", mm: 0, some: true });
    });

    it("backs count only when each card prints its own back", () => {
        const back = card("back", { linkedFrontId: "bolt", bleedMode: "none" });
        expect(bleedAdvice([scryfall, back], defaults, true)).toMatchObject({ kind: "off", some: true });
        expect(bleedAdvice([scryfall, back], defaults, false)).toBeNull();
    });
});
