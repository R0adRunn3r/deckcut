/** The sets of a game's catalogue. Empty while loading and for games without a set list. */
import { useEffect, useMemo, useState } from "react";
import { gameModule } from "@/games/registry";
import type { GameId, SetInfo } from "@/games/types";

const SETS_LANGUAGE = "en";

export interface CatalogueSets {
    sets: readonly SetInfo[];
    byId: ReadonlyMap<string, SetInfo>;
    isLoading: boolean;
}

const NONE: readonly SetInfo[] = [];

export function useCatalogueSets(game: GameId, enabled = true): CatalogueSets {
    const [answer, setAnswer] = useState<{ game: GameId; sets: readonly SetInfo[] } | null>(null);
    const [isLoading, setIsLoading] = useState(false);

    useEffect(() => {
        const catalogue = gameModule(game).catalogue;
        if (!enabled || !catalogue?.sets) return;
        let left = false;
        setIsLoading(true);
        catalogue.sets(SETS_LANGUAGE).then(
            (sets) => { if (!left) setAnswer({ game, sets }); },
            (error: unknown) => { if (!left) console.error("Failed to load the sets", error); },
        ).finally(() => { if (!left) setIsLoading(false); });
        return () => {
            left = true;
        };
    }, [game, enabled]);

    // Ignores the answer for a previous game
    const sets = answer?.game === game ? answer.sets : NONE;
    const byId = useMemo(() => new Map(sets.map((set) => [set.id, set])), [sets]);
    return { sets, byId, isLoading };
}
