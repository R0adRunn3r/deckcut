import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
    searchMpcIdentifiers,
    fetchMpcCardDetails,
    fetchPrebuiltCardbacks,
    type MpcAutofillCard
} from "@/helpers/mpcAutofillApi";
import { buildMpcSearchParams, TOKEN_TYPE_COLLISIONS, type MpcCardType } from "@/helpers/tokenQueryUtils";
import { parseMpcCardName } from "@/helpers/mpcUtils";
import { useSettingsStore, useUserPreferencesStore } from "@/store";

export interface MpcFilterState {
    minDpi: number;
    sourceFilters: Set<string>;
    tagFilters: Set<string>;
    sortBy: "name" | "dpi" | "source";
    sortDir: "asc" | "desc";
    fuzzySearch: boolean;
}

export interface MpcSearchResult {
    cards: MpcAutofillCard[];
    filteredCards: MpcAutofillCard[];
    /** Number of matches before filtering */
    totalCards: number;
    isLoading: boolean;
    hasMore: boolean;
    error: Error | null;
    hasSearched: boolean;
    lastSearchedName: string;
    hasResults: boolean;
    filters: MpcFilterState;
    /** Sources of the results and the favourites */
    sources: { name: string; hasResults: boolean }[];
    /** Tags of the results and the favourites */
    tags: { name: string; hasResults: boolean }[];
    groupedBySource: Map<string, MpcAutofillCard[]> | null;
    setMinDpi: (dpi: number) => void;
    setSourceFilters: React.Dispatch<React.SetStateAction<Set<string>>>;
    setTagFilters: React.Dispatch<React.SetStateAction<Set<string>>>;
    setSortBy: (sort: "name" | "dpi" | "source") => void;
    setSortDir: (dir: "asc" | "desc") => void;
    toggleSource: (source: string) => void;
    toggleTag: (tag: string) => void;
    toggleDpi: (dpi: number) => void;
    clearFilters: () => void;
    activeFilterCount: number;
}

export interface UseMpcSearchOptions {
    autoSearch?: boolean;
    /** For detecting tokens by type line */
    cardData?: { type_line?: string };
    /** Detected when absent */
    cardType?: MpcCardType;
    /** Name of the picture source, for error messages */
    sourceName?: string;
    /**
     * Keep the previous results on screen until the next search is answered, so the list does not flash
     * empty while typing. Turn off where the query is the card itself: another card's pictures are then never returned.
     */
    keepPrevious?: boolean;
}

/** Pause in typing before the source is asked */
const SEARCH_PAUSE_MS = 500;

interface MpcAnswer {
    /** Card type and words searched for */
    about: string;
    /** `about` plus the kind of match */
    question: string;
    ids: string[];
    cards: MpcAutofillCard[];
    error: Error | null;
}

const NO_CARDS: MpcAutofillCard[] = [];
const NO_IDS: string[] = [];

