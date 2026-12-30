/** Marks the root element of the page view, for isPageViewCovered. */
export const PAGE_VIEW_ROOT_ATTR = "data-page-view-root";

const NON_TEXT_INPUT_TYPES = new Set([
    "button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit",
]);

/** True when the target accepts typed text, so page shortcuts must ignore the event. */
export function isEditableTarget(target: EventTarget | null): boolean {
    if (!target || typeof (target as Element).closest !== "function") return false;
    const el = target as HTMLElement;
    const tag = el.tagName;
    if (tag === "TEXTAREA" || tag === "SELECT") return true;
    if (tag === "INPUT") return !NON_TEXT_INPUT_TYPES.has(((el as HTMLInputElement).type || "text").toLowerCase());
    if (el.isContentEditable) return true;
    return el.closest('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]') !== null;
}

type ShortcutKeyEvent = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

/** Ctrl+F, or Cmd+F on macOS, with no other modifier. */
export function isFindShortcut(e: ShortcutKeyEvent, isMac: boolean): boolean {
    const modifier = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    return modifier && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f";
}

export function isMacPlatform(): boolean {
    return typeof navigator !== "undefined" && navigator.platform.toUpperCase().includes("MAC");
}

/** True when the page view is hidden or its centre is covered (dialog, loading overlay, another mobile tab). */
export function isPageViewCovered(doc: Document = document): boolean {
    const root = doc.querySelector(`[${PAGE_VIEW_ROOT_ATTR}]`);
    if (!root) return true;
    const rect = root.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return true;
    // jsdom has no layout
    if (typeof doc.elementFromPoint !== "function") return false;
    const hit = doc.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return !hit || !root.contains(hit);
}
