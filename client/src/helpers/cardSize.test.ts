import { describe, it, expect } from "vitest";
import {
    BUILT_IN_BLEED_MM, CARD_FACE_MAX_MM, CARD_SIZE_MIN_MM, CARD_SIZE_PRESETS, CARD_SIZE_PRESET_IDS, GRID_MAX, MM_PER_IN, PRESET_MATCH_TOLERANCE_MM,
    STANDARD_CARD_SIZE, cardGeometryKey, cardSizeCssPx, cardSizeKey, cardSizePreset, cornerRadiusCss, gridAfterCardSizeChange,
    isCardSizePresetId, isStandardCardSize, matchPreset, maxCardSizeMm, maxCornerRadiusMm, maxGrid, sanitiseCardSize, usualCardSize, validateCardSize,
} from "./cardSize";
import { gameIdentities } from "@/games/descriptions";

const A4 = { widthMm: 210, heightMm: 297 };
const LETTER = { widthMm: 215.9, heightMm: 279.4 };

describe("card size presets", () => {
    it("lists the sizes in the order they are offered, custom last", () => {
        expect(CARD_SIZE_PRESET_IDS).toEqual([
            "standard", "poker", "japanese", "bridge", "american", "european",
            "mini-american", "mini-european", "mini", "tarot", "square", "large-square", "custom",
        ]);
    });

    it("holds the table's millimetres", () => {
        const table = Object.fromEntries(CARD_SIZE_PRESETS.map((p) => [p.id, [p.widthMm, p.heightMm, p.cornerRadiusMm]]));
        expect(table).toEqual({
            standard: [63, 88, 2.5],
            poker: [63.5, 88.9, 3.175],
            japanese: [59, 86, 1.5],
            bridge: [57.15, 88.9, 3.175],
            american: [56, 87, 3],
            european: [59, 91, 3],
            "mini-american": [41, 63, 3],
            "mini-european": [44, 68, 3],
            mini: [44.45, 63.5, 3.175],
            tarot: [70, 120, 3],
            square: [70, 70, 3],
            "large-square": [88.9, 88.9, 3.175],
        });
    });

    it("keeps the sizes stated in inches exact in millimetres", () => {
        const inches: Record<string, [number, number, number]> = {
            poker: [2.5, 3.5, 0.125], bridge: [2.25, 3.5, 0.125], mini: [1.75, 2.5, 0.125], "large-square": [3.5, 3.5, 0.125],
        };
        for (const p of CARD_SIZE_PRESETS) {
            expect(p.definedIn).toBe(p.id in inches ? "in" : "mm");
            if (p.definedIn !== "in") continue;
            const [w, h, r] = inches[p.id];
            expect(p.widthMm).toBeCloseTo(w * MM_PER_IN, 10);
            expect(p.heightMm).toBeCloseTo(h * MM_PER_IN, 10);
            expect(p.cornerRadiusMm).toBeCloseTo(r * MM_PER_IN, 10);
        }
    });

    it("has the standard size the app always drew", () => {
        expect(cardSizePreset("standard")).toMatchObject(STANDARD_CARD_SIZE);
        expect(STANDARD_CARD_SIZE).toEqual({ widthMm: 63, heightMm: 88, cornerRadiusMm: 2.5 });
        expect(BUILT_IN_BLEED_MM).toBe(3.175);
        expect(CARD_SIZE_MIN_MM).toBe(10);
        expect(cardSizePreset("custom")).toBeUndefined();
    });

    it("every preset fits its own corners and has a unique id and size", () => {
        const seen = new Set<string>();
        for (const p of CARD_SIZE_PRESETS) {
            expect(p.cornerRadiusMm).toBeLessThanOrEqual(maxCornerRadiusMm(p.widthMm, p.heightMm));
            expect(isCardSizePresetId(p.id)).toBe(true);
            const key = `${p.widthMm}x${p.heightMm}x${p.cornerRadiusMm}`;
            expect(seen.has(key)).toBe(false);
            seen.add(key);
        }
        expect(isCardSizePresetId("custom")).toBe(true);
        expect(isCardSizePresetId("jumbo")).toBe(false);
        expect(isCardSizePresetId(undefined)).toBe(false);
    });
});

