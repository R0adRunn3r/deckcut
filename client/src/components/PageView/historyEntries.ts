import type { ActionType, UndoableAction } from "@/store/undoRedo";

/** Label of the row that stands for the state before every recorded action. */
export const HISTORY_START_LABEL = "Start of history";

export type HistoryEntryStatus = "done" | "current" | "undone";

export interface HistoryEntry {
    key: string;
    label: string;
    /** null for the start row */
    type: ActionType | null;
    /** Position to pass to `goTo` to return to the state after this entry */
    position: number;
    status: HistoryEntryStatus;
}

type HistoryAction = Pick<UndoableAction, "id" | "type" | "description">;

/**
 * The rows of the history menu, oldest first. Each row is the state after its action; the first is the state before
 * the oldest recorded one, and rows after the current state can be redone.
 */
export function buildHistoryEntries(
    undoStack: readonly HistoryAction[],
    redoStack: readonly HistoryAction[],
): HistoryEntry[] {
    // The next action to redo sits at the end of the redo stack
    const chronological = [...undoStack, ...[...redoStack].reverse()];
    const current = undoStack.length;

    const statusOf = (position: number): HistoryEntryStatus =>
        position === current ? "current" : position < current ? "done" : "undone";

    return [
        {
            key: "start",
            label: HISTORY_START_LABEL,
            type: null,
            position: 0,
            status: statusOf(0),
        },
        ...chronological.map((action, index) => ({
            key: action.id,
            label: action.description,
            type: action.type,
            position: index + 1,
            status: statusOf(index + 1),
        })),
    ];
}

/** Index of the row to focus after moving with the keyboard, clamped to the list. */
export function moveFocusIndex(current: number, key: string, count: number): number | null {
    if (count === 0) return null;
    switch (key) {
        case "ArrowUp":
            return Math.max(0, current - 1);
        case "ArrowDown":
            return Math.min(count - 1, current + 1);
        case "Home":
            return 0;
        case "End":
            return count - 1;
        default:
            return null;
    }
}
