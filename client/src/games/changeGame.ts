import { db } from "@/db";
import { usePdfExportStore } from "@/store/pdfExport";
import { useSettingsStore } from "@/store/settings";
import { useProjectStore } from "@/store/projectStore";
import type { CardOption } from "../../../shared/types";
import type { GameId } from "./types";
import { explicitGameOf, projectGameOf } from "./legacy";
import { gameModule } from "./registry";

/**
 * Writes the game, and the real source of the picture, on every card that names no game. Such cards follow the project's
 * game, so this must run before it changes. It stores what they already read as, so it is not part of the undo step.
 * Returns how many cards were written.
 */
export async function stampCardsWithoutGame(projectId: string, projectGame: GameId): Promise<number> {
    const cards = await db.cards.where("projectId").equals(projectId).toArray();
    const byUuid = new Map(cards.map((card) => [card.uuid, card]));
    const updates: { key: string; changes: Partial<CardOption> }[] = [];
    for (const card of cards) {
        if (card.game) continue;
        const front = card.linkedFrontId ? byUuid.get(card.linkedFrontId) : undefined;
        const { game, source } = explicitGameOf(card, projectGame, front);
        updates.push({ key: card.uuid, changes: source !== undefined && source !== card.source ? { game, source } : { game } });
    }
    if (updates.length > 0) await db.cards.bulkUpdate(updates);
    return updates.length;
}

let changes: Promise<void> = Promise.resolve();

/**
 * Changes the open project's game. Calls are queued and run in order. If another project opens while the cards are being
 * written, the game is not changed.
 */
export function changeGame(game: GameId): Promise<void> {
    const change = changes.then(() => changeGameNow(game));
    changes = change.catch(() => undefined);
    return change;
}

async function changeGameNow(game: GameId): Promise<void> {
    const projectId = useProjectStore.getState().currentProjectId;
    const previous = projectGameOf(useSettingsStore.getState());
    if (!game || game === previous) return;

    if (projectId) {
        try {
            await stampCardsWithoutGame(projectId, previous);
        } catch (error) {
            // The game still changes; unwritten cards whose picture does not tell their game (uploads, failed lookups)
            // follow the project to the new one
            console.error("[Games] Could not write the game on the project's cards:", error);
        }
        if (useProjectStore.getState().currentProjectId !== projectId) return;
    }
    useSettingsStore.getState().setGame(game);
    usePdfExportStore.getState().dismiss();
    // Preloaded, because cards are likely added next. The interface reads a failure from the catalogue's own state.
    gameModule(game).catalogue?.bulk?.load().catch(() => undefined);
}
