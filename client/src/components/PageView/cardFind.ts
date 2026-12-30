export interface FindableCard {
    uuid: string;
    name: string;
    /** Name of a custom back face, searched as well */
    backName?: string;
}

/** Lower case, without accents and punctuation: "lim dul" finds "Lim-Dûl", "urzas" finds "Urza's". */
export function normalizeForFind(text: string): string {
    return text
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/['’`"]/g, "")
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
}

/** Indices of the cards whose name contains the query, in page order. */
export function findMatches(cards: readonly FindableCard[], query: string): number[] {
    const needle = normalizeForFind(query);
    if (!needle) return [];
    const result: number[] = [];
    cards.forEach((card, index) => {
        if (
            normalizeForFind(card.name).includes(needle) ||
            (card.backName !== undefined && normalizeForFind(card.backName).includes(needle))
        ) {
            result.push(index);
        }
    });
    return result;
}

/**
 * The match to show after the query changes: the first at or after the card shown before, else the first of all,
 * so that the view stays steady while the user types. Returns -1 when nothing matches.
 */
export function resolveActiveMatch(matches: readonly number[], anchorCardIndex: number | null): number {
    if (matches.length === 0) return -1;
    if (anchorCardIndex === null) return 0;
    const next = matches.findIndex((cardIndex) => cardIndex >= anchorCardIndex);
    return next === -1 ? 0 : next;
}

/** Next or previous match, wrapping around at both ends. */
export function stepMatch(active: number, total: number, direction: 1 | -1): number {
    if (total <= 0) return -1;
    if (active < 0) return direction === 1 ? 0 : total - 1;
    return (active + direction + total) % total;
}

interface Box { top: number; left: number; width: number; height: number }
interface Viewport { scrollTop: number; scrollLeft: number; clientWidth: number; clientHeight: number }

/**
 * The scroll position that shows a card, centred on each axis where it is not fully visible.
 * Returns null when it already is, with `margin` to spare and clear of the controls along the bottom.
 */
export function computeRevealScroll(
    card: Box,
    view: Viewport,
    { margin = 16, bottomInset = 0 }: { margin?: number; bottomInset?: number } = {},
): { top: number; left: number } | null {
    const fitsY = card.top >= view.scrollTop + margin &&
        card.top + card.height <= view.scrollTop + view.clientHeight - Math.max(margin, bottomInset);
    const fitsX = card.left >= view.scrollLeft + margin && card.left + card.width <= view.scrollLeft + view.clientWidth - margin;
    if (fitsY && fitsX) return null;
    return {
        top: fitsY ? view.scrollTop : Math.max(0, Math.round(card.top - (view.clientHeight - card.height) / 2)),
        left: fitsX ? view.scrollLeft : Math.max(0, Math.round(card.left - (view.clientWidth - card.width) / 2)),
    };
}

export function matchCountLabel(active: number, total: number): string {
    if (total === 0) return "No matches";
    return `${Math.max(active, 0) + 1} of ${total}`;
}
