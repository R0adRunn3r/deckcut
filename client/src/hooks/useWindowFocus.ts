/**
 * Focus handling for modal windows: focus moves in on open, Tab stays inside, and focus returns on close.
 * Escape closes only the topmost window. The window's element needs `data-window` and `tabIndex={-1}`.
 */
import { useEffect, useRef, type RefObject } from "react";
import { catchLostFocus, forgetTile, keepTabInside } from "@/helpers/windowFocus";

interface OpenWindow {
    element: HTMLElement;
    onEscape: () => void;
}

/** Topmost last */
const openWindows: OpenWindow[] = [];
const onTop = () => openWindows[openWindows.length - 1] as OpenWindow | undefined;

function onKeyDown(event: KeyboardEvent): void {
    const top = onTop();
    if (!top) return;
    if (event.key === "Escape") {
        event.preventDefault();
        top.onEscape();
    } else {
        keepTabInside(top.element, event);
    }
}

/** The element focused before the current one, for when an autofocused field takes the focus before the effect runs */
let leftLast: HTMLElement | null = null;
if (typeof document !== "undefined") {
    document.addEventListener("focusout", (event) => { leftLast = event.target as HTMLElement | null; }, true);
}

export interface WindowFocusOptions {
    onEscape: () => void;
    /** Where focus goes on close; when absent or null, the element that had it on open */
    returnFocusTo?: () => HTMLElement | null;
}

export function useWindowFocus(window_: RefObject<HTMLElement | null>, isOpen: boolean, { onEscape, returnFocusTo }: WindowFocusOptions): void {
    const latest = useRef({ onEscape, returnFocusTo });
    useEffect(() => {
        latest.current = { onEscape, returnFocusTo };
    });

    useEffect(() => {
        const element = window_.current;
        if (!isOpen || !element) return;
        const me: OpenWindow = { element, onEscape: () => latest.current.onEscape() };
        if (openWindows.length === 0) window.addEventListener("keydown", onKeyDown);
        openWindows.push(me);
        forgetTile();
        // An autofocused field keeps the focus, in this window or in one opening over it at the same moment
        const holder = document.activeElement?.closest("[data-window]");
        const taken = !!holder && (holder === element || !openWindows.some((open) => open.element === holder));
        const before = taken ? leftLast : document.activeElement as HTMLElement | null;
        if (!taken) element.focus({ preventScroll: true });
        const stopCatching = catchLostFocus(element, () => onTop() === me);
        return () => {
            stopCatching();
            openWindows.splice(openWindows.indexOf(me), 1);
            if (openWindows.length === 0) window.removeEventListener("keydown", onKeyDown);
            // Something else may have taken the focus already
            if (document.activeElement && document.activeElement !== document.body) return;
            let back = latest.current.returnFocusTo?.() ?? before;
            // Never return focus behind a window that is still open
            const below = onTop()?.element;
            if (below && !below.contains(back)) back = below;
            if (back?.isConnected) back.focus({ preventScroll: true });
        };
    }, [window_, isOpen]);
}
