// The bar is about 420 px wide with labels and 220 px with icons only, plus about 165 px on each side
// for the Undo controls (136 px, 20 px from the panel) and a gap.

/** Below this width between the side panels, the selection bar shows icons only */
export const SELECTION_BAR_COMPACT_BELOW = 780;
/** Below this width, the bar sits above the Undo controls instead of between them and the zoom control */
export const SELECTION_BAR_RAISE_BELOW = 580;
/** Bottom offset of the find button and the raised selection bar: 24 px offset, 66 px zoom control, 8 px gap */
export const FLOATING_SECOND_ROW_BOTTOM_PX = 24 + 66 + 8;

/** Desktop only: keeps the selection bar off the Undo controls on the left and the zoom control on the right. */
export function selectionBarLayout(centerWidth: number): { compact: boolean; raised: boolean } {
    return {
        compact: centerWidth < SELECTION_BAR_COMPACT_BELOW,
        raised: centerWidth < SELECTION_BAR_RAISE_BELOW,
    };
}
