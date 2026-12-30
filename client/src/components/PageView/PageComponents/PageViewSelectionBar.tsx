import { CheckSquare, Grid3x3, XSquare } from "lucide-react";
import { useSelectionStore } from "@/store/selection";
import { pageSelectionExpansion } from "@/store/selectionPages";
import { usePageViewSettings } from "@/hooks/usePageViewSettings";
import { useEffect, useMemo, useState } from "react";
import { selectionBarLayout, FLOATING_SECOND_ROW_BOTTOM_PX } from "./selectionBarLayout";

interface PageViewSelectionBarProps {
    /** Card uuids of each page, in page order (front faces only) */
    pages: string[][];
    mobile?: boolean;
}

function useWindowWidth() {
    const [width, setWidth] = useState(() => (typeof window === "undefined" ? 1440 : window.innerWidth));
    useEffect(() => {
        const update = () => setWidth(window.innerWidth);
        window.addEventListener("resize", update);
        return () => window.removeEventListener("resize", update);
    }, []);
    return width;
}

const BUTTON_CLASS =
    "px-3 py-3 text-gray-600 dark:text-gray-400 enabled:hover:bg-gray-100 dark:enabled:hover:bg-gray-700 " +
    "transition-all duration-75 enabled:active:translate-y-[1px] flex items-center gap-2 " +
    "border-r border-gray-300 dark:border-gray-600 last:border-r-0 disabled:opacity-40 disabled:cursor-not-allowed " +
    "focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500";

export function PageViewSelectionBar({ pages, mobile }: PageViewSelectionBarProps) {
    const selectedCards = useSelectionStore((state) => state.selectedCards);
    const selectAll = useSelectionStore((state) => state.selectAll);
    const selectCards = useSelectionStore((state) => state.selectCards);
    const clearSelection = useSelectionStore((state) => state.clearSelection);
    const hasSelection = selectedCards.size > 0;

    const {
        settingsPanelWidth,
        isSettingsPanelCollapsed,
        uploadPanelWidth,
        isUploadPanelCollapsed,
    } = usePageViewSettings();
    const windowWidth = useWindowWidth();

    const allCardUuids = useMemo(() => pages.flat(), [pages]);
    const pageExpansion = useMemo(() => pageSelectionExpansion(pages, selectedCards), [pages, selectedCards]);

    if (!hasSelection || allCardUuids.length === 0) {
        return null;
    }

    const leftPanel = isUploadPanelCollapsed ? 60 : uploadPanelWidth;
    const rightPanel = isSettingsPanelCollapsed ? 60 : settingsPanelWidth;
    // Mobile: always icons only, so that the bar never reaches the Undo or zoom controls
    const { compact, raised } = mobile
        ? { compact: true, raised: false }
        : selectionBarLayout(windowWidth - leftPanel - rightPanel);
    const labelClass = compact ? "sr-only" : "text-sm";

    const selectPageLabel = pageExpansion.pageCount > 1 ? `Select ${pageExpansion.pageCount} Pages` : "Select Page";
    const selectPageTitle = pageExpansion.uuids.length === 0
        ? pageExpansion.pageCount > 1 ? "Every card on these pages is selected" : "Every card on this page is selected"
        : pageExpansion.pageCount > 1
            ? "Select every card on the pages of the selected cards"
            : "Select every card on this page";

    return (
        <div
            role="toolbar"
            aria-label="Selection"
            className={`fixed z-40 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg shadow-lg flex items-center overflow-hidden ${mobile ? 'bottom-34 left-1/2 -translate-x-1/2 landscape:bottom-4 landscape:left-[calc(50%+48px)]' : ''}`}
            style={mobile ? undefined : raised ? {
                // Above the Undo controls, level with the find button
                left: leftPanel + 20,
                bottom: FLOATING_SECOND_ROW_BOTTOM_PX,
            } : {
                // Centred between the side panels
                left: `calc(50% + ${(leftPanel - rightPanel) / 2}px)`,
                bottom: 24,
                transform: 'translateX(-50%)'
            }}>
            <span aria-live="polite" className="px-3 py-3 text-sm font-medium text-gray-600 dark:text-gray-400 whitespace-nowrap border-r border-gray-300 dark:border-gray-600">
                {selectedCards.size} selected
            </span>
            <button
                type="button"
                onClick={() => selectCards(pageExpansion.uuids)}
                disabled={pageExpansion.uuids.length === 0}
                className={BUTTON_CLASS}
                title={selectPageTitle}
            >
                <Grid3x3 className="size-4" aria-hidden />
                <span className={`${labelClass} whitespace-nowrap`}>{selectPageLabel}</span>
            </button>
            <button
                type="button"
                onClick={() => selectAll(allCardUuids)}
                className={BUTTON_CLASS}
                title="Select All"
            >
                <CheckSquare className="size-4" aria-hidden />
                <span className={`${labelClass} whitespace-nowrap`}>Select All</span>
            </button>
            <button
                type="button"
                onClick={clearSelection}
                className={BUTTON_CLASS}
                title="Deselect All"
            >
                <XSquare className="size-4" aria-hidden />
                <span className={`${labelClass} whitespace-nowrap`}>Deselect</span>
            </button>
        </div>
    );
}
