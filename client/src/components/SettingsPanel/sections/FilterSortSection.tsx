import { useSettingsStore } from "@/store/settings";
import { useUserPreferencesStore } from "@/store/userPreferences";
import { useProjectStore } from "@/store/projectStore";
import { Label, Select, Button } from "flowbite-react";
import { ArrowDown, ArrowUp, Check, X, ChevronDown } from "lucide-react";
import { ManaIcon } from "@/components/common";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/db";
import { useMemo, useCallback } from "react";
import type { CardOption } from "@/types";
import { byDeclaredOrder, chosenOfGame, extractAvailableFilters, filterKey, ownFilters, ownValuesOf, sortInUse, withoutChosenOf } from "@/helpers/sortAndFilterUtils";
import { gameModule } from "@/games/registry";
import { gameOfCard, isEarlyGame, projectGameOf } from "@/games/legacy";
import type { Facet } from "@/games/types";

interface FilterSectionProps {
    id: string;
    title: string;
    children: React.ReactNode;
    defaultOpen?: boolean;
    activeCount?: number;
    onClear?: () => void;
}

function FilterSection({ id, title, children, defaultOpen = true, activeCount = 0, onClear }: FilterSectionProps) {
    const filterSectionCollapsed = useUserPreferencesStore((state) => state.preferences?.filterSectionCollapsed);
    const allCollapsed = useMemo(() => filterSectionCollapsed ?? {}, [filterSectionCollapsed]);
    const collapsed = allCollapsed[id] ?? !defaultOpen;
    const setFilterSectionCollapsed = useUserPreferencesStore((state) => state.setFilterSectionCollapsed);

    const handleToggle = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        setFilterSectionCollapsed({ ...allCollapsed, [id]: !collapsed });
    }, [id, collapsed, allCollapsed, setFilterSectionCollapsed]);

    const handleClear = useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        onClear?.();
    }, [onClear]);

    return (
        <div className="group">
            <div className="flex items-center justify-between w-full py-1 text-sm font-medium text-gray-700 dark:text-gray-300">
                <span className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={handleToggle}
                        className="cursor-pointer hover:text-gray-900 dark:hover:text-white"
                    >
                        {title}
                    </button>
                    {activeCount > 0 && (
                        <>
                            <span className="inline-flex items-center justify-center px-1.5 py-0.5 text-xs font-medium rounded-full bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300">
                                {activeCount}
                            </span>
                            {onClear && (
                                <button
                                    type="button"
                                    onClick={handleClear}
                                    className="p-0.5 rounded hover:bg-gray-200 dark:hover:bg-gray-600 cursor-pointer active:translate-y-px"
                                    title="Clear filters"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            )}
                        </>
                    )}
                </span>
                <button
                    type="button"
                    onClick={handleToggle}
                    className="cursor-pointer hover:text-gray-900 dark:hover:text-white"
                >
                    <ChevronDown className={`w-4 h-4 transition-transform ${!collapsed ? 'rotate-180' : ''} `} />
                </button>
            </div>
            {!collapsed && (
                <div className="pt-2 pb-1">
                    {children}
                </div>
            )}
        </div>
    );
}

interface ChipProps {
    label: string;
    chosen: boolean;
    onToggle: () => void;
    /** Shows a mark when chosen, not only a colour, and enlarges the touch target */
    marked?: boolean;
}

function Chip({ label, chosen, onToggle, marked }: ChipProps) {
    return (
        <button
            type="button"
            aria-pressed={chosen}
            onClick={onToggle}
            className={`px-2.5 py-1 text-xs rounded-full transition-colors cursor-pointer select-none border ${marked ? "pointer-coarse:min-h-11" : ""}
                ${chosen
                    ? "border-blue-500 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300"
                    : "bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-200 dark:hover:bg-gray-600"
                } `}
        >
            {marked && chosen && <Check className="mr-1 inline-block size-3 align-[-0.125em]" aria-hidden="true" />}
            {label}
        </button>
    );
}

