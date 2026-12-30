import React, { useState, useMemo, useEffect, useRef } from "react";
import { Star } from "lucide-react";
import { SelectDropdown } from "../SelectDropdown";
import { SharedFilterLayout } from "./SharedFilterLayout";
import { useUserPreferencesStore } from "@/store";
import { getTcgPrefs } from "@/store/userPreferences";
import type { Facet, GameId, PictureSource, SetInfo } from "@/games/types";

/**
 * Filter bar for any game's catalogue: the controls are the filters and sorts its picture source declares.
 * Favourites are stored per game.
 */
export interface CatalogueFilterProps {
    className?: string;
    mode: "catalogue";
    game: GameId;
    source: PictureSource;
    /** Empty until loaded, in the catalogue's own order */
    sets: readonly SetInfo[];
    setsLoading?: boolean;
    availableSets: Set<string>;
    selectedSets: Set<string>;
    onSelectSet: (setCodes: Set<string>) => void;
    sortBy: string;
    setSortBy: (sort: string) => void;
    sortDir: "asc" | "desc";
    setSortDir: (dir: "asc" | "desc") => void;
    groupBySet: boolean;
    onToggleGroupBySet: () => void;
    collapsedSets: Set<string>;
    setCollapsedSets: React.Dispatch<React.SetStateAction<Set<string>>>;
    allSetsCollapsed: boolean;
    setAllSetsCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
    totalCount?: number;
    filteredCount?: number;
    /** Chosen option of each "choice" facet, by facet id */
    choices: Readonly<Record<string, string>>;
    onChoose: (facetId: string, value: string) => void;
    /** State of each "toggle" facet, by facet id */
    switches: Readonly<Record<string, boolean>>;
    onSwitch: (facetId: string) => void;
    /** Values found in the results for each "chips" facet, by facet id, in display order */
    facetValues?: Readonly<Record<string, readonly string[]>>;
    pickedValues?: Readonly<Record<string, readonly string[]>>;
    onPickValues?: (facetId: string, values: readonly string[]) => void;
    /** Hide choices with scope "search": they have no effect on a list of one card's printings */
    hideSearchChoices?: boolean;
}

interface DisplaySet {
    code: string;
    name: string;
    icon?: string;
    released?: string;
    isAvailable: boolean;
}

function byDate(source: PictureSource, sortId: string): boolean {
    return source.sorts.find((sort) => sort.id === sortId)?.field === "released";
}

