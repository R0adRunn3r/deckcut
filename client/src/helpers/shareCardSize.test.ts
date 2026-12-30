import { describe, it, expect } from "vitest";
import { calculateStateHash, cardSizeFromShare, serializeSettings, type SettingsInput, type ShareSettings } from "./shareHelper";
import { CARD_SIZE_PRESETS } from "./cardSize";

const BASE: SettingsInput = { pageSizePreset: "A4", columns: 3, rows: 3, dpi: 900, bleedEdge: true, bleedEdgeWidth: 1 };
const STANDARD = { cardSizePreset: "standard", cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5, cardSizeUnit: "mm", pictureFit: "fill" };

describe("card size in share links", () => {
    it("writes nothing for the standard size, so older links and hashes stay as they were", async () => {
        const old = serializeSettings(BASE);
        const now = serializeSettings({ ...BASE, ...STANDARD });
        expect(now).toEqual(old);
        for (const k of ["cs", "cw", "ch", "cr", "csu", "pf"]) expect(k in now).toBe(false);
        expect(await calculateStateHash([], { ...BASE, ...STANDARD })).toBe(await calculateStateHash([], BASE));
    });

    it("reads a link made before the size existed as the standard size", () => {
        const expected = { cardSizePreset: "standard", cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5, cardSizeUnit: "mm", pictureFit: "fill" };
        expect(cardSizeFromShare(serializeSettings(BASE))).toEqual(expected);
        expect(cardSizeFromShare({})).toEqual(expected);
        expect(cardSizeFromShare(undefined)).toEqual(expected);
    });

    it("carries every preset there and back", () => {
        for (const p of CARD_SIZE_PRESETS) {
            const st = serializeSettings({ ...BASE, cardSizePreset: p.id, cardWidthMm: p.widthMm, cardHeightMm: p.heightMm, cardCornerRadiusMm: p.cornerRadiusMm });
            const back = cardSizeFromShare(JSON.parse(JSON.stringify(st)) as ShareSettings);
            expect(back).toEqual({
                cardSizePreset: p.id, cardWidthMm: p.widthMm, cardHeightMm: p.heightMm, cardCornerRadiusMm: p.cornerRadiusMm, cardSizeUnit: "mm", pictureFit: "fill",
            });
        }
    });

    it("carries a custom size, the unit and the fit", () => {
        const st = serializeSettings({ ...BASE, cardSizePreset: "custom", cardWidthMm: 88, cardHeightMm: 63, cardCornerRadiusMm: 0, cardSizeUnit: "in", pictureFit: "whole" });
        expect(st).toMatchObject({ cs: "custom", cw: 88, ch: 63, cr: 0, csu: "in", pf: "whole" });
        expect(cardSizeFromShare(JSON.parse(JSON.stringify(st)) as ShareSettings)).toEqual({
            cardSizePreset: "custom", cardWidthMm: 88, cardHeightMm: 63, cardCornerRadiusMm: 0, cardSizeUnit: "in", pictureFit: "whole",
        });
    });

    it("carries the fit and the unit of a standard-size project too", () => {
        const st = serializeSettings({ ...BASE, ...STANDARD, pictureFit: "whole", cardSizeUnit: "in" });
        expect(st.pf).toBe("whole");
        expect(st.csu).toBe("in");
        expect("cw" in st).toBe(false);
        expect(cardSizeFromShare(st)).toMatchObject({ cardSizePreset: "standard", cardWidthMm: 63, pictureFit: "whole", cardSizeUnit: "in" });
    });

    it("gives a different hash for a different size", async () => {
        const a = await calculateStateHash([], { ...BASE, ...STANDARD });
        const b = await calculateStateHash([], { ...BASE, ...STANDARD, cardSizePreset: "japanese", cardWidthMm: 59, cardHeightMm: 86, cardCornerRadiusMm: 3 });
        expect(a).not.toBe(b);
    });

    it("trusts the numbers over the name and replaces unusable values", () => {
        expect(cardSizeFromShare({ cs: "european", cw: 59, ch: 92, cr: 2.5 })).toMatchObject({ cardSizePreset: "custom", cardWidthMm: 59, cardHeightMm: 92 });
        expect(cardSizeFromShare({ cs: "tarot", cw: 3, ch: 120, cr: 3 })).toMatchObject({ cardSizePreset: "standard", cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5 });
        expect(cardSizeFromShare({ cw: "63" as unknown as number, ch: 88 })).toMatchObject({ cardSizePreset: "standard" });
        expect(cardSizeFromShare({ cs: "tarot" })).toMatchObject({ cardSizePreset: "standard", cardWidthMm: 63 });
        expect(cardSizeFromShare({ cw: 20, ch: 30, cr: 99 })).toMatchObject({ cardSizePreset: "custom", cardCornerRadiusMm: 10 });
        expect(cardSizeFromShare({ pf: "stretch", csu: "cm" })).toMatchObject({ pictureFit: "fill", cardSizeUnit: "mm" });
    });
});
