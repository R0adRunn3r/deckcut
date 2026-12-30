import { useEffect, useMemo, useRef } from "react";
import {
    ArrowUpDown,
    Check,
    Copy,
    Crop,
    Flag,
    Image as ImageIcon,
    Plus,
    RefreshCw,
    SlidersHorizontal,
    Trash2,
    type LucideIcon,
} from "lucide-react";
import { useUndoRedoStore, type ActionType } from "@/store/undoRedo";
import { buildHistoryEntries, moveFocusIndex, type HistoryEntry } from "./historyEntries";

const ACTION_ICONS: Record<ActionType, LucideIcon> = {
    ADD_CARDS: Plus,
    DELETE_CARD: Trash2,
    DELETE_CARDS_BATCH: Trash2,
    DUPLICATE_CARD: Copy,
    DUPLICATE_CARDS_BATCH: Copy,
    REORDER_CARDS: ArrowUpDown,
    REORDER_MULTIPLE_CARDS: ArrowUpDown,
    CHANGE_ARTWORK: ImageIcon,
    CHANGE_CARDBACK: RefreshCw,
    CHANGE_SETTING: SlidersHorizontal,
    UPDATE_BLEED_SETTINGS: Crop,
};

const ROW_BASE =
    "no-active-translate w-full flex items-center gap-2.5 px-3 py-1.5 text-left text-sm rounded-md " +
    "focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500";

const ROW_STATUS: Record<HistoryEntry["status"], string> = {
    current: "bg-gray-100 dark:bg-gray-700 text-gray-900 dark:text-white font-medium",
    done: "text-gray-800 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-700",
    undone: "text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 hover:text-gray-800 dark:hover:text-gray-100",
};

interface HistoryMenuProps {
    id: string;
    /** `restoreFocus`: focus returns to the button that opened the menu */
    onClose: (restoreFocus: boolean) => void;
}

/**
 * The recent undoable actions. Picking a row undoes or redoes every step up to it; the menu stays open
 * so that the user can move back and forth.
 */
export function HistoryMenu({ id, onClose }: HistoryMenuProps) {
    const undoStack = useUndoRedoStore((s) => s.undoStack);
    const redoStack = useUndoRedoStore((s) => s.redoStack);
    const isBusy = useUndoRedoStore((s) => s.isPerformingAction);
    const goTo = useUndoRedoStore((s) => s.goTo);

    const entries = useMemo(() => buildHistoryEntries(undoStack, redoStack), [undoStack, redoStack]);
    const currentIndex = entries.findIndex((e) => e.status === "current");

    const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

    useEffect(() => {
        const item = itemRefs.current[currentIndex];
        item?.focus({ preventScroll: true });
        item?.scrollIntoView?.({ block: "nearest" });
        // On open only: later focus follows the user
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key === "Escape") {
            e.preventDefault();
            // Escape would also clear the card selection
            e.stopPropagation();
            onClose(true);
            return;
        }
        if (e.key === "Tab") {
            onClose(false);
            return;
        }
        const focused = itemRefs.current.findIndex((el) => el === document.activeElement);
        const next = moveFocusIndex(focused === -1 ? currentIndex : focused, e.key, entries.length);
        if (next !== null) {
            e.preventDefault();
            const item = itemRefs.current[next];
            item?.focus({ preventScroll: true });
            item?.scrollIntoView?.({ block: "nearest" });
        }
    };

    return (
        <div
            id={id}
            role="menu"
            aria-label="History"
            aria-busy={isBusy}
            onKeyDown={handleKeyDown}
            className="absolute bottom-full left-0 mb-2 w-72 max-w-[calc(100vw-2rem)] bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg shadow-xl flex flex-col"
        >
            <div className="px-3 pt-2.5 pb-2 border-b border-gray-200 dark:border-gray-700">
                <p className="text-sm font-semibold text-gray-900 dark:text-white">History</p>
                <p className="text-xs text-gray-500 dark:text-gray-400">Pick a step to go back to it.</p>
            </div>
            <div className="p-1 overflow-y-auto max-h-[min(20rem,calc(100dvh-12rem))]">
                {entries.map((entry, index) => {
                    const Icon = entry.type ? ACTION_ICONS[entry.type] : Flag;
                    const isCurrent = entry.status === "current";
                    return (
                        <button
                            key={entry.key}
                            ref={(el) => { itemRefs.current[index] = el; }}
                            type="button"
                            role="menuitemradio"
                            aria-checked={isCurrent}
                            tabIndex={-1}
                            title={entry.label}
                            // Not disabled while busy: a disabled button would drop keyboard focus
                            onClick={() => { if (!isCurrent && !isBusy) void goTo(entry.position); }}
                            className={`${ROW_BASE} ${ROW_STATUS[entry.status]}`}
                        >
                            <Icon className="size-4 shrink-0 opacity-70" aria-hidden />
                            <span className="truncate flex-1">{entry.label}</span>
                            {entry.status === "undone" && <span className="sr-only">(undone)</span>}
                            {isCurrent && <Check className="size-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden />}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
