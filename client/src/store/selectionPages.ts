/** Page-level selection. A page is the list of card uuids on one sheet, in display order. */

/** -1 when no page holds the card */
export function pageOfCard(pages: readonly (readonly string[])[], uuid: string): number {
    return pages.findIndex((page) => page.includes(uuid));
}

/** Indices, in page order */
export function pagesWithSelection(pages: readonly (readonly string[])[], selected: ReadonlySet<string>): number[] {
    const result: number[] = [];
    pages.forEach((page, index) => {
        if (page.some((uuid) => selected.has(uuid))) result.push(index);
    });
    return result;
}

export function uuidsOnPages(pages: readonly (readonly string[])[], indices: readonly number[]): string[] {
    return indices.flatMap((index) => pages[index] ?? []);
}

/** What "Select page" would add: the unselected cards on every page that holds a selected card. `pageCount` counts those pages. */
export function pageSelectionExpansion(
    pages: readonly (readonly string[])[],
    selected: ReadonlySet<string>,
): { pageCount: number; uuids: string[] } {
    const touched = pagesWithSelection(pages, selected);
    const uuids = uuidsOnPages(pages, touched).filter((uuid) => !selected.has(uuid));
    return { pageCount: touched.length, uuids };
}
