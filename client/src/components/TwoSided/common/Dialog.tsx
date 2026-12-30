import { useEffect, useRef, type ReactNode, type RefObject, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";

const stop = (e: SyntheticEvent) => e.stopPropagation();

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(root: HTMLElement): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null || el === document.activeElement);
}

/** Modal dialog: traps focus, restores it on close, and makes the page behind inert. */
export function Dialog({ open, onClose, labelledBy, describedBy, role = "dialog", initialFocus, widthClass = "max-w-[720px]", fullOnPhone = false, children }: {
    open: boolean;
    onClose: () => void;
    labelledBy: string;
    describedBy?: string;
    role?: "dialog" | "alertdialog";
    initialFocus?: RefObject<HTMLElement | null>;
    widthClass?: string;
    /** Fills the screen below 640 px */
    fullOnPhone?: boolean;
    children: ReactNode;
}) {
    const panelRef = useRef<HTMLDivElement>(null);
    const onCloseRef = useRef(onClose);
    useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

    useEffect(() => {
        if (!open) return;
        const returnTo = document.activeElement as HTMLElement | null;
        const root = document.getElementById("root");
        const wasInert = root?.hasAttribute("inert") ?? false;
        if (root && !wasInert) root.setAttribute("inert", "");
        const panel = panelRef.current;
        const first = initialFocus?.current ?? (panel ? focusables(panel)[0] : null);
        (first ?? panel)?.focus();

        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.preventDefault();
                onCloseRef.current();
                return;
            }
            if (e.key !== "Tab" || !panelRef.current) return;
            const list = focusables(panelRef.current);
            if (list.length === 0) { e.preventDefault(); return; }
            const i = list.indexOf(document.activeElement as HTMLElement);
            if (e.shiftKey && (i <= 0)) { e.preventDefault(); list[list.length - 1].focus(); }
            else if (!e.shiftKey && i === list.length - 1) { e.preventDefault(); list[0].focus(); }
        };
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("keydown", onKey);
            if (root && !wasInert) root.removeAttribute("inert");
            if (returnTo && document.contains(returnTo)) returnTo.focus();
        };
    }, [open, initialFocus]);

    if (!open) return null;
    return createPortal(
        <div
            className={`fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-4 dark:bg-gray-950/70 ${fullOnPhone ? "max-sm:p-0" : ""}`}
            onMouseDown={(e) => { stop(e); if (e.target === e.currentTarget) onClose(); }}
            // React bubbles events through portals: without this, gestures here reach the settings column's pull-to-refresh
            onPointerDown={stop}
            onPointerMove={stop}
            onPointerUp={stop}
            onTouchStart={stop}
            onTouchMove={stop}
            onTouchEnd={stop}
        >
            <div
                ref={panelRef}
                role={role}
                aria-modal="true"
                aria-labelledby={labelledBy}
                aria-describedby={describedBy}
                tabIndex={-1}
                className={`flex max-h-full w-full ${widthClass} flex-col overflow-hidden rounded-xl bg-white text-gray-900 shadow-xl outline-none dark:bg-gray-700 dark:text-white ${fullOnPhone ? "max-sm:h-full max-sm:max-w-none max-sm:rounded-none max-sm:shadow-none" : ""}`}
            >
                {children}
            </div>
        </div>,
        document.body,
    );
}
