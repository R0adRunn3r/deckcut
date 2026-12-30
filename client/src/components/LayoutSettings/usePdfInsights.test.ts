import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { CardOption } from "../../../../shared/types";
import { db } from "@/db";
import { summariseSources, usePdfInsights } from "./usePdfInsights";
import { rememberReach } from "@/helpers/pdf/exportProbe";

const card = (id: string, imageId: string, extra: Partial<CardOption> = {}): CardOption =>
    ({ uuid: id, name: id, order: 0, isUserUpload: false, imageId, ...extra });

describe("usePdfInsights", () => {
    beforeEach(async () => {
        localStorage.clear();
        await db.images.clear();
        await db.cardbacks.clear();
        await db.images.bulkPut([
            { id: "scry-large", refCount: 1, sourceUrl: "https://cards.scryfall.io/large/front/a/b/x.jpg" },
            { id: "scry-png", refCount: 1, sourceUrl: "https://cards.scryfall.io/png/front/a/b/y.png" },
        ]);
    });

    it("measures the project's images on the printed card", async () => {
        const cards = [card("a", "scry-large"), card("b", "scry-png")];
        const { result } = renderHook(() => usePdfInsights({ cards, frontCards: cards, mode: "fronts", dpi: 900, quality: "high", bleedMm: 1 }));
        await waitFor(() => expect(result.current.source).not.toBeNull());
        // 745 px across 63 mm
        expect(result.current.source!.max).toBeCloseTo(300.4, 0);
        expect(result.current.source!.mixed).toBe(false);
    });

    it("lets the sharpest image decide, and says so when images differ", () => {
        expect(summariseSources([300, 1200, 280])).toEqual({ max: 1200, mixed: true });
        expect(summariseSources([300, 280])).toEqual({ max: 300, mixed: false });
        expect(summariseSources([])).toBeNull();
    });

    it("reports the remembered reach for the chosen resolution, and no estimate for a quick export", async () => {
        rememberReach(4400, 2400, "");
        const cards = [card("a", "scry-png")];
        const { result, rerender } = renderHook((dpi: number) => usePdfInsights({ cards, frontCards: cards, mode: "fronts", dpi, quality: "high", bleedMm: 1 }), { initialProps: 900 });
        expect(result.current.reach).toBeNull();
        expect(result.current.estimate).toBeNull();
        rerender(4400);
        await waitFor(() => expect(result.current.reach).toBe(2400));
    });
});
