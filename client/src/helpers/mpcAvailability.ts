import { ImageSource, type CardOption } from "../../../shared/types";

export function isMpcCard(card: Pick<CardOption, "source">): boolean {
    return card.source === ImageSource.MPC;
}

export function hasMpcCards(cards: ReadonlyArray<Pick<CardOption, "source">>): boolean {
    return cards.some(isMpcCard);
}

/** MPC Autofill needs the server, but its options still apply to MPC cards that are already in the project. */
export function showMpcOptions(serverAvailable: boolean, projectHasMpcCards: boolean): boolean {
    return serverAvailable || projectHasMpcCards;
}