export function useMpcSearch(
    query: string,
    options: UseMpcSearchOptions = {}
): MpcSearchResult {
    const { autoSearch = true, cardData, cardType: overrideCardType, sourceName, keepPrevious = true } = options;

    const preferences = useUserPreferencesStore(s => s.preferences);
    const favoriteMpcSources = useMemo(() => preferences?.favoriteMpcSources ?? [], [preferences?.favoriteMpcSources]);
    const favoriteMpcTags = useMemo(() => preferences?.favoriteMpcTags ?? [], [preferences?.favoriteMpcTags]);
    const favoriteMpcDpi = preferences?.favoriteMpcDpi ?? null;
    const favoriteMpcSort = preferences?.favoriteMpcSort ?? null;

    const mpcFuzzySearch = useSettingsStore(s => s.mpcFuzzySearch);

    // Without words, all card backs can still be browsed. isCollision: both a card and a token have this name.
    const isCardbackBrowse = !query?.trim() && overrideCardType === 'CARDBACK';
    const typeLine = cardData?.type_line;
    const wanted = useMemo(() => {
        if (!isCardbackBrowse && !query?.trim()) return null;
        const { query: words, cardType: detectedType } = buildMpcSearchParams(query, typeLine ? { type_line: typeLine } : undefined);
        const cardType = overrideCardType ?? detectedType;
        return { words, cardType, isCollision: TOKEN_TYPE_COLLISIONS.has(words.toLowerCase()) && cardType === 'CARD' };
    }, [isCardbackBrowse, query, typeLine, overrideCardType]);
    const about = wanted ? `${wanted.cardType}|${wanted.isCollision ? "both" : "one"}|${wanted.words}` : null;
    const question = about !== null ? `${mpcFuzzySearch ? "fuzzy" : "exact"}|${about}` : null;

    const [answer, setAnswer] = useState<MpcAnswer | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const shown = answer && (answer.about === about || (keepPrevious && about !== null)) ? answer : null;
    const cards = shown?.cards ?? NO_CARDS;
    const allIdentifiers = shown?.ids ?? NO_IDS;
    const error = shown?.error ?? null;
    const hasSearched = shown !== null;
    const hasMore = allIdentifiers.length > cards.length;

    const [minDpi, setMinDpi] = useState<number>(() => favoriteMpcDpi ?? 800);
    const [sourceFilters, setSourceFilters] = useState<Set<string>>(() => new Set(favoriteMpcSources));
    const [tagFilters, setTagFilters] = useState<Set<string>>(() => new Set(favoriteMpcTags));
    const [sortBy, setSortByInternal] = useState<"name" | "dpi" | "source">(() => favoriteMpcSort ?? "dpi");
    const getDefaultSortDir = (sort: "name" | "dpi" | "source") => sort === "dpi" ? "desc" : "asc";
    const [sortDir, setSortDir] = useState<"asc" | "desc">(() => getDefaultSortDir(favoriteMpcSort ?? "dpi"));

    const setSortBy = (sort: "name" | "dpi" | "source") => {
        setSortByInternal(sort);
        setSortDir(getDefaultSortDir(sort));
    };

    const lastSearchedName = useRef<string>("");
    /** The question `answer` belongs to */
    const answeredQuestion = useRef<string | null>(null);

    useEffect(() => {
        if (!wanted || !question || !about) {
            if (autoSearch && answeredQuestion.current !== null) {
                answeredQuestion.current = null;
                lastSearchedName.current = "";
                setAnswer(null);
            }
            return;
        }
        if (answeredQuestion.current === question) return;
        // Same words, only the kind of match changed
        const sameWords = !!answeredQuestion.current?.endsWith(`|${about}`);
        if (!autoSearch && !isCardbackBrowse && !sameWords) return;

        let left = false;
        const ask = async (): Promise<{ ids: string[]; details: Record<string, MpcAutofillCard> }> => {
            if (isCardbackBrowse) {
                const details = await fetchPrebuiltCardbacks();
                return { ids: Object.keys(details), details };
            }
            const ids = wanted.isCollision
                ? (await Promise.all([
                    searchMpcIdentifiers(wanted.words, 'TOKEN', mpcFuzzySearch),
                    searchMpcIdentifiers(wanted.words, 'CARD', mpcFuzzySearch),
                ])).flat()
                : await searchMpcIdentifiers(wanted.words, wanted.cardType, mpcFuzzySearch);
            return { ids, details: left || ids.length === 0 ? {} : await fetchMpcCardDetails(ids) };
        };
        const search = async () => {
            setIsLoading(true);
            const found: MpcAnswer = { about, question, ids: NO_IDS, cards: NO_CARDS, error: null };
            try {
                const { ids, details } = await ask();
                found.ids = ids;
                found.cards = ids
                    .map(id => details[id])
                    .filter(Boolean)
                    .map(card => ({ ...card, name: parseMpcCardName(card.name, card.name) }));
            } catch (err) {
                if (!left) console.error("MPC search error:", err);
                found.error = err instanceof Error ? err : new Error(sourceName ? `Failed to search ${sourceName}` : "The search failed");
            }
            if (left) return;
            answeredQuestion.current = question;
            lastSearchedName.current = query;
            setAnswer(found);
            setIsLoading(false);
        };

        // The pause is only for words still being typed
        const timer = isCardbackBrowse || sameWords ? undefined : setTimeout(() => void search(), SEARCH_PAUSE_MS);
        if (timer === undefined) void search();
        return () => {
            left = true;
            clearTimeout(timer);
            setIsLoading(false);
        };
        // `wanted` and `query` are covered by `question`
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [question, autoSearch]);

    const filteredCards = useMemo(() => {
        let filtered = cards;

        if (minDpi > 0) {
            filtered = filtered.filter(c => (c.dpi || 0) >= minDpi);
        }

        if (sourceFilters.size > 0) {
            filtered = filtered.filter(c => sourceFilters.has(c.sourceName));
        }

        if (tagFilters.size > 0) {
            filtered = filtered.filter(c =>
                c.tags?.some(tag => tagFilters.has(tag))
            );
        }

        filtered = [...filtered].sort((a, b) => {
            let cmp = 0;
            if (sortBy === "dpi") {
                cmp = (a.dpi || 0) - (b.dpi || 0);
            } else if (sortBy === "name") {
                cmp = a.name.localeCompare(b.name);
            } else if (sortBy === "source") {
                cmp = a.sourceName.localeCompare(b.sourceName);
            }
            return sortDir === "asc" ? cmp : -cmp;
        });

        // Favourites are pinned to the top in CardArtContent

        return filtered;
    }, [cards, minDpi, sourceFilters, tagFilters, sortBy, sortDir]);

    const sources = useMemo(() => {
        const sourcesInResults = new Set(cards.map(c => c.sourceName));
        const allSources = new Set([...sourcesInResults, ...favoriteMpcSources]);
        return Array.from(allSources)
            .map(name => ({ name, hasResults: sourcesInResults.has(name) }))
            .sort((a, b) => {
                const aFav = favoriteMpcSources.includes(a.name);
                const bFav = favoriteMpcSources.includes(b.name);
                if (aFav && !bFav) return -1;
                if (!aFav && bFav) return 1;
                return a.name.localeCompare(b.name);
            });
    }, [cards, favoriteMpcSources]);

    const tags = useMemo(() => {
        const tagsInResults = new Set(cards.flatMap(c => c.tags || []));
        const allTags = new Set([...tagsInResults, ...favoriteMpcTags]);
        return Array.from(allTags)
            .map(name => ({ name, hasResults: tagsInResults.has(name) }))
            .sort((a, b) => {
                const aFav = favoriteMpcTags.includes(a.name);
                const bFav = favoriteMpcTags.includes(b.name);
                if (aFav && !bFav) return -1;
                if (!aFav && bFav) return 1;
                return a.name.localeCompare(b.name);
            });
    }, [cards, favoriteMpcTags]);

    // Always computed, so it is ready when grouping is switched on
    const groupedBySource = useMemo(() => {
        const groups = new Map<string, MpcAutofillCard[]>();
        for (const card of filteredCards) {
            const existing = groups.get(card.sourceName) || [];
            existing.push(card);
            groups.set(card.sourceName, existing);
        }
        return groups;
    }, [filteredCards]);

    const toggleSource = useCallback((source: string) => {
        setSourceFilters(prev => {
            const next = new Set(prev);
            if (next.has(source)) next.delete(source);
            else next.add(source);
            return next;
        });
    }, []);

    const toggleTag = useCallback((tag: string) => {
        setTagFilters(prev => {
            const next = new Set(prev);
            if (next.has(tag)) next.delete(tag);
            else next.add(tag);
            return next;
        });
    }, []);

    const toggleDpi = useCallback((dpi: number) => {
        const thresholds = [1400, 1200, 1000, 800, 600];
        const roundedDpi = thresholds.find(t => dpi >= t) ?? 0;
        setMinDpi(prev => prev === roundedDpi ? 0 : roundedDpi);
    }, []);

    const clearFilters = useCallback(() => {
        setMinDpi(0); // any DPI
        setSourceFilters(new Set());
        setTagFilters(new Set());
    }, []);

    const activeFilterCount = useMemo(() => {
        let count = 0;
        if (sourceFilters.size > 0) count += sourceFilters.size;
        if (tagFilters.size > 0) count += tagFilters.size;
        const defaultDpi = favoriteMpcDpi ?? 800;
        if (minDpi > 0 && minDpi !== defaultDpi) count += 1;
        return count;
    }, [sourceFilters, tagFilters, minDpi, favoriteMpcDpi]);

    return {
        cards,
        filteredCards,
        totalCards: allIdentifiers.length,
        isLoading,
        hasMore,
        error,
        hasSearched,
        lastSearchedName: lastSearchedName.current,
        hasResults: allIdentifiers.length > 0,
        filters: {
            minDpi,
            sourceFilters,
            tagFilters,
            sortBy,
            sortDir,
            fuzzySearch: mpcFuzzySearch,
        },
        sources,
        tags,
        groupedBySource,
        setMinDpi,
        setSourceFilters,
        setTagFilters,
        setSortBy,
        setSortDir,
        toggleSource,
        toggleTag,
        toggleDpi,
        clearFilters,
        activeFilterCount,
    };
}
