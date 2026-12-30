import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { useCardEditorModalStore } from "@/store/cardEditorModal";
import { useCardFindStore } from "@/store/cardFind";
import { usePageViewSettings } from "@/hooks/usePageViewSettings";
import { FLOATING_SECOND_ROW_BOTTOM_PX } from "./PageComponents/selectionBarLayout";
import {
    isEditableTarget,
    isFindShortcut,
    isMacPlatform,
    isPageViewCovered,
} from "@/helpers/interactionGuards";
import {
    findMatches,
    matchCountLabel,
    resolveActiveMatch,
    stepMatch,
    type FindableCard,
} from "./cardFind";

interface CardFindBarProps {
    /** In page order */
    cards: readonly FindableCard[];
    /** Scrolls the card into view and highlights it */
    onReveal: (uuid: string) => void;
    mobile?: boolean;
    /** False while the page view is a hidden mobile tab */
    active?: boolean;
}

const ICON_BUTTON =
    "no-active-translate p-2 rounded-md text-gray-500 dark:text-gray-400 enabled:hover:bg-gray-100 enabled:hover:text-gray-900 " +
    "dark:enabled:hover:bg-gray-700 dark:enabled:hover:text-white disabled:opacity-40 disabled:cursor-not-allowed " +
    "focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 [&:enabled:active>svg]:translate-y-[1px]";


/**
 * Finds a card by name (Ctrl+F). On mobile the bar opens at the top of the pages,
 * where the on-screen keyboard cannot cover it.
 */
