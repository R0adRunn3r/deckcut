import { cardSizeOf, pageSizeMmOf, projectBleedMmOf, useSettingsStore } from "@/store/settings";
import { maxGrid } from "@/helpers/cardSize";
import { useUndoRedoStore } from "@/store/undoRedo";

const KEYS = ["pageSizePreset", "pageOrientation", "pageWidth", "pageHeight", "pageSizeUnit", "columns", "rows"] as const;
type Snapshot = Pick<ReturnType<typeof useSettingsStore.getState>, (typeof KEYS)[number]>;

function snapshot(): Snapshot {
    const s = useSettingsStore.getState();
    return Object.fromEntries(KEYS.map((k) => [k, s[k]])) as Snapshot;
}

/** The largest card grid the project's page holds, with bleed and spacing, within the Layout panel's limits. */
export function gridThatFits(s: Pick<ReturnType<typeof useSettingsStore.getState>,
    "pageWidth" | "pageHeight" | "pageSizeUnit" | "bleedEdge" | "bleedEdgeWidth" | "bleedEdgeUnit" | "cardSpacingMm" |
    "cardWidthMm" | "cardHeightMm" | "cardCornerRadiusMm">): { columns: number; rows: number } {
    return maxGrid(pageSizeMmOf(s), cardSizeOf(s), projectBleedMmOf(s), s.cardSpacingMm);
}

/**
 * Switches a project whose page is too small for the calibration sheets. The card grid grows to what the new
 * page holds and never shrinks; page and grid are one undo step.
 */
export function switchProjectPage(preset: "A4" | "Letter"): void {
    const before = snapshot();
    useSettingsStore.getState().setPageSizePreset(preset);
    const s = useSettingsStore.getState();
    const fit = gridThatFits(s);
    if (s.columns < fit.columns || s.rows < fit.rows) {
        useSettingsStore.setState({ columns: Math.max(s.columns, fit.columns), rows: Math.max(s.rows, fit.rows) });
    }
    const after = snapshot();
    useUndoRedoStore.getState().pushAction({
        type: "CHANGE_SETTING",
        description: "Change page size",
        undo: async () => {
            useSettingsStore.setState(before);
        },
        redo: async () => {
            useSettingsStore.setState(after);
        },
    });
}
