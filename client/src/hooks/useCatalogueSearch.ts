/**
 * Searches a game's catalogue. An answer that arrives after the query, game, language or choices
 * have changed is dropped. The previous answer stays on screen until the next one arrives
 * (`answered` tells which query it is for), so the list does not flash empty while typing.
 */
import { useEffect, useMemo, useState } from "react";
import { gameModule } from "@/games/registry";
import type { GameId, Printing } from "@/games/types";
import { useSettingsStore } from "@/store/settings";

export interface CatalogueSearchResult {
    prints: Printing[];
    /** The query `prints` answers; null when nothing has been answered */
    answered: string | null;
    isLoading: boolean;
    /** Whether the current query has been answered or has failed */
    hasSearched: boolean;
    /** Why the catalogue could not be asked; null when it answered */
    error: string | null;
}

export interface CatalogueSearchOptions {
    /** Search as the query changes (default: true) */
    autoSearch?: boolean;
    /** The chosen option of each search facet, by facet id */
    choices?: Readonly<Record<string, string>>;
}

/** Pause in typing before the catalogue is asked */
export const SEARCH_PAUSE_MS = 500;

/** By game, language, choices and query; kept while the app is open */
const answers = new Map<string, Printing[]>();

export function resetCatalogueSearchForTests(): void {
    answers.clear();
}

const NOTHING: Printing[] = [];

export function useCatalogueSearch(game: GameId, query: string, options: CatalogueSearchOptions = {}): CatalogueSearchResult {
    const { autoSearch = true, choices } = options;
    const lang = useSettingsStore((s) => s.globalLanguage ?? "en");
    const choicesKey = useMemo(
        () => Object.entries(choices ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([id, value]) => `${id}=${value}`).join("&"),
        [choices]
    );

    const [shown, setShown] = useState<{ query: string | null; prints: Printing[] }>({ query: null, prints: NOTHING });
    const [isLoading, setIsLoading] = useState(false);
    const [hasSearched, setHasSearched] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const typed = query.trim();
    /** Cache key; null for a query too short to search */
    const key = typed.length >= 2 ? `${game}|${lang}|${choicesKey}|${typed.toLowerCase()}` : null;
    const kept = key ? answers.get(key) : undefined;

    useEffect(() => {
        if (kept === undefined) return;
        setShown({ query, prints: kept });
        setHasSearched(true);
        setError(null);
        // `query` may differ only in case or spaces, which `key` ignores
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [kept, key]);

    useEffect(() => {
        if (typed) return;
        setShown({ query: null, prints: NOTHING });
        setHasSearched(false);
        setError(null);
    }, [typed]);

    useEffect(() => {
        if (!autoSearch || kept !== undefined || !typed) return;
        const catalogue = gameModule(game).catalogue;
        const controller = new AbortController();
        let asking = false;

        const search = async () => {
            if (!catalogue?.search || !key) {
                setShown({ query, prints: NOTHING });
                return;
            }
            // Query still being typed: keep the current answer on screen
            if (catalogue.unfinished?.(query)) return;
            asking = true;
            setIsLoading(true);
            setError(null);
            try {
                const prints = await catalogue.search(query, {
                    lang,
                    options: {},
                    preferredSets: [],
                    signal: controller.signal,
                    choices: choicesKey ? choices : undefined,
                });
                if (controller.signal.aborted) return;
                answers.set(key, prints);
                setShown({ query, prints });
                setHasSearched(true);
            } catch (failure) {
                if (controller.signal.aborted || (failure instanceof Error && failure.name === "AbortError")) return;
                // Not cached, so the same search can be retried
                setError(failure instanceof Error ? failure.message : String(failure));
                setShown({ query, prints: NOTHING });
                setHasSearched(true);
            } finally {
                if (!controller.signal.aborted) setIsLoading(false);
            }
        };

        const timer = setTimeout(() => void search(), SEARCH_PAUSE_MS);
        return () => {
            clearTimeout(timer);
            controller.abort();
            if (asking) setIsLoading(false);
        };
        // `query` and `choices` are covered by `key` and `choicesKey`
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [game, lang, key, choicesKey, autoSearch, kept, typed === ""]);

    return { prints: shown.prints, answered: shown.query, isLoading, hasSearched, error };
}
