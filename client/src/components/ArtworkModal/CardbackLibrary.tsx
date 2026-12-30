import { useState, useEffect, useCallback, useMemo, useRef, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Search, X, ChevronDown, ChevronRight, Star } from "lucide-react";
import { TextInput } from "flowbite-react";
import { CardbackTile } from "./CardbackTile";
import { db } from "@/db";
import {
    KNOWN_BUILTIN_CARDBACKS,
    getAllCardbacks,
    invalidateCardbackUrl,
    ingestMpcCardback,
} from "@/helpers/cardbackLibrary";
import { useMpcSearch } from "@/hooks/useMpcSearch";
import { getMpcAutofillImageUrl, type MpcAutofillCard } from "@/helpers/mpcAutofillApi";
import type { CardOption, CardbackSource } from "../../../../shared/types";
import { CardGrid } from "../common";
import { CardArtFilterBar } from "../common/CardArtFilterBar/CardArtFilterBar";
import type { CardbackFilterState } from "../common/CardArtFilterBar/CardbackFilterBar";
import { useUserPreferencesStore } from "@/store";
import { cardBackSources } from "@/games/descriptions";

/** The picture sources that offer card backs; the source's id is the origin of its backs */
const COMMUNITY = cardBackSources();

function originGroupName(origin: string): string {
    if (origin === "builtin") return "Deckcut";
    if (origin === "uploaded") return "My Uploads";
    return COMMUNITY.find((source) => source.id === origin)?.name ?? "Other";
}

function originOfGroupName(groupName: string): CardbackSource | null {
    if (groupName === "Deckcut") return "builtin";
    if (groupName === "My Uploads") return "uploaded";
    return (COMMUNITY.find((source) => source.name === groupName)?.id as CardbackSource | undefined) ?? null;
}

/** Sort order: the app's own backs, uploads, the picture sources, any other group */
function originGroupRank(groupName: string): number {
    const origin = originOfGroupName(groupName);
    return origin === "builtin" ? 1 : origin === "uploaded" ? 2 : origin ? 3 : 4;
}

const isCommunity = (origin: CardbackSource) => COMMUNITY.some((source) => source.id === origin);

const ALL_ORIGINS: CardbackSource[] = ["builtin", "uploaded", ...COMMUNITY.map((source) => source.id as CardbackSource)];

const CARDBACK_DELETE_CONFIRM_KEY = "cardback-delete-confirm-disabled";

export interface CardbackLibraryProps {
    linkedBackCard: CardOption | undefined;
    modalCard: CardOption | null;
    defaultCardbackId: string;
    onSelectCardback: (id: string, name: string) => void;
    onSetAsDefaultCardback: (id: string, name: string) => void;
    onClose: () => void;
    onRequestDelete: (cardbackId: string, cardbackName: string) => void;
    onExecuteDelete: (cardbackId: string) => Promise<void>;
    cardSize?: number;
    filtersCollapsed?: boolean;
    onFiltersCollapsedChange?: (collapsed: boolean) => void;
}

interface MergedCardbackItem {
    id: string;
    name: string;
    imageUrl: string;
    source: string;
    origin: CardbackSource;
    hasBuiltInBleed: boolean;
    displayBleedWidth?: number;
    dpi?: number;
    tags?: string[];
    mpcCard?: MpcAutofillCard; // only for backs that are not saved yet
    isPersisted: boolean;
    isFullyIngested: boolean;
}

