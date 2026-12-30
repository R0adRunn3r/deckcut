import { useEffect, useRef, useState } from "react";
import { X, Check, Copy, AlertTriangle, Info } from "lucide-react";
import { useToastStore, type Toast } from "@/store/toast";
import { useSettingsStore } from "@/store/settings";
import { useCardListState } from "@/components/Games/useCanFetch";
import { cardListStrings } from "@/components/Games/strings";
import type { GameId } from "@/games/types";

const COPIED_FEEDBACK_MS = 1500;

function selectText(element: HTMLElement | null): void {
    if (!element) return;
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);
}

function CopyButton({ text, messageRef }: { text: string; messageRef: React.RefObject<HTMLSpanElement | null> }) {
    const [copied, setCopied] = useState(false);
    const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => () => {
        if (resetTimer.current) clearTimeout(resetTimer.current);
    }, []);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            if (resetTimer.current) clearTimeout(resetTimer.current);
            resetTimer.current = setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
        } catch {
            // No clipboard access (permissions, insecure context): select the text for Ctrl+C
            selectText(messageRef.current);
        }
    };

    return (
        <button
            type="button"
            onClick={copy}
            className="no-active-translate p-0.5 hover:bg-red-500 rounded transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            aria-label={copied ? "Copied" : "Copy message"}
            title={copied ? "Copied" : "Copy message"}
        >
            {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
        </button>
    );
}

interface ToastItemProps {
    toast: Toast;
    /** Shown after the message; its changes are not announced by screen readers */
    progress?: string;
    onDismiss: () => void;
}

function ToastItem({ toast, progress, onDismiss }: ToastItemProps) {
    const holdToast = useToastStore((state) => state.holdToast);
    const releaseToast = useToastStore((state) => state.releaseToast);
    const messageRef = useRef<HTMLSpanElement>(null);

    const isSuccess = toast.type === "success";
    const isCopy = toast.type === "copy";
    const isError = toast.type === "error";
    const isGreen = isSuccess || isCopy;

    let bgClass = "bg-gray-700";
    if (isGreen) bgClass = "bg-green-600";
    if (isError) bgClass = "bg-red-600";

    const animClass = isGreen && !toast.dismissible ? "animate-fade-in-out" : "animate-fade-in";

    // Stays open while hovered or focused, so it can be read and copied
    const holdProps = isError || toast.dismissible
        ? {
            onMouseEnter: () => holdToast(toast.id),
            onMouseLeave: () => releaseToast(toast.id),
            onFocus: () => holdToast(toast.id),
            onBlur: (e: React.FocusEvent<HTMLDivElement>) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) releaseToast(toast.id);
            },
        }
        : {};

    return (
        <div
            role={isError ? "alert" : "status"}
            className={`${bgClass} ${animClass} text-white px-4 py-2 rounded-lg shadow-xl shadow-black/30 ring-1 ring-black/10 text-sm flex items-start gap-3 max-w-md min-w-0 pointer-events-auto`}
            {...holdProps}
        >
            {isSuccess ? (
                <Check className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            ) : isCopy ? (
                <Copy className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            ) : toast.type === "info" ? (
                <Info className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            ) : isError ? (
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
                <div className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <span
                ref={messageRef}
                className={`select-text min-w-0 wrap-break-word ${isError || toast.dismissible ? 'max-h-60 overflow-y-auto' : ''} ${isError ? 'cursor-text selection:bg-white selection:text-red-700' : ''}`}
            >
                {toast.message}
                {progress && <span aria-live="off" className="tabular-nums"> {progress}</span>}
            </span>
            {(isError || toast.dismissible) && (
                <div className="flex items-center gap-1 shrink-0 -mr-1">
                    {isError && <CopyButton text={toast.message} messageRef={messageRef} />}
                    {toast.dismissible && (
                        <button
                            type="button"
                            onClick={onDismiss}
                            className={`no-active-translate p-0.5 ${isError ? 'hover:bg-red-500' : 'hover:bg-white/20'} rounded transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70`}
                            aria-label="Dismiss"
                        >
                            <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}

/**
 * Shown while cards wait for a game's card list to load. Repeats the status line under "Add Cards",
 * which is out of view on a phone by then.
 */
function CardListToast({ game }: { game: GameId }) {
    const state = useCardListState(game);
    const wanted = useSettingsStore((s) => s.showProcessingToasts);
    const [closed, setClosed] = useState(false);
    if (state?.phase !== "loading" || !wanted || closed) return null;
    return (
        <ToastItem
            toast={{ id: `card-list-${game}`, type: "processing", message: cardListStrings.loading, dismissible: true }}
            progress={state.percent === undefined ? undefined : cardListStrings.percent(state.percent)}
            onDismiss={() => setClosed(true)}
        />
    );
}

export function ToastContainer() {
    const toasts = useToastStore((state) => state.toasts);
    const asking = useToastStore((state) => state.asking);
    const removeToast = useToastStore((state) => state.removeToast);

    if (toasts.length === 0 && asking.length === 0) return null;

    return (
        // Full width, so long messages have room, but transparent to clicks; on a phone, above the row of tabs
        <div className="absolute bottom-6 inset-x-4 max-md:fixed max-md:bottom-20 flex flex-col items-center gap-2 z-200000 pointer-events-none">
            {toasts.map((toast) => (
                <ToastItem key={toast.id} toast={toast} onDismiss={() => removeToast(toast.id)} />
            ))}
            {[...new Set(asking)].map((game) => <CardListToast key={game} game={game} />)}
        </div>
    );
}
