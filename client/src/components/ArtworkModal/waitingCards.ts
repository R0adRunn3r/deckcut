import { db } from "@/db";
import { gameOfCard, projectGameOf } from "@/games/legacy";
import { useSettingsStore } from "@/store/settings";
import type { CardOption } from "../../../../shared/types";

/**
 * Whether a card awaits the same choice as another (CardOption.awaitsChoice): the same text was asked for,
 * in the same game and project. Never true for a card that has a picture.
 */
export function waitsWith(card: CardOption, other: CardOption): boolean {
    const projectGame = projectGameOf(useSettingsStore.getState());
    return !!card.awaitsChoice && !card.imageId && !card.linkedFrontId && card.name === other.name
        && card.projectId === other.projectId && gameOfCard(card, projectGame) === gameOfCard(other, projectGame);
}

export async function othersWaitingWith(card: CardOption): Promise<CardOption[]> {
    if (!card.awaitsChoice) return [];
    return db.cards.where("name").equals(card.name).filter((other) => other.uuid !== card.uuid && waitsWith(other, card)).toArray();
}
