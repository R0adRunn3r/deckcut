import { create } from "zustand";
import { generateUUID } from "../helpers/uuid";

export type ActionType =
    | "ADD_CARDS"
    | "DELETE_CARD"
    | "DELETE_CARDS_BATCH"
    | "DUPLICATE_CARD"
    | "DUPLICATE_CARDS_BATCH"
    | "REORDER_CARDS"
    | "REORDER_MULTIPLE_CARDS"
    | "CHANGE_ARTWORK"
    | "CHANGE_CARDBACK"
    | "CHANGE_SETTING"
    | "UPDATE_BLEED_SETTINGS";

export interface UndoableAction {
    id: string;
    type: ActionType;
    timestamp: number;
    description: string;
    undo: () => Promise<void>;
    redo: () => Promise<void>;
}

const MAX_HISTORY_SIZE = 50;

interface UndoRedoState {
    undoStack: UndoableAction[];
    redoStack: UndoableAction[];
    isPerformingAction: boolean; // blocks recording during undo/redo
    /** Changes not recorded yet, e.g. a size being typed (helpers/undoableSettings.ts). An undo records them first, so they count as undoable. */
    pendingSteps: number;
}

interface UndoRedoActions {
    /** Returns the action's id; undefined when it is not recorded. */
    pushAction: (action: Omit<UndoableAction, "id" | "timestamp">) => string | undefined;
    /** Updates the last action's description after more was added to it. Returns false, changing nothing, when it is no longer the last. */
    growLastAction: (id: string, description: string) => boolean;
    /** Updates an action's description after part of it was removed; null removes the action. */
    shrinkAction: (id: string, description: string | null) => void;
    undo: () => Promise<void>;
    redo: () => Promise<void>;
    canUndo: () => boolean;
    canRedo: () => boolean;
    clearHistory: () => void;
    getUndoDescription: () => string | null;
    getRedoDescription: () => string | null;
    /**
     * Undoes or redoes until `position` actions are applied: 0 is the state before the oldest recorded action,
     * `undoStack.length` the current one. Stops at the first step that fails.
     */
    goTo: (position: number) => Promise<void>;
    /** Runs before every undo and redo. Returns the unsubscribe function. */
    onBeforeRun: (callback: () => void) => () => void;
    /** Runs when the history is cleared. Returns the unsubscribe function. */
    onClear: (callback: () => void) => () => void;
    setPendingSteps: (count: number) => void;
}

type UndoRedoStore = UndoRedoState & UndoRedoActions;

/** Steps from the current position to `position`: negative is undo, positive is redo. Clamped to the history. */
export function stepsToPosition(undoCount: number, redoCount: number, position: number): number {
    const target = Math.max(0, Math.min(undoCount + redoCount, Math.floor(position)));
    return target - undoCount;
}

/** Record pending changes here, so an undo takes those back and not the step before them. */
const beforeRun = new Set<() => void>();

/** Drop pending changes here: they belong to the cleared history. */
const afterClear = new Set<() => void>();

export const useUndoRedoStore = create<UndoRedoStore>()((set, get) => {
    /** Callers must set isPerformingAction. Returns false when there is nothing to do or the step failed. */
    const step = async (direction: "undo" | "redo"): Promise<boolean> => {
        const { undoStack, redoStack } = get();
        const source = direction === "undo" ? undoStack : redoStack;
        if (source.length === 0) return false;

        const action = source[source.length - 1];
        try {
            if (direction === "undo") {
                await action.undo();
                set((state) => ({
                    undoStack: state.undoStack.slice(0, -1),
                    redoStack: [...state.redoStack, action],
                }));
            } else {
                await action.redo();
                set((state) => ({
                    redoStack: state.redoStack.slice(0, -1),
                    undoStack: [...state.undoStack, action],
                }));
            }
            return true;
        } catch (error) {
            console.error(`[UndoRedo] Failed to ${direction} action:`, error);
            return false;
        }
    };

    const run = async (direction: "undo" | "redo", count: number) => {
        if (count <= 0 || get().isPerformingAction) return;
        for (const callback of beforeRun) callback();
        set({ isPerformingAction: true });
        try {
            for (let i = 0; i < count; i++) {
                if (!(await step(direction))) break;
            }
        } finally {
            set({ isPerformingAction: false });
        }
    };

    return {
        undoStack: [],
        redoStack: [],
        isPerformingAction: false,
        pendingSteps: 0,

        pushAction: (action) => {
            if (get().isPerformingAction) return undefined;

            const newAction: UndoableAction = {
                ...action,
                id: generateUUID(),
                timestamp: Date.now(),
            };

            set((state) => {
                const newUndoStack = [...state.undoStack, newAction];
                if (newUndoStack.length > MAX_HISTORY_SIZE) {
                    newUndoStack.shift();
                }
                return {
                    undoStack: newUndoStack,
                    redoStack: [],
                };
            });
            return newAction.id;
        },

        growLastAction: (id, description) => {
            const { undoStack, isPerformingAction } = get();
            if (isPerformingAction || undoStack[undoStack.length - 1]?.id !== id) return false;
            // Like any new action, this discards the redo stack
            set({ undoStack: [...undoStack.slice(0, -1), { ...undoStack[undoStack.length - 1], description }], redoStack: [] });
            return true;
        },

        shrinkAction: (id, description) => {
            const revised = (stack: UndoableAction[]) => (description === null
                ? stack.filter((action) => action.id !== id)
                : stack.map((action) => (action.id === id ? { ...action, description } : action)));
            set(({ undoStack, redoStack }) => ({ undoStack: revised(undoStack), redoStack: revised(redoStack) }));
        },

        onBeforeRun: (callback) => {
            beforeRun.add(callback);
            return () => { beforeRun.delete(callback); };
        },

        onClear: (callback) => {
            afterClear.add(callback);
            return () => { afterClear.delete(callback); };
        },

        setPendingSteps: (count) => {
            if (get().pendingSteps !== count) set({ pendingSteps: count });
        },

        undo: () => run("undo", 1),

        redo: () => run("redo", 1),

        goTo: async (position) => {
            const { undoStack, redoStack } = get();
            const steps = stepsToPosition(undoStack.length, redoStack.length, position);
            if (steps < 0) await run("undo", -steps);
            else if (steps > 0) await run("redo", steps);
        },

        canUndo: () => {
            const { undoStack, pendingSteps, isPerformingAction } = get();
            return (undoStack.length > 0 || pendingSteps > 0) && !isPerformingAction;
        },

        canRedo: () => {
            const { redoStack, isPerformingAction } = get();
            return redoStack.length > 0 && !isPerformingAction;
        },

        clearHistory: () => {
            for (const callback of afterClear) callback();
            set({ undoStack: [], redoStack: [], pendingSteps: 0 });
        },

        getUndoDescription: () => {
            const { undoStack } = get();
            if (undoStack.length === 0) return null;
            return undoStack[undoStack.length - 1].description;
        },

        getRedoDescription: () => {
            const { redoStack } = get();
            if (redoStack.length === 0) return null;
            return redoStack[redoStack.length - 1].description;
        },
    };
});