describe("matchPreset", () => {
    it("finds every preset from its own numbers", () => {
        for (const p of CARD_SIZE_PRESETS) expect(matchPreset(p.widthMm, p.heightMm, p.cornerRadiusMm)).toBe(p.id);
    });

    it("never takes Standard for Poker or the other way round", () => {
        expect(matchPreset(63, 88, 2.5)).toBe("standard");
        expect(matchPreset(63.5, 88.9, 3.175)).toBe("poker");
        // Half way between the two, and each one's sides with the other's corners
        expect(matchPreset(63.25, 88.45, 2.8)).toBe("custom");
        expect(matchPreset(63, 88, 3.175)).toBe("custom");
        expect(matchPreset(63.5, 88.9, 2.5)).toBe("custom");
        expect(matchPreset(63.5, 88, 2.5)).toBe("custom");
        expect(matchPreset(63, 88.9, 2.5)).toBe("custom");
    });

    it("accepts a size that went through inches and back, and nothing looser", () => {
        // 63 mm shown as 2.480 in and read back
        const back = (mm: number) => Math.round((mm / MM_PER_IN) * 1000) / 1000 * MM_PER_IN;
        expect(matchPreset(back(63), back(88), back(2.5))).toBe("standard");
        expect(matchPreset(back(59), back(86), back(1.5))).toBe("japanese");
        // The corners this preset had before: a project that stored them is still Japanese, with its own corners
        expect(matchPreset(59, 86, 3)).toBe("japanese");
        expect(matchPreset(59, 86, 2.5)).toBe("custom");
        expect(matchPreset(63 + PRESET_MATCH_TOLERANCE_MM, 88, 2.5)).toBe("standard");
        expect(matchPreset(63.03, 88, 2.5)).toBe("custom");
        expect(matchPreset(63, 87.97, 2.5)).toBe("custom");
        expect(matchPreset(63, 88, 2.53)).toBe("custom");
        expect(matchPreset(88, 63, 2.5)).toBe("custom");
    });
});

describe("keys", () => {
    it("are empty for the standard size with fill, so older keys keep their meaning", () => {
        expect(cardSizeKey({ ...STANDARD_CARD_SIZE })).toBe("");
        expect(cardGeometryKey({ ...STANDARD_CARD_SIZE }, "fill")).toBe("");
        expect(cardGeometryKey({ ...STANDARD_CARD_SIZE }, undefined)).toBe("");
        expect(isStandardCardSize({ widthMm: 63, heightMm: 88, cornerRadiusMm: 2.5 })).toBe(true);
    });

    it("name the size and the fit otherwise", () => {
        expect(cardSizeKey({ widthMm: 63.5, heightMm: 88.9, cornerRadiusMm: 3.175 })).toBe("c63.5x88.9r3.175");
        expect(cardSizeKey({ widthMm: 63, heightMm: 88, cornerRadiusMm: 0 })).toBe("c63x88r0");
        expect(cardSizeKey({ widthMm: 88, heightMm: 63, cornerRadiusMm: 2.5 })).toBe("c88x63r2.5");
        expect(cardGeometryKey({ ...STANDARD_CARD_SIZE }, "whole")).toBe("|whole+corners");
        expect(cardGeometryKey({ widthMm: 70, heightMm: 120, cornerRadiusMm: 3 }, "whole")).toBe("c70x120r3|whole+corners");
        expect(cardGeometryKey({ widthMm: 70, heightMm: 120, cornerRadiusMm: 3 }, "fill")).toBe("c70x120r3");
    });

    it("differ for every pair of presets", () => {
        const keys = CARD_SIZE_PRESETS.map((p) => cardSizeKey(p));
        expect(new Set(keys).size).toBe(keys.length);
    });
});

describe("on-screen sizes", () => {
    it("give the standard card's rounded mask and pixels exactly as before", () => {
        expect(cornerRadiusCss(STANDARD_CARD_SIZE)).toBe(`${2.5 / 63 * 100}% / ${2.5 / 88 * 100}%`);
        expect(cardSizeCssPx(STANDARD_CARD_SIZE)).toEqual({ width: 63 * 96 / 25.4, height: 88 * 96 / 25.4 });
    });

    it("handle square corners and a round token", () => {
        expect(cornerRadiusCss({ widthMm: 70, heightMm: 70, cornerRadiusMm: 0 })).toBe("0% / 0%");
        expect(cornerRadiusCss({ widthMm: 70, heightMm: 70, cornerRadiusMm: 35 })).toBe("50% / 50%");
    });
});

