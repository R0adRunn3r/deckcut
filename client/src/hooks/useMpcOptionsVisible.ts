import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/db";
import { useProjectStore } from "@/store/projectStore";
import { useServerFeatures } from "@/store/serverStatus";
import { hasMpcCards, isMpcCard, showMpcOptions } from "@/helpers/mpcAvailability";
import type { CardOption } from "../../../shared/types";

/**
 * True when a server is reachable or the open project holds MPC cards.
 * Pass the project's cards when available; otherwise they are looked up in the database.
 */
export function useMpcOptionsVisible(cards?: ReadonlyArray<Pick<CardOption, "source">>): boolean {
    const serverAvailable = useServerFeatures();
    const projectId = useProjectStore((s) => s.currentProjectId);
    const hasCardList = cards !== undefined;
    const fromCards = useMemo(() => (cards ? hasMpcCards(cards) : false), [cards]);

    const fromDb = useLiveQuery(async () => {
        if (hasCardList || serverAvailable || !projectId) return false;
        const first = await db.cards.where("projectId").equals(projectId).filter(isMpcCard).first();
        return !!first;
    }, [hasCardList, serverAvailable, projectId], false);

    return showMpcOptions(serverAvailable, cards ? fromCards : !!fromDb);
}
