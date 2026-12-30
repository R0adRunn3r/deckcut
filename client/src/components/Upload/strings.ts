/** Texts for reading and importing a list. None names a game or a site: the names come from the games' modules. */
import { orList } from "../Games/strings";

const quoted = (text: string) => `“${text}”`;

/** "A, B and C"; with `more`, "A, B, C and 4 more" */
function andList(items: readonly string[], more: number): string {
    const all = more > 0 ? [...items, `${more} more`] : items;
    return all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all[all.length - 1]}` : all[0] ?? "";
}

export const importSummaryStrings = {
    /** Copies count: four of one card are four cards */
    cardsNotFound: (count: number) => (count === 1 ? "One card was not found." : `${count} cards were not found.`),
    cardsToChoose: (count: number) => (count === 1 ? "One card is waiting for your choice." : `${count} cards are waiting for your choice.`),
    /** @param shown the first lines, when there are too many to name */
    leftOut: (shown: readonly string[], count: number) =>
        count === 1
            ? `One line was left out: ${quoted(shown[0])}.`
            : `${count} lines were left out: ${andList(shown.map(quoted), count - shown.length)}.`,
    corrected: (shown: readonly { asked: string; name: string }[], count: number) =>
        count === 1
            ? `${quoted(shown[0].asked)} was read as ${quoted(shown[0].name)}.`
            : `${count} names were corrected: ${andList(shown.map(({ asked, name }) => `${quoted(asked)} is ${quoted(name)}`), count - shown.length)}.`,
    /** @param shown the cards as the user wrote them */
    printingsNotFound: (shown: readonly string[], count: number) =>
        count === 1
            ? `The printing ${quoted(shown[0])} was not found, so another one was used.`
            : `${count} printings were not found, so others were used: ${andList(shown.map(quoted), count - shown.length)}.`,
};

/** For lines whose catalogue could not be reached. `reason` names it ("Could not reach …") */
export const unreachedStrings = {
    /** @param isWhole no line of the list was answered */
    inBox: (reason: string, isWhole: boolean) =>
        `${reason} ${isWhole ? "Your list is still in the box" : "The lines that got no answer are still in the box"}: press Fetch Cards to try again.`,
    fromLink: (reason: string, cards: number) =>
        `${reason} ${cards === 1 ? "One card is" : `${cards} cards are`} still to be fetched: press Import Deck to try again.`,
};

export const listLinkStrings = {
    /** @param sites names of the sites that can be reached */
    unknown: (sites: readonly string[]) =>
        sites.length > 0
            ? `Lists can't be read from this link. Paste the list itself, or a list link from ${orList(sites)}.`
            : "Lists can't be read from this link. Paste the list itself.",
    notHere: (site: string) => `Lists from ${site} can't be read here. Paste the list itself.`,
    notFound: (site: string) => `The list was not found at ${site}. It may be private or deleted.`,
    empty: "No cards found in deck. The deck may be empty.",
    failed: "Failed to fetch deck",
};