describe("maxCardSizeMm", () => {
    it("is the page less the bleed on both sides", () => {
        expect(maxCardSizeMm(A4, 0)).toEqual({ widthMm: 210, heightMm: 297 });
        expect(maxCardSizeMm(A4, 1)).toEqual({ widthMm: 208, heightMm: 295 });
        expect(maxCardSizeMm(A4, 3.175)).toEqual({ widthMm: 203.65, heightMm: 290.65 });
        expect(maxCardSizeMm(LETTER, 1)).toEqual({ widthMm: 213.9, heightMm: 277.4 });
    });

    it("rounds down to a hundredth, never up", () => {
        const max = maxCardSizeMm({ widthMm: 215.9, heightMm: 279.4 }, 0.333);
        expect(max.widthMm).toBe(215.23);
        expect(max.heightMm).toBe(278.73);
        expect(max.widthMm + 2 * 0.333).toBeLessThanOrEqual(215.9);
    });

    it("stops at what the engine draws, and at zero", () => {
        const huge = maxCardSizeMm({ widthMm: 5000, heightMm: 5000 }, 2);
        expect(huge).toEqual({ widthMm: CARD_FACE_MAX_MM - 4, heightMm: CARD_FACE_MAX_MM - 4 });
        expect(maxCardSizeMm({ widthMm: 5, heightMm: 5 }, 10)).toEqual({ widthMm: 0, heightMm: 0 });
        expect(maxCardSizeMm(A4, Number.NaN)).toEqual({ widthMm: 210, heightMm: 297 });
        expect(maxCardSizeMm(A4, -3)).toEqual({ widthMm: 210, heightMm: 297 });
    });
});

describe("validateCardSize", () => {
    const ok = { widthMm: 63, heightMm: 88, cornerRadiusMm: 2.5 };

    it("accepts every preset on A4 with 1 mm of bleed", () => {
        for (const p of CARD_SIZE_PRESETS) expect(validateCardSize(p, A4, 1)).toBeNull();
    });

    it("accepts the limits themselves", () => {
        expect(validateCardSize({ widthMm: 10, heightMm: 10, cornerRadiusMm: 5 }, A4, 1)).toBeNull();
        expect(validateCardSize({ widthMm: 10, heightMm: 10, cornerRadiusMm: 0 }, A4, 1)).toBeNull();
        expect(validateCardSize({ widthMm: 208, heightMm: 295, cornerRadiusMm: 2.5 }, A4, 1)).toBeNull();
        expect(validateCardSize({ widthMm: 88, heightMm: 63, cornerRadiusMm: 2.5 }, A4, 1)).toBeNull();
    });

    it("says what is not a number", () => {
        expect(validateCardSize({ ...ok, widthMm: Number.NaN }, A4, 1)).toEqual({ reason: "not-a-number", field: "width" });
        expect(validateCardSize({ ...ok, heightMm: "88" }, A4, 1)).toEqual({ reason: "not-a-number", field: "height" });
        expect(validateCardSize({ ...ok, heightMm: Number.POSITIVE_INFINITY }, A4, 1)).toEqual({ reason: "not-a-number", field: "height" });
        expect(validateCardSize({ ...ok, cornerRadiusMm: undefined }, A4, 1)).toEqual({ reason: "not-a-number", field: "cornerRadius" });
        expect(validateCardSize({ ...ok, cornerRadiusMm: -1 }, A4, 1)).toEqual({ reason: "not-a-number", field: "cornerRadius" });
    });

    it("says what is too small", () => {
        expect(validateCardSize({ ...ok, widthMm: 9.99 }, A4, 1)).toEqual({ reason: "too-small", field: "width", minMm: 10 });
        expect(validateCardSize({ ...ok, heightMm: 0 }, A4, 1)).toEqual({ reason: "too-small", field: "height", minMm: 10 });
    });

    it("says too wide and too tall with the most that fits", () => {
        expect(validateCardSize({ ...ok, widthMm: 208.01 }, A4, 1)).toEqual({ reason: "too-wide", maxMm: 208 });
        expect(validateCardSize({ ...ok, heightMm: 300 }, A4, 1)).toEqual({ reason: "too-tall", maxMm: 295 });
        expect(validateCardSize({ ...ok, heightMm: 296 }, A4, 0)).toBeNull();
        // Wide wins when both are over
        expect(validateCardSize({ widthMm: 400, heightMm: 400, cornerRadiusMm: 2.5 }, A4, 1)).toEqual({ reason: "too-wide", maxMm: 208 });
    });

    it("says corners over half the shorter side", () => {
        expect(validateCardSize({ widthMm: 20, heightMm: 40, cornerRadiusMm: 10.01 }, A4, 1)).toEqual({ reason: "corners-too-large", maxMm: 10 });
        expect(validateCardSize({ widthMm: 40, heightMm: 20, cornerRadiusMm: 10 }, A4, 1)).toBeNull();
        expect(validateCardSize({ widthMm: 70, heightMm: 70, cornerRadiusMm: 35 }, A4, 1)).toBeNull();
    });
});

