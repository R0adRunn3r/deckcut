import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { BulkState, GameId } from "@/games/types";
import { useSiteReach } from "@/games/availability";
import { gameModule } from "@/games/registry";
import { picturesLoadOn } from "./format";

export function useCanFetch(game: GameId): boolean {
    return picturesLoadOn(useSiteReach(), gameModule(game));
}

/** State of the game's card list download; null for a game that fetches card by card. */
export function useCardListState(game: GameId): BulkState | null {
    const bulk = gameModule(game).catalogue?.bulk;
    const subscribe = useCallback((changed: () => void) => bulk?.subscribe(changed) ?? (() => undefined), [bulk]);
    // state() may return a new object on every call, so snapshots are compared as text
    const text = useSyncExternalStore(subscribe, () => (bulk ? JSON.stringify(bulk.state()) : null));
    return useMemo(() => (text === null ? null : (JSON.parse(text) as BulkState)), [text]);
}