export function CardbackLibrary({
    linkedBackCard,
    defaultCardbackId,
    onSelectCardback,
    onSetAsDefaultCardback,
    onRequestDelete,
    onExecuteDelete,
    cardSize,
    filtersCollapsed = false,
}: CardbackLibraryProps) {
    const [editingCardbackId, setEditingCardbackId] = useState<string | null>(null);
    const [editingCardbackName, setEditingCardbackName] = useState<string>("");
    const [skipConfirmation, setSkipConfirmation] = useState(false);
    const [mpcQuery, setMpcQuery] = useState("");

    const preferences = useUserPreferencesStore(s => s.preferences);
    const { toggleFavoriteCardbackOrigin, toggleFavoriteCardbackSource, setFavoriteMpcDpi } = useUserPreferencesStore();
    const favoriteSort = preferences?.favoriteCardbackSort || 'name';
    const favoriteGroupBy = preferences?.favoriteCardbackGroupBy || false;

    const [filters, setFilters] = useState<CardbackFilterState>({
        originFilters: new Set<CardbackSource>(ALL_ORIGINS),
        sourceFilters: new Set<string>(),
        minDpi: preferences?.favoriteMpcDpi ?? 0,
        sortBy: favoriteSort as 'name' | 'source' | 'origin' | 'dpi',
        sortDir: 'asc',
        groupBy: favoriteGroupBy,
    });

    // Once, when the preferences are loaded
    const filtersInitializedRef = useRef(false);
    useEffect(() => {
        if (preferences && !filtersInitializedRef.current) {
            filtersInitializedRef.current = true;
            setFilters(prev => ({
                ...prev,
                minDpi: preferences.favoriteMpcDpi ?? 0,
                sortBy: (preferences.favoriteCardbackSort || 'name') as "name" | "source" | "origin" | "dpi",
                groupBy: !!preferences.favoriteCardbackGroupBy,
                originFilters: preferences.favoriteCardbackOrigins?.length
                    ? new Set(preferences.favoriteCardbackOrigins as CardbackSource[])
                    : new Set<CardbackSource>(ALL_ORIGINS),
                sourceFilters: new Set(preferences.favoriteCardbackSources || []),
            }));
        }
    }, [preferences]);

    const [allGroupsCollapsed, setAllGroupsCollapsed] = useState(false);
    const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());

    const isGroupCollapsed = useCallback((groupName: string) => {
        if (allGroupsCollapsed) return !collapsedGroups.has(groupName);
        return collapsedGroups.has(groupName);
    }, [allGroupsCollapsed, collapsedGroups]);

    const toggleGroupCollapse = useCallback((groupName: string) => {
        setCollapsedGroups(prev => {
            const next = new Set(prev);
            if (next.has(groupName)) next.delete(groupName);
            else next.add(groupName);
            return next;
        });
    }, []);

    useEffect(() => {
        const stored = localStorage.getItem(CARDBACK_DELETE_CONFIRM_KEY);
        if (stored === "true") setSkipConfirmation(true);
    }, []);

    const persistedCardbacks = useLiveQuery(() => getAllCardbacks(), []);

    // An empty query returns every back of the source; they are filtered locally
    const mpcSearch = useMpcSearch("", {
        cardType: 'CARDBACK',
        autoSearch: true,
        sourceName: COMMUNITY[0]?.name,
    });

    const autocompleteNames = useMemo(() => {
        const names = new Set<string>();
        const lowerQuery = mpcQuery.trim().toLowerCase();

        if (persistedCardbacks && lowerQuery) {
            persistedCardbacks.forEach(cb => {
                if (cb.name.toLowerCase().includes(lowerQuery)) {
                    names.add(cb.name);
                }
            });
        }

        // Search results are not filtered again: they already matched, fuzzily
        if (lowerQuery) {
            mpcSearch.cards.forEach(c => names.add(c.name));
        }

        return Array.from(names).sort();
    }, [persistedCardbacks, mpcSearch.cards, mpcQuery]);

    // The back selected when the library opened is pinned to the top; one clicked later stays in its place
    const initialSelectedIdRef = useRef<string | undefined>(linkedBackCard?.imageId);
    useEffect(() => {
        if (initialSelectedIdRef.current === undefined && linkedBackCard?.imageId) {
            initialSelectedIdRef.current = linkedBackCard.imageId;
        }
    }, [linkedBackCard?.imageId]);

    const scrollContainerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.ctrlKey && e.key === 'ArrowUp') {
                e.preventDefault();
                scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
            } else if (e.ctrlKey && e.key === 'ArrowDown') {
                e.preventDefault();
                const container = scrollContainerRef.current;
                if (container) {
                    container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, []);

    const { mergedResults, totalMatchingCount, maxDpi } = useMemo(() => {
        const persisted = persistedCardbacks ?? [];
        const { originFilters, sourceFilters, minDpi, sortBy, sortDir } = filters;
        const trimmedQuery = mpcQuery.trim().toLowerCase();

        // Matches of the query, before the filters
        let localNonMpcCount = 0;
        let localMpcCount = 0;

        if (!trimmedQuery) {
            localNonMpcCount = persisted.filter(cb => !isCommunity(cb.origin)).length;
            localMpcCount = persisted.filter(cb => isCommunity(cb.origin)).length;
        } else {
            const localMatches = persisted.filter(cb =>
                cb.name.toLowerCase().includes(trimmedQuery) || cb.source.toLowerCase().includes(trimmedQuery)
            );
            localNonMpcCount = localMatches.filter(cb => !isCommunity(cb.origin)).length;
            localMpcCount = localMatches.filter(cb => isCommunity(cb.origin)).length;
        }

        const remoteMpcCount = mpcSearch.totalCards;

        // The saved community backs are among the remote ones: the larger count, not the sum
        const totalMatchingCount = localNonMpcCount + Math.max(localMpcCount, remoteMpcCount);

        // An empty filter means no filter
        const localItems: MergedCardbackItem[] = persisted
            .filter(cb => originFilters.size === 0 || originFilters.has(cb.origin))
            .filter(cb => !trimmedQuery || cb.name.toLowerCase().includes(trimmedQuery) || cb.source.toLowerCase().includes(trimmedQuery))
            .filter(cb => sourceFilters.size === 0 || sourceFilters.has(cb.source))
            .map(cb => ({
                id: cb.id,
                name: cb.name,
                imageUrl: cb.imageUrl,
                source: cb.source,
                origin: cb.origin,
                hasBuiltInBleed: !!cb.hasBuiltInBleed,
                displayBleedWidth: cb.displayBleedWidth,
                isPersisted: true,
                dpi: cb.origin === 'builtin' ? Infinity : cb.dpi,
                tags: cb.tags,
                isFullyIngested: !!cb.isFullyIngested,
            }))
            .filter(cb => minDpi === 0 || cb.dpi === Infinity || (cb.dpi && cb.dpi >= minDpi) || cb.id === 'cardback_builtin_blank');

        const ingestedMpcIds = new Set(
            persisted
                .filter(cb => cb.id.startsWith('cardback_mpc_'))
                .map(cb => cb.id.replace('cardback_mpc_', ''))
        );

        const mpcItems: MergedCardbackItem[] = [];
        const searched = COMMUNITY[0]?.id as CardbackSource | undefined;
        if (searched && (originFilters.size === 0 || originFilters.has(searched))) {
            mpcSearch.cards.forEach(card => {
                if (!ingestedMpcIds.has(card.identifier)) {
                    const matchesQuery = !trimmedQuery ||
                        card.name.toLowerCase().includes(trimmedQuery) ||
                        card.sourceName.toLowerCase().includes(trimmedQuery);

                    if (!matchesQuery) return;

                    if (
                        (sourceFilters.size === 0 || sourceFilters.has(card.sourceName)) &&
                        (minDpi === 0 || (card.dpi || 0) >= minDpi)
                    ) {
                        mpcItems.push({
                            id: `cardback_mpc_${card.identifier}`,
                            name: card.name,
                            imageUrl: getMpcAutofillImageUrl(card.identifier, 'large'),
                            source: card.sourceName,
                            origin: searched,
                            hasBuiltInBleed: true,
                            dpi: card.dpi,
                            tags: card.tags,
                            mpcCard: card,
                            isPersisted: false,
                            isFullyIngested: false,
                        });
                    }
                }
            });
        }

        const allItems = [...localItems, ...mpcItems];
        const maxDpi = allItems.reduce((max, item) => {
            if (item.dpi && item.dpi !== Infinity) {
                return Math.max(max, item.dpi);
            }
            return max;
        }, 0);

        allItems.sort((a, b) => {
            const aSelected = initialSelectedIdRef.current === a.id;
            const bSelected = initialSelectedIdRef.current === b.id;
            if (aSelected && !bSelected) return -1;
            if (!aSelected && bSelected) return 1;

            if (sortBy === 'name') {
                const aIsBuiltin = a.origin === 'builtin';
                const bIsBuiltin = b.origin === 'builtin';
                if (aIsBuiltin && !bIsBuiltin) return -1;
                if (!aIsBuiltin && bIsBuiltin) return 1;
                if (aIsBuiltin && bIsBuiltin) {
                    const priorityOrder = KNOWN_BUILTIN_CARDBACKS.map(b => b.id);
                    return priorityOrder.indexOf(a.id) - priorityOrder.indexOf(b.id);
                }
            }

            let cmp = 0;
            if (sortBy === 'name') {
                cmp = a.name.localeCompare(b.name);
            } else if (sortBy === 'source') {
                cmp = a.source.localeCompare(b.source);
            } else if (sortBy === 'origin') {
                cmp = a.origin.localeCompare(b.origin);
            } else if (filters.sortBy === 'dpi') {
                const dpiA = (a.origin === 'builtin' && a.id !== 'cardback_builtin_blank') ? Infinity : (a.dpi || 0);
                const dpiB = (b.origin === 'builtin' && b.id !== 'cardback_builtin_blank') ? Infinity : (b.dpi || 0);
                cmp = dpiA - dpiB;
            }
            return sortDir === 'asc' ? cmp : -cmp;
        });

        return { mergedResults: allItems, totalMatchingCount, maxDpi };
    }, [persistedCardbacks, mpcSearch.cards, filters, mpcQuery, mpcSearch.totalCards]);



    const handleToggleAllCollapsed = useCallback(() => {
        setAllGroupsCollapsed(prev => !prev);
        setCollapsedGroups(new Set());
    }, []);

    const groupedResults = useMemo(() => {
        if (!filters.groupBy) return null;
        const groups = new Map<string, MergedCardbackItem[]>();
        for (const item of mergedResults) {
            let key = "Other";
            if (filters.sortBy === "name") {
                key = item.name.charAt(0).toUpperCase();
                if (!/[A-Z]/.test(key)) key = "#";
            } else if (filters.sortBy === "source") {
                key = item.source || "Unknown Source";
            } else if (filters.sortBy === "origin") {
                key = originGroupName(item.origin);
            } else if (filters.sortBy === "dpi") {
                key = item.dpi === Infinity ? "Deckcut" : (item.dpi ? `${item.dpi} DPI` : "Unknown DPI");
            }
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key)!.push(item);
        }

        const sortedKeys = Array.from(groups.keys()).sort((a, b) => {
            if (a === "#" && b !== "#") return 1;
            if (b === "#" && a !== "#") return -1;

            if (filters.sortBy === "origin") {
                const favOrigins = preferences?.favoriteCardbackOrigins || [];
                const originA = originOfGroupName(a);
                const originB = originOfGroupName(b);

                const aFav = originA && favOrigins.includes(originA);
                const bFav = originB && favOrigins.includes(originB);
                if (aFav && !bFav) return -1;
                if (!aFav && bFav) return 1;

                const rankA = originGroupRank(a);
                const rankB = originGroupRank(b);
                if (rankA !== rankB) return rankA - rankB;
            }

            if (filters.sortBy === "source") {
                const favSources = preferences?.favoriteCardbackSources || [];
                const aFav = favSources.includes(a);
                const bFav = favSources.includes(b);
                if (aFav && !bFav) return -1;
                if (!aFav && bFav) return 1;
            }

            if (filters.sortBy === "dpi") {
                const favDpi = preferences?.favoriteMpcDpi ?? null;
                const dpiA = a === "Unknown DPI" ? -1 : (a.startsWith("Deckcut") ? Infinity : parseInt(a) || 0);
                const dpiB = b === "Unknown DPI" ? -1 : (b.startsWith("Deckcut") ? Infinity : parseInt(b) || 0);
                if (favDpi !== null) {
                    const aIsFav = dpiA === favDpi;
                    const bIsFav = dpiB === favDpi;
                    if (aIsFav && !bIsFav) return -1;
                    if (!aIsFav && bIsFav) return 1;
                }
                if (dpiA !== dpiB) return dpiB - dpiA;
            }

            return a.localeCompare(b);
        });

        if (filters.sortDir === 'desc') {
            sortedKeys.reverse();
        }

        return { groups, sortedKeys };
    }, [mergedResults, filters.sortBy, filters.groupBy, filters.sortDir, preferences]);

    const [optimisticSelectedId, setOptimisticSelectedId] = useState<string | null>(null);

    useEffect(() => {
        if (optimisticSelectedId && linkedBackCard?.imageId === optimisticSelectedId) {
            setOptimisticSelectedId(null);
        }
    }, [linkedBackCard?.imageId, optimisticSelectedId]);

    const handleSelectCardback = useCallback((item: MergedCardbackItem) => {
        setOptimisticSelectedId(item.id);

        // Deferred, so that the highlight is painted before the database and network work
        setTimeout(() => {
            onSelectCardback(item.id, item.name);
            if (!item.isFullyIngested) {
                const mpcCard = item.mpcCard || {
                    identifier: item.id.replace('cardback_mpc_', ''),
                    name: item.name,
                    sourceName: item.source,
                    tags: item.tags || [],
                    dpi: item.dpi || 0,
                    // Not used by ingestMpcCardback
                    smallThumbnailUrl: '',
                    mediumThumbnailUrl: '',
                    source: '',
                    extension: '',
                    size: 0,
                };
                ingestMpcCardback(mpcCard).catch(console.error);
            }
        }, 0);
    }, [onSelectCardback]);

    const handleDelete = async (cardbackId: string) => {
        const cardback = persistedCardbacks?.find(cb => cb.id === cardbackId);
        const cardbackName = cardback?.name || 'Unknown';
        if (skipConfirmation) {
            await onExecuteDelete(cardbackId);
        } else {
            onRequestDelete(cardbackId, cardbackName);
        }
    };

    const handleStartEdit = (cardbackId: string, name: string) => {
        setEditingCardbackId(cardbackId);
        setEditingCardbackName(name);
    };

    const [autocompletePos, setAutocompletePos] = useState({ top: 0, left: 0, width: 0 });
    const searchInputRef = useRef<HTMLDivElement>(null);
    const [focusedAutocompleteIndex, setFocusedAutocompleteIndex] = useState(-1);
    const [isAutocompleteVisible, setIsAutocompleteVisible] = useState(true);

    const filteredAutocompleteNames = useMemo(() => {
        if (!mpcQuery) return [];
        return autocompleteNames.filter(name => name.toLowerCase() !== mpcQuery.toLowerCase());
    }, [mpcQuery, autocompleteNames]);

    const showAutocomplete = isAutocompleteVisible && filteredAutocompleteNames.length > 0;

    useEffect(() => {
        setFocusedAutocompleteIndex(-1);
        setIsAutocompleteVisible(true);
    }, [mpcQuery]);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (searchInputRef.current && !searchInputRef.current.contains(event.target as Node)) {
                setIsAutocompleteVisible(false);
            }
        };

        if (isAutocompleteVisible) {
            document.addEventListener('mousedown', handleClickOutside);
        }
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [isAutocompleteVisible]);

    useLayoutEffect(() => {
        if (showAutocomplete && searchInputRef.current) {
            const rect = searchInputRef.current.getBoundingClientRect();
            setAutocompletePos({
                top: rect.bottom + 4,
                left: rect.left,
                width: rect.width,
            });
        }
    }, [showAutocomplete, filteredAutocompleteNames]);

    const handleSaveEdit = async (cardbackId: string) => {
        if (editingCardbackName.trim()) {
            await db.cardbacks.update(cardbackId, { displayName: editingCardbackName.trim() });
            invalidateCardbackUrl(cardbackId);
        }
        setEditingCardbackId(null);
    };

    return (
        <div className="flex flex-col h-full w-full min-h-0">
            <div ref={scrollContainerRef} className="flex-1 overflow-y-auto overflow-x-hidden relative scrollbar-thin scrollbar-thumb-gray-300 dark:scrollbar-thumb-gray-600 scrollbar-track-transparent flex flex-col min-h-0">
                <div className="px-6 flex flex-col gap-4 w-full flex-1">
                    {!filtersCollapsed && (
                        <CardArtFilterBar
                            mode="cardback"
                            filters={filters}
                            totalCount={totalMatchingCount}
                            filteredCount={mergedResults.length}
                            availableMpcSources={Array.from(new Set(mergedResults.map(r => r.source).filter(Boolean))).map(name => ({ name, hasResults: true }))}
                            setMinDpi={(dpi) => setFilters(prev => ({ ...prev, minDpi: dpi }))}
                            setSortBy={(sort) => setFilters(prev => ({ ...prev, sortBy: sort }))}
                            setSortDir={(dir) => setFilters(prev => ({ ...prev, sortDir: dir }))}
                            setGroupBy={(enabled) => setFilters(prev => ({ ...prev, groupBy: enabled }))}
                            toggleOriginFilter={(origin: CardbackSource) => setFilters(prev => {
                                const next = new Set(prev.originFilters);
                                if (next.has(origin)) next.delete(origin);
                                else next.add(origin);
                                return { ...prev, originFilters: next };
                            })}
                            toggleSourceFilter={(source) => setFilters(prev => {
                                const next = new Set(prev.sourceFilters);
                                if (next.has(source)) next.delete(source);
                                else next.add(source);
                                return { ...prev, sourceFilters: next };
                            })}
                            setOriginFilters={(origins) => setFilters(prev => ({ ...prev, originFilters: origins }))}
                            setSourceFilters={(sources) => setFilters(prev => ({ ...prev, sourceFilters: sources }))}
                            clearFilters={() => setFilters(prev => ({
                                ...prev,
                                originFilters: new Set(),
                                sourceFilters: new Set(),
                                minDpi: 0
                            }))}
                            isCollapsed={allGroupsCollapsed}
                            onToggleCollapse={handleToggleAllCollapsed}
                            searchBar={
                                <div className="relative flex-1 h-10 ml-2 min-w-[200px]" ref={searchInputRef}>
                                    <TextInput
                                        sizing="lg"
                                        type="text"
                                        placeholder="Search cardbacks..."
                                        aria-label="Search cardbacks"
                                        value={mpcQuery}
                                        onClick={() => setIsAutocompleteVisible(true)}
                                        onChange={(e) => setMpcQuery(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (!showAutocomplete) return;

                                            if (e.key === 'ArrowDown') {
                                                e.preventDefault();
                                                setFocusedAutocompleteIndex(prev =>
                                                    prev < filteredAutocompleteNames.length - 1 ? prev + 1 : prev
                                                );
                                            } else if (e.key === 'ArrowUp') {
                                                e.preventDefault();
                                                setFocusedAutocompleteIndex(prev => (prev > 0 ? prev - 1 : 0));
                                            } else if (e.key === 'Enter') {
                                                if (focusedAutocompleteIndex >= 0 && focusedAutocompleteIndex < filteredAutocompleteNames.length) {
                                                    e.preventDefault();
                                                    setMpcQuery(filteredAutocompleteNames[focusedAutocompleteIndex]);
                                                    setIsAutocompleteVisible(false);
                                                }
                                            } else if (e.key === 'Escape') {
                                                e.preventDefault();
                                                e.stopPropagation(); // the modal stays open
                                                setIsAutocompleteVisible(false);
                                                setFocusedAutocompleteIndex(-1);
                                            }
                                        }}
                                        theme={{
                                            field: {
                                                input: {
                                                    base: "block w-full border disabled:cursor-not-allowed disabled:opacity-50 h-full",
                                                    sizes: { lg: "p-2.5 sm:text-base pl-10" },
                                                    colors: {
                                                        gray: "bg-gray-100 border-gray-300 text-gray-900 focus:border-primary-500 focus:ring-primary-500 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-400 dark:focus:border-primary-500 dark:focus:ring-primary-500"
                                                    }
                                                }
                                            }
                                        }}
                                    />
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400 pointer-events-none" />
                                    {mpcQuery && (
                                        <button
                                            onClick={() => setMpcQuery("")}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                                        >
                                            <X className="w-5 h-5" strokeWidth={2.5} />
                                        </button>
                                    )}
                                    {showAutocomplete && createPortal(
                                        <div
                                            className="fixed z-[100000] bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-md shadow-lg overflow-y-auto overscroll-contain flex flex-col py-1"
                                            style={{ top: autocompletePos.top, left: autocompletePos.left, minWidth: autocompletePos.width, maxHeight: '14rem' }}
                                        >
                                            {filteredAutocompleteNames
                                                .map((name, index) => (
                                                    <button
                                                        key={name}
                                                        className={`w-full text-left px-4 py-2 text-sm transition-colors ${index === focusedAutocompleteIndex
                                                            ? "bg-gray-100 dark:bg-gray-600 text-gray-900 dark:text-white"
                                                            : "text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-gray-600"
                                                            }`}
                                                        onClick={() => {
                                                            setMpcQuery(name);
                                                            setIsAutocompleteVisible(false);
                                                        }}
                                                    >
                                                        {name}
                                                    </button>
                                                ))
                                            }
                                        </div>,
                                        document.body
                                    )}
                                </div>
                            }
                        />
                    )}

                    <div className={`flex-1 min-h-0 w-full pb-8 ${!filtersCollapsed ? "" : "pt-6"}`}>
                        {filters.groupBy && groupedResults ? (
                            <div className="flex flex-col gap-4">
                                {groupedResults.sortedKeys.map(groupName => {
                                    const groupItems = groupedResults.groups.get(groupName) || [];
                                    return (
                                        <div
                                            key={groupName}
                                            className="flex flex-col rounded-lg overflow-hidden border border-gray-200 dark:border-gray-600"
                                        >
                                            <div
                                                role="button"
                                                tabIndex={0}
                                                onClick={() => toggleGroupCollapse(groupName)}
                                                onKeyDown={(e) => {
                                                    if (e.key === "Enter" || e.key === " ")
                                                        toggleGroupCollapse(groupName);
                                                }}
                                                className="w-full flex items-center justify-between px-4 py-3 bg-gray-200 dark:bg-gray-800 hover:bg-gray-300 dark:hover:bg-gray-900 transition-colors cursor-pointer"
                                            >
                                                <div className="flex items-center gap-2">
                                                    {(filters.sortBy === 'origin' || filters.sortBy === 'source' || filters.sortBy === 'dpi') && (() => {
                                                        let isFav = false;
                                                        let title = "Set as favorite";
                                                        let canFavorite = true;

                                                        if (filters.sortBy === 'origin') {
                                                            const originValue = originOfGroupName(groupName);
                                                            if (!originValue) canFavorite = false;
                                                            else isFav = preferences?.favoriteCardbackOrigins?.includes(originValue as CardbackSource) || false;
                                                        } else if (filters.sortBy === 'source') {
                                                            isFav = preferences?.favoriteCardbackSources?.includes(groupName) || false;
                                                        } else if (filters.sortBy === 'dpi') {
                                                            const dpiValue = parseInt(groupName);
                                                            if (isNaN(dpiValue) || ![600, 800, 1000, 1200, 1400].includes(dpiValue)) canFavorite = false;
                                                            else isFav = preferences?.favoriteMpcDpi === dpiValue;
                                                        }

                                                        if (isFav) title = "Remove from favorites";
                                                        if (!canFavorite) return null;

                                                        return (
                                                            <button
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    if (filters.sortBy === 'origin') {
                                                                        const originValue = originOfGroupName(groupName);
                                                                        if (originValue) toggleFavoriteCardbackOrigin(originValue);
                                                                    } else if (filters.sortBy === 'source') {
                                                                        toggleFavoriteCardbackSource(groupName);
                                                                    } else if (filters.sortBy === 'dpi') {
                                                                        const dpiValue = parseInt(groupName);
                                                                        if (!isNaN(dpiValue)) {
                                                                            setFavoriteMpcDpi(isFav ? null : dpiValue);
                                                                        }
                                                                    }
                                                                }}
                                                                className="p-1 hover:text-yellow-500 transition-colors"
                                                                title={title}
                                                            >
                                                                <Star
                                                                    className={`w-4 h-4 ${isFav ? "fill-yellow-400 text-yellow-400" : "text-gray-400"}`}
                                                                />
                                                            </button>
                                                        );
                                                    })()}
                                                    <span className="font-medium text-gray-900 dark:text-white">
                                                        {groupName}
                                                    </span>
                                                </div>
                                                <span className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
                                                    <span>
                                                        {groupItems.length} item{groupItems.length !== 1 ? "s" : ""}
                                                    </span>
                                                    {isGroupCollapsed(groupName) ? (
                                                        <ChevronRight className="w-4 h-4" />
                                                    ) : (
                                                        <ChevronDown className="w-4 h-4" />
                                                    )}
                                                </span>
                                            </div>
                                            {!isGroupCollapsed(groupName) && (
                                                <div className="p-4">
                                                    <CardGrid cardSize={cardSize}>
                                                        {groupItems.map(item => {
                                                            const isSelected = (optimisticSelectedId || linkedBackCard?.imageId) === item.id;
                                                            const isDefault = defaultCardbackId === item.id;
                                                            return (
                                                                <CardbackTile
                                                                    key={item.id}
                                                                    id={item.id}
                                                                    name={item.name}
                                                                    imageUrl={item.imageUrl}
                                                                    source={item.source}
                                                                    origin={item.origin}
                                                                    isSelected={isSelected}
                                                                    isDefault={isDefault}
                                                                    isDeleting={false}
                                                                    isEditing={editingCardbackId === item.id}
                                                                    editingName={editingCardbackName}
                                                                    hasBuiltInBleed={item.hasBuiltInBleed}
                                                                    displayBleedWidth={item.displayBleedWidth}
                                                                    cardSize={cardSize}
                                                                    dpi={item.origin === 'builtin' ? maxDpi : item.dpi}
                                                                    tags={item.tags}
                                                                    onSelect={() => handleSelectCardback(item)}
                                                                    onSetAsDefault={() => onSetAsDefaultCardback(item.id, item.name)}
                                                                    onDelete={() => handleDelete(item.id)}
                                                                    onStartEdit={() => handleStartEdit(item.id, item.name)}
                                                                    onEditNameChange={setEditingCardbackName}
                                                                    onSaveEdit={() => handleSaveEdit(item.id)}
                                                                    onCancelEdit={() => setEditingCardbackId(null)}
                                                                    activeSourceFilters={filters.sourceFilters}
                                                                    activeMinDpi={filters.minDpi}
                                                                    onToggleSource={(source) => setFilters(prev => {
                                                                        const next = new Set(prev.sourceFilters);
                                                                        if (next.has(source)) next.delete(source);
                                                                        else next.add(source);
                                                                        return { ...prev, sourceFilters: next };
                                                                    })}
                                                                    onToggleDpi={(dpi) => setFilters(prev => ({
                                                                        ...prev, minDpi: prev.minDpi === dpi ? 0 : dpi
                                                                    }))}
                                                                />
                                                            );
                                                        })}
                                                    </CardGrid>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <CardGrid cardSize={cardSize}>
                                {mergedResults.map((item) => {
                                    const isSelected = (optimisticSelectedId || linkedBackCard?.imageId) === item.id;
                                    const isDefault = defaultCardbackId === item.id;
                                    return (
                                        <CardbackTile
                                            key={item.id}
                                            id={item.id}
                                            name={item.name}
                                            imageUrl={item.imageUrl}
                                            source={item.source}
                                            origin={item.origin}
                                            isSelected={isSelected}
                                            isDefault={isDefault}
                                            isDeleting={false}
                                            isEditing={editingCardbackId === item.id}
                                            editingName={editingCardbackName}
                                            hasBuiltInBleed={item.hasBuiltInBleed}
                                            displayBleedWidth={item.displayBleedWidth}
                                            cardSize={cardSize}
                                            dpi={item.dpi}
                                            tags={item.tags}
                                            onSelect={() => handleSelectCardback(item)}
                                            onSetAsDefault={() => onSetAsDefaultCardback(item.id, item.name)}
                                            onDelete={() => handleDelete(item.id)}
                                            onStartEdit={() => handleStartEdit(item.id, item.name)}
                                            onEditNameChange={setEditingCardbackName}
                                            onSaveEdit={() => handleSaveEdit(item.id)}
                                            onCancelEdit={() => setEditingCardbackId(null)}
                                            activeSourceFilters={filters.sourceFilters}
                                            activeMinDpi={filters.minDpi}
                                            onToggleSource={(source) => setFilters(prev => {
                                                const next = new Set(prev.sourceFilters);
                                                if (next.has(source)) next.delete(source);
                                                else next.add(source);
                                                return { ...prev, sourceFilters: next };
                                            })}
                                            onToggleDpi={(dpi) => setFilters(prev => ({
                                                ...prev, minDpi: prev.minDpi === dpi ? 0 : dpi
                                            }))}
                                        />
                                    );
                                })}
                            </CardGrid>
                        )}

                        {mpcSearch.hasSearched && mergedResults.length === 0 && !mpcSearch.isLoading && (
                            <div className="flex flex-col items-center justify-center py-20 text-gray-500">
                                <Search className="w-12 h-12 mb-4 opacity-20" />
                                <p className="text-lg">No cardbacks found</p>
                                <p className="text-sm">Try adjusting your filters or search query</p>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