describe("sanitiseCardSize", () => {
    it("keeps a usable size and gives the standard one otherwise", () => {
        expect(sanitiseCardSize({ widthMm: 59, heightMm: 86, cornerRadiusMm: 3 })).toEqual({ widthMm: 59, heightMm: 86, cornerRadiusMm: 3 });
        expect(sanitiseCardSize(undefined)).toEqual(STANDARD_CARD_SIZE);
        expect(sanitiseCardSize({})).toEqual(STANDARD_CARD_SIZE);
        expect(sanitiseCardSize({ widthMm: "63", heightMm: 88, cornerRadiusMm: 2.5 })).toEqual(STANDARD_CARD_SIZE);
        expect(sanitiseCardSize({ widthMm: 5, heightMm: 88, cornerRadiusMm: 2.5 })).toEqual(STANDARD_CARD_SIZE);
        expect(sanitiseCardSize({ widthMm: 63, heightMm: Number.NaN, cornerRadiusMm: 2.5 })).toEqual(STANDARD_CARD_SIZE);
        expect(sanitiseCardSize({ widthMm: 63, heightMm: 1e9, cornerRadiusMm: 2.5 })).toEqual(STANDARD_CARD_SIZE);
    });

    it("keeps the corners within half the shorter side", () => {
        expect(sanitiseCardSize({ widthMm: 20, heightMm: 40, cornerRadiusMm: 30 }).cornerRadiusMm).toBe(10);
        expect(sanitiseCardSize({ widthMm: 20, heightMm: 40, cornerRadiusMm: -2 }).cornerRadiusMm).toBe(0);
        expect(sanitiseCardSize({ widthMm: 20, heightMm: 40 }).cornerRadiusMm).toBe(0);
    });
});

describe("maxGrid", () => {
    it("gives the grids the standard card always had", () => {
        expect(maxGrid(LETTER, STANDARD_CARD_SIZE, 1, 0)).toEqual({ columns: 3, rows: 3 });
        expect(maxGrid(A4, STANDARD_CARD_SIZE, 1, 0)).toEqual({ columns: 3, rows: 3 });
        expect(maxGrid({ widthMm: 297, heightMm: 210 }, STANDARD_CARD_SIZE, 1, 0)).toEqual({ columns: 4, rows: 2 });
        expect(maxGrid({ widthMm: 297, heightMm: 420 }, STANDARD_CARD_SIZE, 1, 0)).toEqual({ columns: 4, rows: 4 });
    });

    it("counts bleed and spacing", () => {
        // 3 x 63 = 189 fits 210; with 4 mm of bleed each side 3 x 71 = 213 does not
        expect(maxGrid(A4, STANDARD_CARD_SIZE, 0, 0).columns).toBe(3);
        expect(maxGrid(A4, STANDARD_CARD_SIZE, 4, 0).columns).toBe(2);
        // 3 x 65 + 2 x 7.5 = 210 exactly fits; a little more does not
        expect(maxGrid(A4, STANDARD_CARD_SIZE, 1, 7.5).columns).toBe(3);
        expect(maxGrid(A4, STANDARD_CARD_SIZE, 1, 7.6).columns).toBe(2);
    });

    it("follows the card size", () => {
        expect(maxGrid(A4, cardSizePreset("mini-american")!, 1, 0)).toEqual({ columns: 4, rows: 4 });
        expect(maxGrid(A4, cardSizePreset("tarot")!, 1, 0)).toEqual({ columns: 2, rows: 2 });
        expect(maxGrid(A4, cardSizePreset("square")!, 1, 0)).toEqual({ columns: 2, rows: 4 });
        expect(maxGrid(A4, { widthMm: 88, heightMm: 63 }, 1, 0)).toEqual({ columns: 2, rows: 4 });
    });

    it("stays between one and ten", () => {
        expect(maxGrid(A4, { widthMm: 10, heightMm: 10 }, 0, 0)).toEqual({ columns: GRID_MAX, rows: GRID_MAX });
        expect(maxGrid(A4, { widthMm: 208, heightMm: 295 }, 1, 0)).toEqual({ columns: 1, rows: 1 });
        expect(maxGrid(A4, { widthMm: 400, heightMm: 400 }, 1, 0)).toEqual({ columns: 1, rows: 1 });
    });
});