export function FilterSortSection({ cards }: { cards?: CardOption[] }) {
    const game = gameModule(useSettingsStore((state) => projectGameOf(state)));
    const facet = (id: string) => game.pageFilters.find((filter) => filter.id === id);
    const early = isEarlyGame(game.id);
    const cfg = {
        filters: {
            // The "early" games have a type filter without declaring it in their module
            cardTypes: !!facet("cardTypes") || early,
            manaValue: !!facet("manaValue"),
            colors: !!facet("colors"),
            categories: !!facet("categories"),
            energyType: !!facet("energyType"),
            matchType: !!facet("matchType"),
        },
        sortOptions: game.pageSorts.map((sort) => ({ value: sort.id, label: sort.label })),
    };

    const sortBy = useSettingsStore((state) => state.sortBy);
    const setSortBy = useSettingsStore((state) => state.setSortBy);
    const sortOrder = useSettingsStore((state) => state.sortOrder);
    const setSortOrder = useSettingsStore((state) => state.setSortOrder);

    const filterManaCost = useSettingsStore((state) => state.filterManaCost);
    const setFilterManaCost = useSettingsStore((state) => state.setFilterManaCost);
    const filterColors = useSettingsStore((state) => state.filterColors);
    const setFilterColors = useSettingsStore((state) => state.setFilterColors);
    const filterTypes = useSettingsStore((state) => state.filterTypes);
    const setFilterTypes = useSettingsStore((state) => state.setFilterTypes);
    const filterCategories = useSettingsStore((state) => state.filterCategories);
    const setFilterCategories = useSettingsStore((state) => state.setFilterCategories);
    const filterMatchType = useSettingsStore((state) => state.filterMatchType);
    const setFilterMatchType = useSettingsStore((state) => state.setFilterMatchType);
    const filterByFacet = useSettingsStore((state) => state.filterByFacet);
    const setFilterByFacet = useSettingsStore((state) => state.setFilterByFacet);
    const currentProjectId = useProjectStore((state) => state.currentProjectId);

    // Only when no cards are passed in
    const cardsFromQuery = useLiveQuery(async () => {
        if (cards) return [];
        if (currentProjectId) {
            return await db.cards.where('projectId').equals(currentProjectId).toArray();
        }
        return [];
    }, [cards, currentProjectId]);

    const cardsFromDb = useMemo(() => cards ?? cardsFromQuery ?? [], [cards, cardsFromQuery]);

    const { types: rawAvailableTypes, categories: availableCategories } = useMemo(() => {
        if (!cardsFromDb || cardsFromDb.length === 0) return { types: [], categories: [] };
        return extractAvailableFilters(cardsFromDb);
    }, [cardsFromDb]);

    const availableTypes = useMemo(() => {
        const POKEMON_CARD_TYPES = ["Pokemon", "Trainer", "Energy"];
        return cfg.filters.energyType
            ? rawAvailableTypes.filter(t => POKEMON_CARD_TYPES.includes(t))
            : rawAvailableTypes;
    }, [cfg.filters.energyType, rawAvailableTypes]);

    const availableEnergyTypes = useMemo(() => {
        if (!cfg.filters.energyType || !cardsFromDb || cardsFromDb.length === 0) return [];
        const MTG_COLOR_CODES = new Set(["W", "U", "B", "R", "G", "C", "M"]);
        const types = new Set<string>();
        for (const card of cardsFromDb) {
            if (card.colors) {
                for (const c of card.colors) {
                    if (!MTG_COLOR_CODES.has(c)) types.add(c);
                }
            }
        }
        return Array.from(types).sort();
    }, [cfg.filters.energyType, cardsFromDb]);

    // The other filters of the game, with the values its cards have. A chosen value that no card has is listed too,
    // so that the user can remove it
    const declared = useMemo(() => {
        const filters = ownFilters(game);
        if (filters.length === 0) return [];
        const chosenOf = new Map(chosenOfGame(game, filterByFacet).map(({ filter, chosen }) => [filter, chosen]));
        const own = cardsFromDb.filter((card) => !card.linkedFrontId && gameOfCard(card, game.id) === game.id);
        return filters.flatMap((filter) => {
            const chosen = chosenOf.get(filter) ?? [];
            const values = [...new Set([...own.flatMap((card) => ownValuesOf(card, filter)), ...chosen])].sort(byDeclaredOrder(filter));
            return values.length > 0 ? [{ filter, values, chosen }] : [];
        });
    }, [game, filterByFacet, cardsFromDb]);

    const choose = (filter: Facet, values: string[]) => setFilterByFacet({ ...filterByFacet, [filterKey(game.id, filter.id)]: values });
    const wordOf = (filter: Facet, value: string) => (filter.options === "from-results" ? undefined : filter.options.find((option) => option.value === value)?.label) ?? value;

    const toggleManaCost = (cost: number) => {
        if (filterManaCost.includes(cost)) {
            setFilterManaCost(filterManaCost.filter((c) => c !== cost));
        } else {
            setFilterManaCost([...filterManaCost, cost]);
        }
    };

    const toggleColor = (color: string) => {
        if (filterColors.includes(color)) {
            setFilterColors(filterColors.filter((c) => c !== color));
        } else {
            setFilterColors([...filterColors, color]);
        }
    };

    const toggleType = (type: string) => {
        if (filterTypes.includes(type)) {
            setFilterTypes(filterTypes.filter((t) => t !== type));
        } else {
            setFilterTypes([...filterTypes, type]);
        }
    };

    const toggleCategory = (category: string) => {
        if (filterCategories.includes(category)) {
            setFilterCategories(filterCategories.filter((c) => c !== category));
        } else {
            setFilterCategories([...filterCategories, category]);
        }
    };

    const hasDeclaredChoice = declared.some(({ chosen }) => chosen.length > 0);
    const clearFilters = () => {
        setFilterManaCost([]);
        setFilterColors([]);
        setFilterTypes([]);
        setFilterCategories([]);
        if (hasDeclaredChoice) setFilterByFacet(withoutChosenOf(game, filterByFacet));
    };

    const hasActiveFilters = filterManaCost.length > 0 || filterColors.length > 0 || filterTypes.length > 0 || filterCategories.length > 0 || hasDeclaredChoice;

    const manaCosts = [0, 1, 2, 3, 4, 5, 6, 7];
    const colors: { id: "W" | "U" | "B" | "R" | "G" | "C" | "M"; label: string }[] = [
        { id: "W", label: "White" },
        { id: "U", label: "Blue" },
        { id: "B", label: "Black" },
        { id: "R", label: "Red" },
        { id: "G", label: "Green" },
        { id: "C", label: "Colorless" },
        { id: "M", label: "Multicolor" },
    ];

    return (
        <div className="space-y-3">
            <div className="space-y-2">
                <Label>Sort By</Label>
                <div className="flex gap-2">
                    <Select
                        className="flex-1"
                        value={sortInUse(game, sortBy)}
                        onChange={(e) => setSortBy(e.target.value)}
                    >
                        {cfg.sortOptions.map((opt) => {
                            if (opt.value === 'color' && cfg.filters.energyType && availableEnergyTypes.length === 0) return null;
                            return <option key={opt.value} value={opt.value}>{opt.label}</option>;
                        })}
                    </Select>
                    <Button
                        color="gray"
                        onClick={() => setSortOrder(sortOrder === "asc" ? "desc" : "asc")}
                        title={sortOrder === "asc" ? "Ascending" : "Descending"}
                    >
                        {sortOrder === "asc" ? <ArrowDown className="w-5 h-5" /> : <ArrowUp className="w-5 h-5" />}
                    </Button>
                </div>
            </div>

            <hr className="border-gray-200 dark:border-gray-600" />

            {cfg.filters.cardTypes && availableTypes.length > 0 && (
                <FilterSection id="cardTypes" title={facet("cardTypes")?.label ?? "Card Types"} activeCount={filterTypes.length} onClear={() => setFilterTypes([])}>
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(70px,1fr))] gap-1.5">
                        {availableTypes.map((type) => (
                            <Chip key={type} label={type} chosen={filterTypes.includes(type)} onToggle={() => toggleType(type)} />
                        ))}
                    </div>
                </FilterSection>
            )}

            {cfg.filters.categories && availableCategories.length > 0 && (
                <FilterSection id="deckCategories" title={facet("categories")!.label} activeCount={filterCategories.length} onClear={() => setFilterCategories([])}>
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(80px,1fr))] gap-1.5">
                        {availableCategories.map((cat) => (
                            <Chip key={cat} label={cat} chosen={filterCategories.includes(cat)} onToggle={() => toggleCategory(cat)} marked={!early} />
                        ))}
                    </div>
                </FilterSection>
            )}

            {cfg.filters.manaValue && (
                <FilterSection id="manaValue" title={facet("manaValue")!.label} activeCount={filterManaCost.length} onClear={() => setFilterManaCost([])}>
                    <div className="flex flex-wrap gap-1 my-1">
                        {manaCosts.map((cost) => (
                            <div
                                key={cost}
                                onClick={() => toggleManaCost(cost)}
                                className={`w-8 h-8 flex items-center justify-center rounded-full border cursor-pointer select-none transition-colors
                                    ${filterManaCost.includes(cost)
                                        ? "border-blue-500 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 font-bold"
                                        : "bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-600"
                                    }
`}
                            >
                                {cost === 7 ? "7+" : cost}
                            </div>
                        ))}
                    </div>
                </FilterSection>
            )}

            {cfg.filters.colors && (
                <FilterSection id="colors" title={facet("colors")!.label} activeCount={filterColors.length} onClear={() => setFilterColors([])}>
                    <div className="flex flex-wrap gap-2 my-1">
                        {colors.map((c) => (
                            <div
                                key={c.id}
                                onClick={() => toggleColor(c.id)}
                                className={`rounded-full cursor-pointer select-none transition-all
                                    ${filterColors.includes(c.id)
                                        ? "scale-110 opacity-100"
                                        : "opacity-50 hover:opacity-100 hover:scale-105 grayscale hover:grayscale-0"
                                    }`}
                                title={c.label}
                            >
                                <ManaIcon symbol={c.id} size={32} />
                            </div>
                        ))}
                    </div>
                </FilterSection>
            )}

            {/* Energy types are kept in the colour filter's state */}
            {cfg.filters.energyType && availableEnergyTypes.length > 0 && (
                <FilterSection id="energyType" title={facet("energyType")!.label} activeCount={filterColors.length} onClear={() => setFilterColors([])}>
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(72px,1fr))] gap-1.5">
                        {availableEnergyTypes.map((type) => (
                            <button
                                key={type}
                                onClick={() => toggleColor(type)}
                                className={`px-2.5 py-1 text-xs rounded-full transition-colors cursor-pointer select-none border
                                    ${filterColors.includes(type)
                                        ? "bg-yellow-500 text-white border-yellow-600"
                                        : "bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-200 dark:hover:bg-gray-600"
                                    }`}
                            >
                                {type}
                            </button>
                        ))}
                    </div>
                </FilterSection>
            )}

            {cfg.filters.matchType && <div className="flex items-center justify-between">
                <Label>{facet("matchType")!.label}</Label>
                <div className="flex bg-gray-200 dark:bg-gray-700 rounded-lg p-1">
                    <button
                        onClick={() => setFilterMatchType("partial")}
                        className={`px-3 py-1 text-xs rounded-md transition-colors ${filterMatchType === "partial"
                            ? "bg-white dark:bg-gray-600 shadow text-gray-900 dark:text-white"
                            : "text-gray-500 dark:text-gray-300 hover:text-gray-700 dark:hover:text-gray-200"
                            } `}
                    >
                        Partial
                    </button>
                    <button
                        onClick={() => setFilterMatchType("exact")}
                        className={`px-3 py-1 text-xs rounded-md transition-colors ${filterMatchType === "exact"
                            ? "bg-white dark:bg-gray-600 shadow text-gray-900 dark:text-white"
                            : "text-gray-500 dark:text-gray-300 hover:text-gray-700 dark:hover:text-gray-200"
                            } `}
                    >
                        Exact
                    </button>
                </div>
            </div>}

            {declared.map(({ filter, values, chosen }) => (
                <FilterSection key={filter.id} id={filterKey(game.id, filter.id)} title={filter.label} activeCount={chosen.length} onClear={() => choose(filter, [])}>
                    <div role="group" aria-label={filter.label} className="grid grid-cols-[repeat(auto-fit,minmax(70px,1fr))] gap-1.5">
                        {values.map((value) => (
                            <Chip
                                key={value}
                                label={wordOf(filter, value)}
                                chosen={chosen.includes(value)}
                                onToggle={() => choose(filter, chosen.includes(value) ? chosen.filter((other) => other !== value) : [...chosen, value])}
                                marked
                            />
                        ))}
                    </div>
                </FilterSection>
            ))}

            {hasActiveFilters && (
                <div className="pt-2">
                    <Button
                        size="sm"
                        color="light"
                        className="w-full"
                        onClick={clearFilters}
                    >
                        <X className="w-4 h-4 mr-2" />
                        Clear Filters
                    </Button>
                </div>
            )}
        </div >
    );
}
