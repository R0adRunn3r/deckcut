/**
 * Keyboard navigation for a grid of tiles: the grid is one Tab stop, arrow keys, Home and End move
 * between tiles, and Enter or Space clicks.
 *
 * A tile has `data-tile` and `tabIndex={-1}`. Controls inside it (`data-tile-control`, also
 * `tabIndex={-1}`) are Tab stops only while their tile is the current one.
 * When the focused tile is removed with its list, the list that replaces it takes the focus (helpers/windowFocus.ts).
 */
import { useCallback, useEffect, type FocusEvent, type KeyboardEvent, type RefObject } from "react";
import { noteTile, tileToTakeOver } from "@/helpers/windowFocus";

const TILE = "[data-tile]";

/** Focus style of tiles and their controls */
export const tileFocusClass = "focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-500 dark:focus-visible:outline-blue-400";

function tilesOf(grid: HTMLElement): HTMLElement[] {
    return Array.from(grid.querySelectorAll<HTMLElement>(TILE));
}

/** Makes one tile, with its controls, the grid's Tab stop. */
function makeStop(grid: HTMLElement, stop: HTMLElement | undefined): void {
    for (const tile of tilesOf(grid)) {
        const index = tile === stop ? 0 : -1;
        if (tile.tabIndex !== index) tile.tabIndex = index;
        for (const control of Array.from(tile.querySelectorAll<HTMLElement>("[data-tile-control]"))) {
            if (control.tabIndex !== index) control.tabIndex = index;
        }
    }
}

export function useRovingTiles(grid: RefObject<HTMLElement | null>) {
    // After every render: filtering can remove the tile that was the Tab stop
    useEffect(() => {
        const element = grid.current;
        if (!element) return;
        const tiles = tilesOf(element);
        makeStop(element, tiles.find((tile) => tile.tabIndex === 0) ?? tiles.find((tile) => tile.getAttribute("aria-pressed") === "true") ?? tiles[0]);
        tileToTakeOver(element, tiles)?.focus();
    });

    const onFocus = useCallback((event: FocusEvent) => {
        const tile = (event.target as HTMLElement).closest<HTMLElement>(TILE);
        if (!tile || !grid.current) return;
        makeStop(grid.current, tile);
        noteTile(tile, tilesOf(grid.current).indexOf(tile));
    }, [grid]);

    const onKeyDown = useCallback((event: KeyboardEvent) => {
        const tile = event.target as HTMLElement;
        // Keys pressed in a control inside a tile are not the grid's
        if (!grid.current || !tile.matches(TILE) || event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            tile.click();
            return;
        }
        const tiles = tilesOf(grid.current);
        const at = tiles.indexOf(tile);
        const columns = Math.max(1, tiles.filter((other) => other.offsetTop === tiles[0].offsetTop).length);
        const to = {
            ArrowRight: at + 1, ArrowLeft: at - 1, ArrowDown: at + columns, ArrowUp: at - columns, Home: 0, End: tiles.length - 1,
        }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        // ArrowDown from the last full row into a shorter one goes to the last tile
        const next = tiles[event.key === "ArrowDown" && to >= tiles.length && Math.floor(at / columns) < Math.floor((tiles.length - 1) / columns) ? tiles.length - 1 : to];
        next?.focus();
        next?.scrollIntoView?.({ block: "nearest" });
    }, [grid]);

    return { onFocus, onKeyDown };
}
