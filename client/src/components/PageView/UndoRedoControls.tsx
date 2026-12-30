import { useUndoRedoStore } from "@/store/undoRedo";
import { Undo2, Redo2, History } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useOnClickOutside } from "@/hooks/useOnClickOutside";
import { HistoryMenu } from "./HistoryMenu";

const isMacPlatform = () => typeof navigator !== "undefined" && navigator.platform.toUpperCase().includes("MAC");

// The buttons share a surface, so only the icon moves when pressed
const SEGMENT_CLASS =
    "no-active-translate p-3 text-gray-600 dark:text-gray-400 enabled:hover:bg-gray-100 enabled:hover:text-gray-900 " +
    "dark:enabled:hover:bg-gray-700 dark:enabled:hover:text-white disabled:opacity-40 disabled:cursor-not-allowed " +
    "focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 " +
    "[&:enabled:active>svg]:translate-y-[2px] [&>svg]:transition-transform [&>svg]:duration-75";

export function UndoRedoControls() {
    const undoCount = useUndoRedoStore((state) => state.undoStack.length);
    const redoCount = useUndoRedoStore((state) => state.redoStack.length);
    // Pending steps (a size still being typed) count too: Undo records them first
    const canUndo = useUndoRedoStore((state) => state.undoStack.length + (state.pendingSteps ?? 0) > 0);
    const undo = useUndoRedoStore((state) => state.undo);
    const redo = useUndoRedoStore((state) => state.redo);

    // Pressed from the keyboard
    const [undoPressed, setUndoPressed] = useState(false);
    const [redoPressed, setRedoPressed] = useState(false);

    const [historyOpen, setHistoryOpen] = useState(false);
    const hasHistory = undoCount + redoCount > 0;
    const menuId = useId();
    const wrapperRef = useRef<HTMLDivElement>(null);
    const historyButtonRef = useRef<HTMLButtonElement>(null);

    const closeHistory = useCallback((restoreFocus: boolean) => {
        setHistoryOpen(false);
        if (restoreFocus) historyButtonRef.current?.focus();
    }, []);
    const closeOnOutsideClick = useCallback(() => setHistoryOpen(false), []);
    useOnClickOutside(wrapperRef, closeOnOutsideClick);

    useEffect(() => {
        const isMac = isMacPlatform();

        const handleKeyDown = (e: KeyboardEvent) => {
            const modifierActive = isMac ? e.metaKey : e.ctrlKey;
            if (modifierActive && e.key.toLowerCase() === "z") {
                if (e.shiftKey) {
                    setRedoPressed(true);
                } else {
                    setUndoPressed(true);
                }
            }
        };

        const handleKeyUp = (e: KeyboardEvent) => {
            if (e.key.toLowerCase() === "z") {
                setUndoPressed(false);
                setRedoPressed(false);
            }
            if (e.key === "Control" || e.key === "Meta") {
                setUndoPressed(false);
                setRedoPressed(false);
            }
        };

        document.addEventListener("keydown", handleKeyDown);
        document.addEventListener("keyup", handleKeyUp);

        return () => {
            document.removeEventListener("keydown", handleKeyDown);
            document.removeEventListener("keyup", handleKeyUp);
        };
    }, []);

    const mod = isMacPlatform() ? "Cmd" : "Ctrl";
    const pressedIcon = { transform: "translateY(2px)" };

    return (
        <div ref={wrapperRef} className="relative">
            {historyOpen && hasHistory && <HistoryMenu id={menuId} onClose={closeHistory} />}
            <div className="flex items-stretch bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg shadow-lg overflow-hidden divide-x divide-gray-200 dark:divide-gray-700">
                <button
                    type="button"
                    disabled={!canUndo}
                    onClick={() => void undo()}
                    className={SEGMENT_CLASS}
                    aria-label="Undo"
                    title={`Undo (${mod}+Z)`}
                >
                    <Undo2 className="size-5" style={undoPressed && canUndo ? pressedIcon : undefined} />
                </button>
                <button
                    type="button"
                    disabled={redoCount === 0}
                    onClick={() => void redo()}
                    className={SEGMENT_CLASS}
                    aria-label="Redo"
                    title={`Redo (${mod}+Shift+Z)`}
                >
                    <Redo2 className="size-5" style={redoPressed && redoCount > 0 ? pressedIcon : undefined} />
                </button>
                <button
                    ref={historyButtonRef}
                    type="button"
                    disabled={!hasHistory}
                    onClick={() => setHistoryOpen((open) => !open)}
                    className={`${SEGMENT_CLASS} ${historyOpen && hasHistory ? "bg-gray-100 dark:bg-gray-700 text-gray-900 dark:text-white" : ""}`}
                    aria-label="History"
                    aria-haspopup="menu"
                    aria-expanded={historyOpen && hasHistory}
                    aria-controls={historyOpen && hasHistory ? menuId : undefined}
                    title="History"
                >
                    <History className="size-5" />
                </button>
            </div>
        </div>
    );
}