describe("gridAfterCardSizeChange", () => {
    it("moves a grid that was the most that fit to the new most", () => {
        expect(gridAfterCardSizeChange({ columns: 3, rows: 3 }, { columns: 3, rows: 3 }, { columns: 2, rows: 2 })).toEqual({ columns: 2, rows: 2, adjusted: true });
        expect(gridAfterCardSizeChange({ columns: 3, rows: 3 }, { columns: 3, rows: 3 }, { columns: 4, rows: 4 })).toEqual({ columns: 4, rows: 4, adjusted: true });
        expect(gridAfterCardSizeChange({ columns: 3, rows: 3 }, { columns: 3, rows: 3 }, { columns: 3, rows: 3 })).toEqual({ columns: 3, rows: 3, adjusted: false });
    });

    it("keeps any other grid that still fits", () => {
        expect(gridAfterCardSizeChange({ columns: 2, rows: 2 }, { columns: 3, rows: 3 }, { columns: 4, rows: 4 })).toEqual({ columns: 2, rows: 2, adjusted: false });
        expect(gridAfterCardSizeChange({ columns: 3, rows: 2 }, { columns: 3, rows: 3 }, { columns: 3, rows: 2 })).toEqual({ columns: 3, rows: 2, adjusted: false });
    });

    it("drops only what no longer fits", () => {
        expect(gridAfterCardSizeChange({ columns: 2, rows: 3 }, { columns: 3, rows: 3 }, { columns: 3, rows: 2 })).toEqual({ columns: 2, rows: 2, adjusted: true });
        expect(gridAfterCardSizeChange({ columns: 3, rows: 2 }, { columns: 3, rows: 3 }, { columns: 2, rows: 2 })).toEqual({ columns: 2, rows: 2, adjusted: true });
    });

    it("leaves alone an axis that already ran past the page before the change", () => {
        // Letter with 3 mm of bleed holds 3 x 2 standard cards; a 3 x 3 grid already ran off the bottom. A slightly larger card cuts nothing
        expect(gridAfterCardSizeChange({ columns: 3, rows: 3 }, { columns: 3, rows: 2 }, { columns: 3, rows: 2 })).toEqual({ columns: 3, rows: 3, adjusted: false });
        // The axis that did fit is still clamped when it no longer does
        expect(gridAfterCardSizeChange({ columns: 3, rows: 3 }, { columns: 3, rows: 2 }, { columns: 2, rows: 2 })).toEqual({ columns: 2, rows: 3, adjusted: true });
        // A grid past the page on both axes is not "the most that fit": it neither drops nor grows
        expect(gridAfterCardSizeChange({ columns: 5, rows: 5 }, { columns: 3, rows: 3 }, { columns: 4, rows: 6 })).toEqual({ columns: 5, rows: 5, adjusted: false });
        expect(gridAfterCardSizeChange({ columns: 5, rows: 5 }, { columns: 3, rows: 3 }, { columns: 2, rows: 2 })).toEqual({ columns: 5, rows: 5, adjusted: false });
    });
});

describe("usualCardSize", () => {
    it("is the one each game says, standard for the first two and for an unknown one", () => {
        for (const game of gameIdentities().filter((identity) => identity.kind === "catalogue")) {
            expect(usualCardSize(game.id)).toBe(game.usualCardSize);
        }
        expect(usualCardSize("mtg")).toBe("standard");
        expect(usualCardSize("pokemon")).toBe("standard");
        expect(usualCardSize("no-such-game")).toBe("standard");
        expect(usualCardSize(undefined)).toBe("standard");
    });
});