export function CardFindBar({ cards, onReveal, mobile, active = true }: CardFindBarProps) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [activeUuid, setActiveUuid] = useState<string | null>(null);
    const isCardEditorOpen = useCardEditorModalStore((s) => s.open);
    const { settingsPanelWidth, isSettingsPanelCollapsed, uploadPanelWidth, isUploadPanelCollapsed } = usePageViewSettings();

    const inputRef = useRef<HTMLInputElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    // null: the search button
    const returnFocusRef = useRef<HTMLElement | null>(null);
    const restoreFocusRef = useRef(false);

    const matches = useMemo(() => findMatches(cards, query), [cards, query]);
    const activeMatch = activeUuid === null ? -1 : matches.findIndex((i) => cards[i]?.uuid === activeUuid);
    const hasCards = cards.length > 0;

    const reveal = useCallback((matchIndex: number, list: readonly number[]) => {
        const card = matchIndex >= 0 ? cards[list[matchIndex]] : undefined;
        setActiveUuid(card?.uuid ?? null);
        if (card) onReveal(card.uuid);
        else useCardFindStore.getState().clearFlash();
    }, [cards, onReveal]);

    const openBar = useCallback(() => {
        const focused = document.activeElement;
        returnFocusRef.current = focused instanceof HTMLElement && focused !== document.body ? focused : null;
        setOpen(true);
        // For a bar that is already open
        inputRef.current?.focus();
        inputRef.current?.select();
    }, []);

    const closeBar = useCallback(() => {
        restoreFocusRef.current = true;
        setOpen(false);
        useCardFindStore.getState().clearFlash();
    }, []);

    useEffect(() => {
        if (open) {
            inputRef.current?.focus();
            inputRef.current?.select();
            return;
        }
        if (!restoreFocusRef.current) return;
        restoreFocusRef.current = false;
        const target = returnFocusRef.current;
        if (target && target.isConnected) target.focus();
        else triggerRef.current?.focus();
    }, [open]);

    // Ctrl+F is left to the browser when the page view is hidden or covered, when another
    // text field has focus, and when it is pressed again inside this bar
    useEffect(() => {
        if (!active || !hasCards) return;
        const isMac = isMacPlatform();
        const onKeyDown = (e: KeyboardEvent) => {
            if (!isFindShortcut(e, isMac)) return;
            if (inputRef.current && document.activeElement === inputRef.current) return;
            if (isEditableTarget(e.target) || isPageViewCovered()) return;
            e.preventDefault();
            openBar();
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [active, hasCards, openBar]);

    const handleQueryChange = (value: string) => {
        setQuery(value);
        const next = findMatches(cards, value);
        const kept = activeUuid === null ? -1 : next.findIndex((i) => cards[i]?.uuid === activeUuid);
        // The card shown still matches: no need to scroll
        if (kept !== -1) return;
        // The last card found stays as the anchor for the next query
        if (next.length === 0) {
            useCardFindStore.getState().clearFlash();
            return;
        }
        const anchor = activeUuid === null ? -1 : cards.findIndex((c) => c.uuid === activeUuid);
        reveal(resolveActiveMatch(next, anchor === -1 ? null : anchor), next);
    };

    const step = (direction: 1 | -1) => {
        if (matches.length === 0) return;
        reveal(stepMatch(activeMatch, matches.length, direction), matches);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key === "Escape") {
            e.preventDefault();
            // Escape would also clear the card selection
            e.stopPropagation();
            closeBar();
        } else if (e.key === "Enter" && e.target === inputRef.current) {
            e.preventDefault();
            step(e.shiftKey ? -1 : 1);
        }
    };

    if (!hasCards || isCardEditorOpen) return null;

    const mod = isMacPlatform() ? "Cmd" : "Ctrl";
    // Right-aligned with the zoom control, which follows the settings panel
    const rightPanel = isSettingsPanelCollapsed ? 60 : settingsPanelWidth;
    const leftPanel = isUploadPanelCollapsed ? 60 : uploadPanelWidth;
    const desktopStyle = mobile ? undefined : {
        right: rightPanel + 20,
        bottom: FLOATING_SECOND_ROW_BOTTOM_PX,
        maxWidth: `calc(100vw - ${leftPanel + rightPanel + 40}px)`,
    };

    if (!open) {
        return (
            <button
                ref={triggerRef}
                type="button"
                onClick={openBar}
                style={desktopStyle}
                className={`fixed z-40 ${mobile ? "right-4 bottom-[134px] landscape:bottom-[70px]" : ""} p-3 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg shadow-lg text-gray-600 dark:text-gray-400 hover:bg-gray-50 hover:text-gray-900 dark:hover:bg-gray-700 dark:hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500`}
                aria-label="Find a card"
                aria-keyshortcuts={mod === "Cmd" ? "Meta+F" : "Control+F"}
                title={`Find a card (${mod}+F)`}
            >
                <Search className="size-5" />
            </button>
        );
    }

    const showCount = query.trim().length > 0;
    const noMatches = matches.length === 0;

    return (
        <div
            role="search"
            aria-label="Find a card"
            onKeyDown={handleKeyDown}
            style={desktopStyle}
            className={`${mobile ? "absolute z-40 top-3 left-3 right-3" : "fixed z-40 w-80"} flex items-center gap-0.5 p-1 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg shadow-lg focus-within:border-blue-500 dark:focus-within:border-blue-500`}
        >
            <Search className="size-4 ml-2 shrink-0 text-gray-400 dark:text-gray-500" aria-hidden />
            <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => handleQueryChange(e.target.value)}
                placeholder="Find a card"
                aria-label="Card name"
                autoComplete="off"
                spellCheck={false}
                enterKeyHint="search"
                className="flex-1 min-w-0 h-9 px-2 bg-transparent border-0 shadow-none text-sm text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:outline-none focus:ring-0"
            />
            <span
                aria-live="polite"
                className="shrink-0 px-1.5 text-xs tabular-nums whitespace-nowrap text-gray-500 dark:text-gray-400"
            >
                {showCount ? matchCountLabel(activeMatch, matches.length) : ""}
            </span>
            <span className="w-px h-5 mx-0.5 shrink-0 bg-gray-200 dark:bg-gray-700" aria-hidden />
            <button
                type="button"
                onClick={() => step(-1)}
                disabled={noMatches}
                className={ICON_BUTTON}
                aria-label="Previous match"
                title="Previous match (Shift+Enter)"
            >
                <ChevronUp className="size-4" />
            </button>
            <button
                type="button"
                onClick={() => step(1)}
                disabled={noMatches}
                className={ICON_BUTTON}
                aria-label="Next match"
                title="Next match (Enter)"
            >
                <ChevronDown className="size-4" />
            </button>
            <button
                type="button"
                onClick={closeBar}
                className={ICON_BUTTON}
                aria-label="Close find"
                title="Close (Esc)"
            >
                <X className="size-4" />
            </button>
        </div>
    );
}
