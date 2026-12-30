/** Texts for a card that awaits a choice among several, in one module so that a translation can replace them. */
import type { Choices } from "@/games/types";

export const chooseStrings = {
    /** `asked`: the name as the user wrote it */
    above: (why: Choices["why"], cards: number, asked: string) =>
        why === "none-exact" ? `No card is exactly “${asked}”. ${cards === 1 ? "This comes" : "These come"} closest.`
            : cards === 1 ? "One card has this name." : `${cards} cards have this ${why === "same-number" ? "number" : "name"}. Choose one.`,
    nothing: "No cards to choose from. Search for a different card.",
    alsoFor: (others: number, asked: string) =>
        others === 1 ? `Also for the other card waiting for “${asked}”` : `Also for the other ${others} cards waiting for “${asked}”`,
};
