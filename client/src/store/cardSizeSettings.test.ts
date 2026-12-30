import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { cardSizeOf, holdCardSizeUndoStep, normaliseCardSizeSettings, useSettingsStore } from "./settings";
import { useUndoRedoStore } from "./undoRedo";
import { CARD_SIZE_PRESETS, STANDARD_CARD_SIZE } from "@/helpers/cardSize";

const store = () => useSettingsStore.getState();
const grid = () => ({ columns: store().columns, rows: store().rows });

/** Let the debounced undo recording commit. */
const settle = () => vi.advanceTimersByTime(600);

describe("card size in the settings store", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        store().resetSettings();
        useSettingsStore.setState({ pageSizePreset: "A4", pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm" });
        useUndoRedoStore.getState().clearHistory();
    });

    afterEach(() => {
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
    });

    it("starts at the standard size, shown in millimetres, pictures filling the card", () => {
        expect(cardSizeOf(store())).toEqual(STANDARD_CARD_SIZE);
        expect(store().cardSizePreset).toBe("standard");
        expect(store().cardSizeUnit).toBe("mm");
        expect(store().pictureFit).toBe("fill");
        expect(store().gridAdjustedForCardSize).toBeNull();
    });

    it("takes a preset's numbers", () => {
        for (const p of CARD_SIZE_PRESETS) {
            expect(store().setCardSizePreset(p.id)).toBeNull();
            expect(store().cardSizePreset).toBe(p.id);
            expect(cardSizeOf(store())).toEqual({ widthMm: p.widthMm, heightMm: p.heightMm, cornerRadiusMm: p.cornerRadiusMm });
        }
    });

    it("keeps the numbers when the preset becomes custom", () => {
        store().setCardSizePreset("japanese");
        expect(store().setCardSizePreset("custom")).toBeNull();
        expect(store().cardSizePreset).toBe("custom");
        expect(cardSizeOf(store())).toEqual({ widthMm: 59, heightMm: 86, cornerRadiusMm: 1.5 });
    });

    it("names the preset a size is, or custom", () => {
        expect(store().setCardSize({ widthMm: 59, heightMm: 86, cornerRadiusMm: 3 })).toBeNull();
        expect(store().cardSizePreset).toBe("japanese");
        store().setCardSize({ widthMm: 63.5, heightMm: 88.9, cornerRadiusMm: 3.175 });
        expect(store().cardSizePreset).toBe("poker");
        store().setCardSize({ widthMm: 63, heightMm: 88, cornerRadiusMm: 2.5 });
        expect(store().cardSizePreset).toBe("standard");
        store().setCardSize({ widthMm: 88, heightMm: 63, cornerRadiusMm: 2.5 });
        expect(store().cardSizePreset).toBe("custom");
        expect(cardSizeOf(store())).toEqual({ widthMm: 88, heightMm: 63, cornerRadiusMm: 2.5 });
    });

    it("refuses a size that cannot be used and changes nothing", () => {
        store().setCardSizePreset("japanese");
        const before = { ...cardSizeOf(store()), preset: store().cardSizePreset, ...grid() };
        expect(store().setCardSize({ widthMm: 5, heightMm: 86, cornerRadiusMm: 3 })).toEqual({ reason: "too-small", field: "width", minMm: 10 });
        expect(store().setCardSize({ widthMm: Number.NaN, heightMm: 86, cornerRadiusMm: 3 })).toEqual({ reason: "not-a-number", field: "width" });
        expect(store().setCardSize({ widthMm: 300, heightMm: 86, cornerRadiusMm: 3 })).toEqual({ reason: "too-wide", maxMm: 208 });
        expect(store().setCardSize({ widthMm: 59, heightMm: 400, cornerRadiusMm: 3 })).toEqual({ reason: "too-tall", maxMm: 295 });
        expect(store().setCardSize({ widthMm: 20, heightMm: 20, cornerRadiusMm: 11 })).toEqual({ reason: "corners-too-large", maxMm: 10 });
        expect({ ...cardSizeOf(store()), preset: store().cardSizePreset, ...grid() }).toEqual(before);
    });

    it("refuses a preset the page cannot hold", () => {
        useSettingsStore.setState({ pageSizePreset: "Custom", pageWidth: 100, pageHeight: 100, pageSizeUnit: "mm" });
        expect(store().setCardSizePreset("tarot")).toEqual({ reason: "too-tall", maxMm: 98 });
        expect(store().cardSizePreset).toBe("standard");
    });

    it("accepts square corners, a round token, the smallest chit and the largest card of the page", () => {
        expect(store().setCardSize({ widthMm: 63, heightMm: 88, cornerRadiusMm: 0 })).toBeNull();
        expect(store().setCardSize({ widthMm: 70, heightMm: 70, cornerRadiusMm: 35 })).toBeNull();
        expect(store().setCardSize({ widthMm: 10, heightMm: 10, cornerRadiusMm: 0 })).toBeNull();
        expect(store().setCardSize({ widthMm: 208, heightMm: 295, cornerRadiusMm: 2.5 })).toBeNull();
        expect(grid()).toEqual({ columns: 1, rows: 1 });
    });

    describe("the grid rule", () => {
        it("moves a grid that was the most that fit to the most that fit the new size, and says so", () => {
            expect(grid()).toEqual({ columns: 3, rows: 3 });
            store().setCardSizePreset("tarot");
            expect(grid()).toEqual({ columns: 2, rows: 2 });
            expect(store().gridAdjustedForCardSize).toEqual({ columns: 2, rows: 2 });
            store().setCardSizePreset("mini-american");
            expect(grid()).toEqual({ columns: 4, rows: 4 });
            expect(store().gridAdjustedForCardSize).toEqual({ columns: 4, rows: 4 });
        });

        it("keeps a grid the user chose while it still fits", () => {
            store().setColumns(2);
            store().setRows(2);
            store().setCardSizePreset("mini-american");
            expect(grid()).toEqual({ columns: 2, rows: 2 });
            expect(store().gridAdjustedForCardSize).toBeNull();
        });

        it("drops a grid the user chose to the most that fit when it no longer fits", () => {
            store().setColumns(3);
            store().setRows(2);
            store().setCardSizePreset("tarot");
            expect(grid()).toEqual({ columns: 2, rows: 2 });
            expect(store().gridAdjustedForCardSize).toEqual({ columns: 2, rows: 2 });
        });

        it("counts the bleed and the spacing of the project", () => {
            // 3 x (59 + 2 x 5.5) = 210: three Japanese cards across still fit A4 with 5.5 mm of bleed, not with 6
            useSettingsStore.setState({ bleedEdgeWidth: 6, bleedEdgeUnit: "mm", bleedEdge: true, columns: 2, rows: 3 });
            store().setCardSizePreset("japanese");
            expect(grid()).toEqual({ columns: 2, rows: 3 });
            useSettingsStore.setState({ bleedEdge: false, columns: 3, rows: 3 });
            store().setCardSizePreset("tarot");
            expect(grid()).toEqual({ columns: 3, rows: 2 });
        });

        it("forgets the note when columns or rows are edited", () => {
            store().setCardSizePreset("tarot");
            expect(store().gridAdjustedForCardSize).not.toBeNull();
            store().setColumns(1);
            expect(store().gridAdjustedForCardSize).toBeNull();
            store().setCardSizePreset("standard");
            // 1 x 2 was not the most that fit a tarot card (2 x 2): it stays
            expect(grid()).toEqual({ columns: 1, rows: 2 });
            store().setCardSizePreset("mini");
            store().setRows(2);
            expect(store().gridAdjustedForCardSize).toBeNull();
        });

        it("keeps the note while later size changes leave the grid alone", () => {
            store().setCardSizePreset("tarot");
            expect(store().gridAdjustedForCardSize).toEqual({ columns: 2, rows: 2 });
            // A slightly narrower card: still 2 x 2, the grid the rule had set
            store().setCardSize({ widthMm: 69, heightMm: 120, cornerRadiusMm: 3 });
            expect(grid()).toEqual({ columns: 2, rows: 2 });
            expect(store().gridAdjustedForCardSize).toEqual({ columns: 2, rows: 2 });
        });

        it("does not cut a grid that already ran past the page before the size changed", () => {
            // Letter, 3 mm of bleed: three rows of standard cards are 282 mm on a 279.4 mm page
            useSettingsStore.setState({ pageSizePreset: "Letter", pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in", bleedEdge: true, bleedEdgeWidth: 3, bleedEdgeUnit: "mm", columns: 3, rows: 3 });
            expect(store().setCardSizePreset("poker")).toBeNull();
            expect(grid()).toEqual({ columns: 3, rows: 3 });
            expect(store().gridAdjustedForCardSize).toBeNull();
        });

        it("forgets the note when the page, its orientation, the bleed or the spacing change", () => {
            const noted = () => {
                store().setCardSizePreset("standard");
                useSettingsStore.setState({ pageSizePreset: "A4", pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm", pageOrientation: "portrait", columns: 3, rows: 3, bleedEdge: true, bleedEdgeWidth: 1, bleedEdgeUnit: "mm", cardSpacingMm: 0 });
                store().setCardSizePreset("tarot");
                expect(store().gridAdjustedForCardSize).toEqual({ columns: 2, rows: 2 });
            };
            const changes: Array<[string, () => void]> = [
                ["page preset", () => store().setPageSizePreset("A3")],
                ["page width", () => store().setPageWidth(300)],
                ["page height", () => store().setPageHeight(400)],
                ["orientation", () => store().swapPageOrientation()],
                ["bleed width", () => store().setBleedEdgeWidth(3)],
                ["bleed off", () => store().setBleedEdge(false)],
                ["bleed unit", () => store().setBleedEdgeUnit("in")],
                ["spacing", () => store().setCardSpacingMm(2)],
            ];
            for (const [what, change] of changes) {
                noted();
                change();
                expect(store().gridAdjustedForCardSize, what).toBeNull();
                // The grid itself is left as it was
                expect(grid(), what).toEqual({ columns: 2, rows: 2 });
            }
        });

        it("leaves the grid alone when the page size changes (no rule there)", () => {
            store().setPageSizePreset("A3");
            expect(grid()).toEqual({ columns: 3, rows: 3 });
            expect(store().gridAdjustedForCardSize).toBeNull();
        });
    });

    describe("undo", () => {
        const tall = (heightMm: number) => ({ widthMm: 63, heightMm, cornerRadiusMm: 2.5 });
        const history = () => useUndoRedoStore.getState().undoStack;

        it("records a run of size changes held open as one step, whatever the pauses between them", async () => {
            const release = holdCardSizeUndoStep();
            // A height typed digit by digit: 12 is applied at the first pause, 120 at the second
            expect(store().setCardSize(tall(12))).toBeNull();
            settle();
            settle();
            expect(grid()).toEqual({ columns: 3, rows: 10 });
            expect(store().setCardSize(tall(120))).toBeNull();
            settle();
            // Nothing is recorded while the run is open
            expect(history()).toHaveLength(0);
            release();
            expect(history()).toHaveLength(1);
            await useUndoRedoStore.getState().undo();
            expect(cardSizeOf(store())).toEqual(STANDARD_CARD_SIZE);
            expect(store().cardSizePreset).toBe("standard");
            expect(grid()).toEqual({ columns: 3, rows: 3 });
            expect(store().gridAdjustedForCardSize).toBeNull();
            await useUndoRedoStore.getState().redo();
            expect(cardSizeOf(store())).toEqual(tall(120));
            expect(grid()).toEqual({ columns: 3, rows: 2 });
            // Releasing again does nothing
            release();
            expect(useUndoRedoStore.getState().undoStack).toHaveLength(1);
        });

        it("without a run held open, each pause is a step of its own", () => {
            store().setCardSize(tall(12));
            settle();
            store().setCardSize(tall(120));
            settle();
            expect(history()).toHaveLength(2);
        });

        it("records nothing for a run that changed nothing, and keeps an earlier change as its own step", async () => {
            holdCardSizeUndoStep()();
            expect(history()).toHaveLength(0);
            // A preset chosen just before the run begins is not swallowed by it
            store().setCardSizePreset("tarot");
            const release = holdCardSizeUndoStep();
            expect(history()).toHaveLength(1);
            store().setCardSize(tall(100));
            release();
            expect(history()).toHaveLength(2);
            await useUndoRedoStore.getState().undo();
            expect(store().cardSizePreset).toBe("tarot");
        });

        it("records an open run before an undo that is asked for meanwhile, so the undo takes it back", async () => {
            const release = holdCardSizeUndoStep();
            store().setCardSize(tall(12));
            settle();
            store().setCardSize(tall(120));
            await useUndoRedoStore.getState().undo();
            expect(cardSizeOf(store())).toEqual(STANDARD_CARD_SIZE);
            expect(grid()).toEqual({ columns: 3, rows: 3 });
            expect(useUndoRedoStore.getState().redoStack).toHaveLength(1);
            release();
            expect(history()).toHaveLength(0);
        });

        it("drops a change still being gathered when the history is cleared (another project is opened)", async () => {
            const openSquareProject = () => {
                // As switching projects does: the history is cleared, the other project's settings arrive, the history is cleared again
                useUndoRedoStore.getState().clearHistory();
                store().setAllSettings({ cardSizePreset: "square", cardWidthMm: 70, cardHeightMm: 70, cardCornerRadiusMm: 3, columns: 2, rows: 4 });
                useUndoRedoStore.getState().clearHistory();
            };
            // A size change within its pause, not recorded yet
            store().setCardSizePreset("tarot");
            openSquareProject();
            settle();
            expect(history()).toHaveLength(0);
            // A size being typed, held open
            store().setCardSizePreset("standard");
            settle();
            useUndoRedoStore.getState().clearHistory();
            const release = holdCardSizeUndoStep();
            store().setCardSize(tall(120));
            openSquareProject();
            release();
            settle();
            expect(history()).toHaveLength(0);
            expect(useUndoRedoStore.getState().canUndo()).toBe(false);
            await useUndoRedoStore.getState().undo();
            // Nothing of the first project reaches the second
            expect(cardSizeOf(store())).toEqual({ widthMm: 70, heightMm: 70, cornerRadiusMm: 3 });
            expect(grid()).toEqual({ columns: 2, rows: 4 });
            // A single setting within its pause is dropped the same way
            store().setCardSpacingMm(2);
            openSquareProject();
            settle();
            expect(history()).toHaveLength(0);
        });

        it("has something to undo as soon as a change is being gathered, before it is recorded", async () => {
            expect(useUndoRedoStore.getState().canUndo()).toBe(false);
            const release = holdCardSizeUndoStep();
            expect(useUndoRedoStore.getState().canUndo()).toBe(false);
            store().setCardSize(tall(120));
            settle();
            expect(history()).toHaveLength(0);
            expect(useUndoRedoStore.getState().pendingSteps).toBe(1);
            expect(useUndoRedoStore.getState().canUndo()).toBe(true);
            release();
            expect(useUndoRedoStore.getState().pendingSteps).toBe(0);
            expect(history()).toHaveLength(1);
            expect(useUndoRedoStore.getState().canUndo()).toBe(true);
            await useUndoRedoStore.getState().undo();
            expect(useUndoRedoStore.getState().canUndo()).toBe(false);
            // Within the pause of a change that is not held, too
            store().setCardSizePreset("tarot");
            expect(useUndoRedoStore.getState().canUndo()).toBe(true);
            await useUndoRedoStore.getState().undo();
            expect(store().cardSizePreset).toBe("standard");
            expect(useUndoRedoStore.getState().pendingSteps).toBe(0);
        });

        it("brings back the size and the grid in one step, and redoes both", async () => {
            store().setCardSizePreset("tarot");
            settle();
            const undo = useUndoRedoStore.getState();
            expect(undo.undoStack).toHaveLength(1);
            await undo.undo();
            expect(store().cardSizePreset).toBe("standard");
            expect(cardSizeOf(store())).toEqual(STANDARD_CARD_SIZE);
            expect(grid()).toEqual({ columns: 3, rows: 3 });
            expect(store().gridAdjustedForCardSize).toBeNull();
            await useUndoRedoStore.getState().redo();
            expect(store().cardSizePreset).toBe("tarot");
            expect(cardSizeOf(store())).toEqual({ widthMm: 70, heightMm: 120, cornerRadiusMm: 3 });
            expect(grid()).toEqual({ columns: 2, rows: 2 });
            expect(store().gridAdjustedForCardSize).toEqual({ columns: 2, rows: 2 });
        });

        it("records a run of quick changes as one step, from the first value to the last", async () => {
            store().setCardSize({ widthMm: 70, heightMm: 88, cornerRadiusMm: 2.5 });
            store().setCardSize({ widthMm: 70, heightMm: 100, cornerRadiusMm: 2.5 });
            store().setCardSize({ widthMm: 70, heightMm: 120, cornerRadiusMm: 3 });
            settle();
            expect(useUndoRedoStore.getState().undoStack).toHaveLength(1);
            await useUndoRedoStore.getState().undo();
            expect(cardSizeOf(store())).toEqual(STANDARD_CARD_SIZE);
            expect(grid()).toEqual({ columns: 3, rows: 3 });
        });

        it("records nothing when a refused size changed nothing", () => {
            store().setCardSize({ widthMm: 5, heightMm: 5, cornerRadiusMm: 0 });
            store().setCardSizePreset("standard");
            settle();
            expect(useUndoRedoStore.getState().undoStack).toHaveLength(0);
        });

        it("undoes the unit and the fit like any other setting", async () => {
            store().setCardSizeUnit("in");
            settle();
            store().setPictureFit("whole");
            settle();
            expect(useUndoRedoStore.getState().undoStack).toHaveLength(2);
            await useUndoRedoStore.getState().undo();
            expect(store().pictureFit).toBe("fill");
            expect(store().cardSizeUnit).toBe("in");
            await useUndoRedoStore.getState().undo();
            expect(store().cardSizeUnit).toBe("mm");
        });

        it("ignores values that are neither unit nor fit", () => {
            store().setCardSizeUnit("cm" as never);
            store().setPictureFit("stretch" as never);
            expect(store().cardSizeUnit).toBe("mm");
            expect(store().pictureFit).toBe("fill");
        });
    });

    it("goes back to the standard size with the other layout settings, and Reset can be undone", async () => {
        store().setCardSizePreset("tarot");
        store().setCardSizeUnit("in");
        store().setPictureFit("whole");
        settle();
        store().resetSettings();
        expect(store().cardSizePreset).toBe("standard");
        expect(cardSizeOf(store())).toEqual(STANDARD_CARD_SIZE);
        expect(store().cardSizeUnit).toBe("mm");
        expect(store().pictureFit).toBe("fill");
        expect(store().gridAdjustedForCardSize).toBeNull();
        await useUndoRedoStore.getState().undo();
        expect(store().cardSizePreset).toBe("tarot");
        expect(cardSizeOf(store())).toEqual({ widthMm: 70, heightMm: 120, cornerRadiusMm: 3 });
        expect(store().cardSizeUnit).toBe("in");
        expect(store().pictureFit).toBe("whole");
        expect(store().gridAdjustedForCardSize).toEqual({ columns: 2, rows: 2 });
    });

    it("Reset then Undo brings the page back in its own unit", async () => {
        store().setPageSizePreset("A4");
        useSettingsStore.setState({ bleedEdgeUnit: "in", bleedEdgeWidth: 0.125 });
        settle();
        useUndoRedoStore.getState().clearHistory();
        const before = { preset: store().pageSizePreset, unit: store().pageSizeUnit, width: store().pageWidth, height: store().pageHeight, bleedUnit: store().bleedEdgeUnit, bleed: store().bleedEdgeWidth };
        expect(before).toMatchObject({ preset: "A4", unit: "mm", width: 210, height: 297 });
        store().resetSettings();
        expect(store().pageSizeUnit).toBe("in");
        await useUndoRedoStore.getState().undo();
        expect({ preset: store().pageSizePreset, unit: store().pageSizeUnit, width: store().pageWidth, height: store().pageHeight, bleedUnit: store().bleedEdgeUnit, bleed: store().bleedEdgeWidth }).toEqual(before);
    });

    describe("loading a project", () => {
        it("reads a project saved before the size existed as the standard size", () => {
            store().setCardSizePreset("tarot");
            store().resetSettings();
            store().setAllSettings({ columns: 4, rows: 2, bleedEdgeWidth: 2 });
            expect(store().cardSizePreset).toBe("standard");
            expect(cardSizeOf(store())).toEqual(STANDARD_CARD_SIZE);
            expect(store().pictureFit).toBe("fill");
            expect(grid()).toEqual({ columns: 4, rows: 2 });
        });

        it("reads back what a project saved, grid untouched", () => {
            store().setAllSettings({
                cardSizePreset: "custom", cardWidthMm: 88, cardHeightMm: 63, cardCornerRadiusMm: 0, cardSizeUnit: "in", pictureFit: "whole",
                columns: 2, rows: 4, gridAdjustedForCardSize: { columns: 2, rows: 4 },
            });
            expect(store().cardSizePreset).toBe("custom");
            expect(cardSizeOf(store())).toEqual({ widthMm: 88, heightMm: 63, cornerRadiusMm: 0 });
            expect(store().cardSizeUnit).toBe("in");
            expect(store().pictureFit).toBe("whole");
            expect(grid()).toEqual({ columns: 2, rows: 4 });
            expect(store().gridAdjustedForCardSize).toEqual({ columns: 2, rows: 4 });
        });

        it("trusts the numbers over the preset's name", () => {
            // A preset whose table numbers changed since the project was saved
            store().setAllSettings({ cardSizePreset: "european", cardWidthMm: 59, cardHeightMm: 92, cardCornerRadiusMm: 2.5 });
            expect(cardSizeOf(store())).toEqual({ widthMm: 59, heightMm: 92, cornerRadiusMm: 2.5 });
            expect(store().cardSizePreset).toBe("custom");
        });

        it("replaces unusable values with the standard size", () => {
            const n = normaliseCardSizeSettings({
                cardSizePreset: "nonsense" as never, cardWidthMm: Number.NaN, cardHeightMm: 88, cardCornerRadiusMm: 2.5,
                cardSizeUnit: "cm" as never, pictureFit: "stretch" as never, gridAdjustedForCardSize: { columns: 0, rows: 2 },
            });
            expect(n.cardSizePreset).toBe("standard");
            expect([n.cardWidthMm, n.cardHeightMm, n.cardCornerRadiusMm]).toEqual([63, 88, 2.5]);
            expect(n.cardSizeUnit).toBe("mm");
            expect(n.pictureFit).toBe("fill");
            expect(n.gridAdjustedForCardSize).toBeNull();
        });

        it("keeps corners within half the shorter side", () => {
            const n = normaliseCardSizeSettings({ cardWidthMm: 20, cardHeightMm: 30, cardCornerRadiusMm: 25 });
            expect(n.cardCornerRadiusMm).toBe(10);
            expect(n.cardSizePreset).toBe("custom");
        });
    });
});
