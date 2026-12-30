/** Keyboard focus in modal windows: kept inside, and restored when the focused element is removed. */

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]';

/** Controls of a window that are rendered outside it (the arrows at its sides) */
const PART = "[data-window-part]";

/** Whether Tab stops at the element. Without checkVisibility, every element counts as visible. */
const isStop = (element: HTMLElement) => element.tabIndex >= 0 && (element.checkVisibility?.({ visibilityProperty: true }) ?? true);

/** The top window and the popups it has opened, which come after it in the body. */
function layersFrom(element: HTMLElement): HTMLElement[] {
    let layer = element;
    while (layer.parentElement && layer.parentElement !== document.body) layer = layer.parentElement;
    const layers = [element];
    for (let next = layer.nextElementSibling; next; next = next.nextElementSibling) {
        if (!next.matches("[data-window]") && !next.querySelector("[data-window]")) layers.push(next as HTMLElement);
    }
    return layers;
}

/** Wraps Tab from the window's last stop to its first, and back. Between the two, the browser's own order applies. */
export function keepTabInside(window: HTMLElement, event: KeyboardEvent): void {
    if (event.key !== "Tab" || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const layers = layersFrom(window);
    const own = layers.flatMap((layer) => Array.from(layer.querySelectorAll<HTMLElement>(FOCUSABLE))).filter(isStop);
    const parts = Array.from(document.querySelectorAll<HTMLElement>(PART)).filter((part) => isStop(part) && !layers.some((layer) => layer.contains(part)));
    const stops = [...own, ...parts];
    if (stops.length === 0) {
        event.preventDefault();
        window.focus({ preventScroll: true });
        return;
    }
    const active = document.activeElement as HTMLElement | null;
    const at = active ? stops.indexOf(active) : -1;
    // Focus is on an element the browser made focusable, such as a scrollable list
    if (at < 0 && active && active !== window && layers.some((layer) => layer.contains(active))) return;

    const to = at < 0 ? (event.shiftKey ? stops.length - 1 : 0) : (at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length;
    const natural = at >= 0 && at < own.length && to < own.length && to - at === (event.shiftKey ? -1 : 1);
    if (natural) return;
    event.preventDefault();
    stops[to].focus();
}

/**
 * Focuses the window itself when the focused element is removed from the page; a new grid of tiles
 * can then take the focus (tileToTakeOver). Returns the function that stops it.
 */
export function catchLostFocus(window: HTMLElement, isOnTop: () => boolean): () => void {
    const observer = new MutationObserver(() => {
        const active = document.activeElement;
        if ((!active || active === document.body) && window.isConnected && isOnTop()) window.focus({ preventScroll: true });
    });
    observer.observe(window, { childList: true, subtree: true });
    // Popups and dialogs over the window are children of the body
    observer.observe(document.body, { childList: true });
    return () => observer.disconnect();
}

/** The last focused tile, and its index in its grid */
let lastTile: { element: HTMLElement; index: number } | null = null;

/** Call it when a tile of a grid gets the focus. */
export function noteTile(element: HTMLElement, index: number): void {
    lastTile = { element, index };
}

/** Call it when a window opens: a tile focused before is not in its grids. */
export function forgetTile(): void {
    lastTile = null;
}

if (typeof document !== "undefined") {
    document.addEventListener("focusin", (event) => {
        const target = event.target as HTMLElement;
        // Focus on the window itself keeps the tile: catchLostFocus puts it there
        if (!target.closest("[data-tile]") && !target.matches("[data-window]")) lastTile = null;
    }, true);
}

/**
 * The tile to focus after the focused one was removed: the selected one, else the one at the same
 * index, else the last. Undefined when something else has the focus, or no tile had it.
 */
export function tileToTakeOver(grid: HTMLElement, tiles: readonly HTMLElement[]): HTMLElement | undefined {
    if (!lastTile || lastTile.element.isConnected || tiles.length === 0) return undefined;
    const active = document.activeElement;
    const nowhere = !active || active === document.body || (active.matches("[data-window]") && active.contains(grid));
    if (!nowhere) return undefined;
    return tiles.find((tile) => tile.getAttribute("aria-pressed") === "true") ?? tiles[Math.min(lastTile.index, tiles.length - 1)];
}