export function CatalogueFilterBar(props: CatalogueFilterProps) {
    const { className, game, source } = props;

    const [showSetDropdown, setShowSetDropdown] = useState(false);
    const [openChoice, setOpenChoice] = useState<string | null>(null);
    const [setSearchQuery, setSetSearchQuery] = useState("");

    const [stableSets, setStableSets] = useState<DisplaySet[]>([]);

    const lastSortByRef = useRef<string | null>(null);
    const lastSortDirRef = useRef<string | null>(null);

    const preferences = useUserPreferencesStore((state) => state.preferences);
    const toggleFavoriteSet = useUserPreferencesStore((s) => s.toggleFavoriteTcgSet);
    const setFavoriteSort = useUserPreferencesStore((s) => s.setFavoriteTcgSort);
    const setFavoriteGroupBySet = useUserPreferencesStore((s) => s.setFavoriteTcgGroupBySet);
    const setFavoriteChoice = useUserPreferencesStore((s) => s.setFavoriteTcgSearchMode);

    const tcgPrefs = useMemo(() => getTcgPrefs(preferences, game), [preferences, game]);

    const favoriteSets = useMemo(
        () => new Set<string>(tcgPrefs.favoriteSets || []),
        [tcgPrefs.favoriteSets]
    );
    const favoriteChoice = tcgPrefs.favoriteSearchMode ?? null;
    const favoriteSort = tcgPrefs.favoriteSort || null;

    const { availableSets, selectedSets, sortBy, sortDir, sets } = props;
    const setsById = useMemo(() => new Map(sets.map((set) => [set.id, set])), [sets]);
    const sortsByDate = byDate(source, sortBy);

    const displayData = useMemo(() => {
        const codes = new Set<string>();
        availableSets.forEach((code) => codes.add(code));
        selectedSets.forEach((code) => codes.add(code));
        favoriteSets.forEach((code) => codes.add(code));

        const q = setSearchQuery.toLowerCase();
        // Start from the catalogue's order, which the stable sort keeps for sets released on the same day
        const ordered = sortsByDate
            ? [...sets.map((set) => set.id).filter((id) => codes.has(id)), ...Array.from(codes).filter((code) => !setsById.has(code))]
            : Array.from(codes);
        const displaySets: DisplaySet[] = ordered
            .map((code) => {
                const info = setsById.get(code);
                return {
                    code,
                    name: info?.name || code.toUpperCase(),
                    icon: info?.icon,
                    released: info?.released,
                    isAvailable: availableSets.has(code),
                };
            })
            .filter((set) => !q || set.name.toLowerCase().includes(q) || set.code.toLowerCase().includes(q))
            .sort((a, b) => {
                const isFavA = favoriteSets.has(a.code) || favoriteSets.has(a.code.toLowerCase());
                const isFavB = favoriteSets.has(b.code) || favoriteSets.has(b.code.toLowerCase());

                if (isFavA && !isFavB) return -1;
                if (!isFavA && isFavB) return 1;

                if (!sortsByDate) {
                    return sortDir === "asc"
                        ? a.name.localeCompare(b.name)
                        : b.name.localeCompare(a.name);
                }

                const dateA = a.released ? new Date(a.released).getTime() : 0;
                const dateB = b.released ? new Date(b.released).getTime() : 0;
                return sortDir === "asc" ? dateA - dateB : dateB - dateA;
            });

        return { displaySets };
    }, [
        sets,
        setsById,
        setSearchQuery,
        availableSets,
        selectedSets,
        favoriteSets,
        sortsByDate,
        sortDir,
    ]);

    // The list is frozen while its dropdown is open, unless the sort changes
    useEffect(() => {
        if (!displayData) return;

        const sortChanged =
            sortBy !== lastSortByRef.current ||
            sortDir !== lastSortDirRef.current;

        if (!showSetDropdown || stableSets.length === 0 || sortChanged) {
            setStableSets(displayData.displaySets);
            lastSortByRef.current = sortBy;
            lastSortDirRef.current = sortDir;
        }
    }, [
        displayData,
        showSetDropdown,
        sortBy,
        sortDir,
        stableSets.length,
    ]);

    const isAllFavoritesSelected = () => {
        if (favoriteSets.size === 0) return true;
        return Array.from(favoriteSets).every(
            (code) => !props.availableSets.has(code) || props.selectedSets.has(code)
        );
    };
    const allFavoritesSelected = isAllFavoritesSelected();
    const hasAnyFavorites = favoriteSets.size > 0;

    const handleToggleAllFavorites = () => {
        const { selectedSets, availableSets, onSelectSet } = props;
        if (allFavoritesSelected) {
            const next = new Set(selectedSets);
            favoriteSets.forEach((code) => next.delete(code));
            onSelectSet(next);
        } else {
            const next = new Set(selectedSets);
            favoriteSets.forEach((code) => {
                if (availableSets.has(code)) next.add(code);
            });
            onSelectSet(next);
        }
    };

    // A filter with a single value narrows nothing and is hidden, unless it is in use or its list is open
    const isOneSet = availableSets.size === 1 && selectedSets.size === 0 && !showSetDropdown;
    const setList = isOneSet ? undefined : source.filters.find((facet) => facet.control === "set-list");
    const choiceFacets = source.filters.filter(
        (facet): facet is Facet & { options: Exclude<Facet["options"], "from-results"> } =>
            facet.control === "choice" && facet.options !== "from-results" && !(props.hideSearchChoices && facet.scope === "search")
    );
    const picked = (facetId: string) => props.pickedValues?.[facetId] ?? [];
    const valueFacets = source.filters.filter((facet) => {
        const values = props.facetValues?.[facet.id]?.length ?? 0;
        return facet.control === "chips" && (values > 1 || (values === 1 && (picked(facet.id).length > 0 || openChoice === facet.id)));
    });
    const switchFacets = source.filters.filter(
        (facet): facet is Facet & { options: Exclude<Facet["options"], "from-results"> } =>
            facet.control === "toggle" && facet.options !== "from-results"
    );

    return (
        <SharedFilterLayout
            className={className}
            favorites={{
                isAllSelected: allFavoritesSelected,
                hasAny: hasAnyFavorites,
                onToggle: handleToggleAllFavorites,
            }}
            sort={{
                options: source.sorts.map((sort) => ({ value: sort.id, label: sort.label })),
                value: props.sortBy,
                onChange: (val) => props.setSortBy(val),
                dir: props.sortDir,
                onDirChange: props.setSortDir,
                favoriteSortValue: favoriteSort,
                onToggleFavoriteSort: (val) => setFavoriteSort(game, val === favoriteSort ? null : val as "name" | "released")
            }}
            viewOptions={{
                groupBy: props.groupBySet,
                onToggleGroupBy: props.onToggleGroupBySet,
                favoriteGroupBy: !!tcgPrefs.favoriteGroupBySet,
                onToggleFavoriteGroupBy: () => setFavoriteGroupBySet(game, !tcgPrefs.favoriteGroupBySet),
                isCollapsed: props.allSetsCollapsed,
                onToggleCollapse: () => {
                    if (props.allSetsCollapsed) {
                        props.setCollapsedSets(new Set());
                        props.setAllSetsCollapsed(false);
                    } else {
                        const allDisplayedSetCodes = stableSets.map(
                            (s) => s.code
                        );
                        props.setCollapsedSets(
                            new Set(allDisplayedSetCodes)
                        );
                        props.setAllSetsCollapsed(true);
                    }
                }
            }}
            extraControls={switchFacets.length > 0 ? (
                <>
                    {switchFacets.map((facet) => {
                        const on = !!props.switches[facet.id];
                        const wording = facet.options[on ? 1 : 0];
                        return (
                            <button
                                key={facet.id}
                                type="button"
                                aria-pressed={on}
                                onClick={() => props.onSwitch(facet.id)}
                                className={`h-10 px-3 flex items-center gap-1.5 rounded-md border text-sm whitespace-nowrap transition-colors flex-shrink-0 ${on
                                    ? "border-blue-500 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300"
                                    : "border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-600"
                                    }`}
                                title={wording?.description}
                            >
                                {wording?.label}
                            </button>
                        );
                    })}
                </>
            ) : undefined}
            clear={{
                show: props.selectedSets.size > 0 || valueFacets.some((facet) => picked(facet.id).length > 0),
                onClear: () => {
                    props.onSelectSet(new Set());
                    for (const facet of valueFacets) props.onPickValues?.(facet.id, []);
                }
            }}
            count={{
                total: props.totalCount,
                filtered: props.filteredCount
            }}
        >
            {setList && (
                <SelectDropdown
                    label={setList.label}
                    buttonText="Any"
                    selectedCount={props.selectedSets.size}
                    isOpen={showSetDropdown}
                    onToggle={() => setShowSetDropdown(!showSetDropdown)}
                    onClose={() => {
                        setShowSetDropdown(false);
                        setSetSearchQuery("");
                    }}
                >
                    <div className="sticky top-0 z-10 p-2 bg-white dark:bg-gray-700 border-b border-gray-100 dark:border-gray-600">
                        <input
                            type="text"
                            placeholder="Search sets..."
                            aria-label="Search sets"
                            value={setSearchQuery}
                            onChange={(e) => setSetSearchQuery(e.target.value)}
                            className="w-full px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
                            onClick={(e) => e.stopPropagation()}
                        />
                    </div>

                    <button
                        onClick={() => {
                            if (props.selectedSets.size > 0) {
                                props.onSelectSet(new Set());
                            } else {
                                props.onSelectSet(
                                    props.availableSets.size > 0
                                        ? props.availableSets
                                        : new Set(stableSets.map((s) => s.code))
                                );
                            }
                        }}
                        className="w-full px-3 py-1.5 text-left text-sm hover:bg-gray-100 dark:hover:bg-gray-600 text-blue-600 dark:text-blue-400"
                    >
                        {props.selectedSets.size > 0 ? "Clear All" : "Select All"}
                    </button>

                    {favoriteSets.size > 0 && (
                        <button
                            onClick={() => {
                                const anyFavSelected = Array.from(favoriteSets).some(
                                    (code) => props.selectedSets.has(code)
                                );

                                if (anyFavSelected) {
                                    const next = new Set(props.selectedSets);
                                    favoriteSets.forEach((code) => next.delete(code));
                                    props.onSelectSet(next);
                                } else {
                                    const next = new Set(props.selectedSets);
                                    favoriteSets.forEach((code) => {
                                        if (props.availableSets.has(code)) next.add(code);
                                    });
                                    props.onSelectSet(next);
                                }
                            }}
                            className="w-full px-3 py-1.5 text-left text-sm hover:bg-gray-100 dark:hover:bg-gray-600 text-blue-600 dark:text-blue-400 border-t border-gray-100 dark:border-gray-600"
                        >
                            {Array.from(favoriteSets).some((code) =>
                                props.selectedSets.has(code)
                            )
                                ? "Clear Favorites"
                                : "Select Favorites"}
                        </button>
                    )}

                    {props.setsLoading && sets.length === 0 ? (
                        <div className="p-4 text-center text-gray-500 text-sm">
                            Loading sets...
                        </div>
                    ) : (
                        <div className="max-h-60 overflow-y-auto">
                            {stableSets
                                .filter(
                                    (set) =>
                                        !setSearchQuery ||
                                        set.name
                                            .toLowerCase()
                                            .includes(setSearchQuery.toLowerCase()) ||
                                        set.code
                                            .toLowerCase()
                                            .includes(setSearchQuery.toLowerCase())
                                )
                                .map((set) => (
                                    <div
                                        key={set.code}
                                        className="flex items-center gap-2 px-3 py-1.5 hover:bg-gray-100 dark:hover:bg-gray-600"
                                    >
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                toggleFavoriteSet(game, set.code);
                                            }}
                                            className="p-0.5 hover:text-yellow-500 transition-colors"
                                            title={
                                                favoriteSets.has(set.code)
                                                    ? "Remove from favorites"
                                                    : "Add to favorites"
                                            }
                                        >
                                            <Star
                                                className={`w-3.5 h-3.5 ${favoriteSets.has(set.code) ? "fill-yellow-400 text-yellow-400" : "text-gray-400"}`}
                                            />
                                        </button>

                                        <label
                                            className={`flex items-center gap-2 flex-1 min-w-0 ${set.isAvailable ? "cursor-pointer" : "opacity-50 cursor-not-allowed"}`}
                                            title={
                                                !set.isAvailable
                                                    ? "No cards from this set in current results"
                                                    : ""
                                            }
                                        >
                                            <input
                                                type="checkbox"
                                                checked={props.selectedSets.has(set.code)}
                                                onChange={() => {
                                                    const next = new Set(props.selectedSets);
                                                    if (next.has(set.code)) next.delete(set.code);
                                                    else next.add(set.code);
                                                    props.onSelectSet(next);
                                                }}
                                                disabled={!set.isAvailable}
                                                className="rounded border-gray-300 dark:border-gray-500 text-blue-600 focus:ring-blue-500 bg-white dark:bg-gray-700"
                                            />

                                            {set.icon && (
                                                <img
                                                    src={set.icon}
                                                    alt=""
                                                    className={`w-4 h-4 text-gray-900 dark:text-white ${!set.isAvailable ? "grayscale opacity-70" : ""} dark:invert`}
                                                />
                                            )}

                                            <span
                                                className={`text-sm truncate ${set.isAvailable ? "text-gray-900 dark:text-white" : "text-gray-400 dark:text-gray-500"}`}
                                            >
                                                {set.name}{" "}
                                                <span className="text-gray-500 text-xs">
                                                    ({set.code.toUpperCase()})
                                                </span>
                                            </span>
                                        </label>
                                    </div>
                                ))}
                        </div>
                    )}
                </SelectDropdown>
            )}

            {valueFacets.map((facet) => {
                const values = props.facetValues?.[facet.id] ?? [];
                const chosen = picked(facet.id);
                const wordOf = (value: string) => (facet.options === "from-results" ? undefined : facet.options.find((option) => option.value === value)?.label) ?? value;
                return (
                    <SelectDropdown
                        key={facet.id}
                        label={facet.label}
                        buttonText="Any"
                        selectedCount={chosen.length}
                        isOpen={openChoice === facet.id}
                        onToggle={() => setOpenChoice(openChoice === facet.id ? null : facet.id)}
                        onClose={() => setOpenChoice(null)}
                    >
                        <button
                            type="button"
                            onClick={() => props.onPickValues?.(facet.id, chosen.length > 0 ? [] : values)}
                            className="w-full px-3 py-1.5 pointer-coarse:min-h-11 text-left text-sm hover:bg-gray-100 dark:hover:bg-gray-600 text-blue-600 dark:text-blue-400"
                        >
                            {chosen.length > 0 ? "Clear All" : "Select All"}
                        </button>
                        <div role="group" aria-label={facet.label}>
                            {values.map((value) => (
                                <label key={value} className="flex items-center gap-2 px-3 py-1.5 pointer-coarse:min-h-11 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-600">
                                    <input
                                        type="checkbox"
                                        checked={chosen.includes(value)}
                                        onChange={() => props.onPickValues?.(facet.id, chosen.includes(value) ? chosen.filter((other) => other !== value) : [...chosen, value])}
                                        className="rounded border-gray-300 dark:border-gray-500 text-blue-600 focus:ring-blue-500 bg-white dark:bg-gray-700"
                                    />
                                    <span className="text-sm truncate text-gray-900 dark:text-white">{wordOf(value)}</span>
                                </label>
                            ))}
                        </div>
                    </SelectDropdown>
                );
            })}

            {choiceFacets.map((facet) => {
                const chosen = props.choices[facet.id] ?? facet.initial;
                return (
                    <SelectDropdown
                        key={facet.id}
                        label={facet.label}
                        buttonText={facet.options.find((option) => option.value === chosen)?.label ?? ""}
                        singleSelectMode
                        disableFavorites
                        isOpen={openChoice === facet.id}
                        onToggle={() => setOpenChoice(openChoice === facet.id ? null : facet.id)}
                        onClose={() => setOpenChoice(null)}
                    >
                        {facet.options.map((option) => (
                            <div
                                key={option.value}
                                className="flex items-center gap-2 px-3 py-1.5 hover:bg-gray-100 dark:hover:bg-gray-600"
                            >
                                <button
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setFavoriteChoice(
                                            game,
                                            favoriteChoice === option.value
                                                ? null
                                                : (option.value as "cards" | "prints")
                                        );
                                    }}
                                    className="flex-shrink-0 p-0.5 rounded hover:bg-gray-200 dark:hover:bg-gray-500"
                                    title={
                                        favoriteChoice === option.value
                                            ? "Remove default"
                                            : "Set as default"
                                    }
                                >
                                    <Star
                                        className={`w-4 h-4 ${favoriteChoice === option.value
                                            ? "text-yellow-400 fill-yellow-400"
                                            : "text-gray-400 dark:text-gray-500"
                                            }`}
                                    />
                                </button>
                                <button
                                    onClick={() => {
                                        props.onChoose(facet.id, option.value);
                                        setOpenChoice(null);
                                    }}
                                    className={`flex-1 text-left py-1 text-sm ${chosen === option.value
                                        ? "text-blue-600 dark:text-blue-400 font-medium"
                                        : "text-gray-900 dark:text-white"
                                        }`}
                                >
                                    <div>{option.label}</div>
                                    <div className="text-xs text-gray-500 dark:text-gray-300">
                                        {option.description}
                                    </div>
                                </button>
                            </div>
                        ))}
                    </SelectDropdown>
                );
            })}
        </SharedFilterLayout>
    );
}
