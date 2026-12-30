import { describe, it, expect, beforeEach } from "vitest";
import { useSettingsStore } from "@/store/settings";
import { useUndoRedoStore } from "@/store/undoRedo";
import { gridThatFits, switchProjectPage } from "./projectPage";

describe("switching a too-small project page to A4 or Letter", () => {
    beforeEach(() => {
        useUndoRedoStore.setState({ undoStack: [], redoStack: [], isPerformingAction: false });
        // An A5 project whose grid the small page had forced down to 2 x 2
        useSettingsStore.setState({
            pageSizePreset: "Custom", pageOrientation: "portrait", pageWidth: 148, pageHeight: 210, pageSizeUnit: "mm",
            columns: 2, rows: 2, bleedEdge: true, bleedEdgeWidth: 1, bleedEdgeUnit: "mm", cardSpacingMm: 0,
        });
    });

    it("the grid grows back to what the new page holds, in one undo step", async () => {
        switchProjectPage("A4");
        expect(useSettingsStore.getState()).toMatchObject({ pageSizePreset: "A4", pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm", columns: 3, rows: 3 });
        expect(useUndoRedoStore.getState().undoStack).toHaveLength(1);
        await useUndoRedoStore.getState().undo();
        expect(useSettingsStore.getState()).toMatchObject({ pageSizePreset: "Custom", pageWidth: 148, pageHeight: 210, columns: 2, rows: 2 });
        await useUndoRedoStore.getState().redo();
        expect(useSettingsStore.getState()).toMatchObject({ pageSizePreset: "A4", columns: 3, rows: 3 });
    });

    it("Letter holds 3 x 3 standard cards too; a larger grid is kept", () => {
        useSettingsStore.setState({ columns: 1, rows: 1 });
        switchProjectPage("Letter");
        expect(useSettingsStore.getState()).toMatchObject({ pageSizePreset: "Letter", pageWidth: 8.5, pageHeight: 11, pageSizeUnit: "in", columns: 3, rows: 3 });
        useSettingsStore.setState({ columns: 4, rows: 3 });
        switchProjectPage("A4");
        expect(useSettingsStore.getState()).toMatchObject({ columns: 4, rows: 3 });
    });

    it("counts bleed and spacing", () => {
        const base = { pageWidth: 210, pageHeight: 297, pageSizeUnit: "mm" as const, bleedEdge: false, bleedEdgeWidth: 0, bleedEdgeUnit: "mm" as const, cardSpacingMm: 0, cardWidthMm: 63, cardHeightMm: 88, cardCornerRadiusMm: 2.5 };
        expect(gridThatFits(base)).toEqual({ columns: 3, rows: 3 });
        expect(gridThatFits({ ...base, pageWidth: 148, pageHeight: 210 })).toEqual({ columns: 2, rows: 2 });
        expect(gridThatFits({ ...base, cardSpacingMm: 20 })).toEqual({ columns: 2, rows: 2 });
        expect(gridThatFits({ ...base, pageWidth: 50, pageHeight: 50 })).toEqual({ columns: 1, rows: 1 });
    });
});
