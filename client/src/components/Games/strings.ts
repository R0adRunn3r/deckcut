// No text here names a game or a picture service: names come from the game modules.

export const gameListStrings = {
    /** Under the user's own game */
    ownLine: "Built from your own pictures",
    /** Heading of the games that have card search */
    catalogueGroup: "Card search",
    noPictures: "Its pictures can't be loaded on this site",
    find: "Find a game",
    noMatch: (text: string, ownGame: string) => `No game matches “${text}”. For anything else, choose ${ownGame}.`,
};

export const pictureSourceStrings = {
    /** Followed by the source's name */
    pictures: "Pictures:",
    /** For screen readers */
    changeSource: (source: string) => `Pictures from ${source}. Change source`,
    /** For screen readers */
    openSite: (source: string) => `Pictures from ${source}, opens its site`,
    menuTitle: "Where the pictures come from",
    /** `usable`: number of sources that work on this site */
    menuFooter: (usable: number) =>
        usable < 2
            ? "Remembered for this game."
            : usable === 2
                ? "Remembered for this game. A single card can still take its picture from either, in its artwork window."
                : "Remembered for this game. A single card can still take its picture from any of them, in its artwork window.",
    needsServer: "Needs the Deckcut server, which is not available here.",
    needsRelay: "Needs a picture relay, which is not set up here.",
};

export const addCardsStrings = {
    heading: "Add Cards",
    /** Replaces the list box for a game with no card search */
    noSearch: "Your own game has no card search. Add your pictures with Upload Images, or drop them anywhere on the page: each picture becomes a card.",
    /** For a game whose module gives no placeholder */
    placeholder: "One card per line, with how many:\n3 Card name\n1 Another card",
};

/** For games whose card list is a single download */
export const cardListStrings = {
    loading: "Loading the card list…",
    percent: (percent: number) => `${percent}%`,
    failed: "The card list could not be loaded.",
    again: "Try again",
    noPictures: "This game's pictures come through a relay this site doesn't have, so its cards can't be fetched here. You can still add your own pictures.",
};

export const pictureFailureStrings = {
    onCard: "The picture could not be loaded",
    again: "Try again",
    count: (cards: number) => (cards === 1 ? "The picture of one card could not be loaded." : `The pictures of ${cards} cards could not be loaded.`),
};

/** Why a card has no picture: shown on the page, printed in its place and used in export messages */
export const noPictureStrings = {
    waiting: "Waiting for your choice",
    /** Any other error is shown as the source worded it */
    lookupError: (error: string) => (/not found/i.test(error) ? "not found" : error),
    /** The card is still being looked up, or has nothing to show */
    none: "No picture yet",
    notRendered: "The card could not be rendered",
    /** For the export of image files */
    noFile: (cards: number) => (cards === 1 ? "One card has no picture, so there is no file for it." : `${cards} cards have no picture, so there are no files for them.`),
};

export const aboutGamesStrings = {
    heading: "Games and their sources",
};

export const gameChangeStrings = {
    sizeChanged: (cards: number, size: string) =>
        cards === 1
            ? `The card already here now prints at ${size}, this game's usual size.`
            : `The ${cards} cards already here now print at ${size}, this game's usual size.`,
    keep: (size: string) => `Keep ${size}`,
    close: "Close this notice",
    /** For screen readers, after "Keep" */
    sizeAgain: (size: string) => `Card size is ${size} again.`,
    doesNotFit: (usual: string, problem: string, size: string) =>
        `This game's cards are usually ${usual}, ${problem}. The card size stays ${size}.`,
    tooWide: (page: string, max: string, bleed: boolean) => `too wide for ${page}: at most ${max}${bleed ? " with this bleed" : ""}`,
    tooTall: (page: string, max: string, bleed: boolean) => `too tall for ${page}: at most ${max}${bleed ? " with this bleed" : ""}`,
    tooLarge: (page: string, bleed: boolean) => `too large for ${page}${bleed ? " with this bleed" : ""}`,
};

export const tipStrings = {
    heading: "Tips:",
    changeArt: (mobile: boolean) => `To change a card art - ${mobile ? "tap" : "click"} it`,
    move: (mobile: boolean) => `To move a card - ${mobile ? "long press and drag" : "just drag it"}`,
    duplicate: (mobile: boolean) => `To duplicate or delete a card - ${mobile ? "double tap" : "right click"} it`,
    anyPicture: "You can upload any picture: your own designs, scans or downloads",
    drop: "Drop images anywhere or paste them to add cards",
    /** Site names go between `before` and `after` */
    listLinks: { before: "Import a list from ", after: " to filter by its sections" },
};

export const deckLinkStrings = {
    /** Worded so that no article ("a"/"an") has to agree with the site's name */
    notThisSite: (site: string) => `This is not a list link from ${site}.`,
    pasteFrom: (sites: string) => `Paste a list link from ${sites}.`,
    tooltip: { before: "Paste a list link from ", after: " to import its cards with their sections" },
    placeholder: "Paste a list link…",
};

/** "A", "A or B", "A, B or C" */
export function orList(names: readonly string[]): string {
    if (names.length <= 1) return names[0] ?? "";
    return `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

export const emptyPreviewStrings = {
    list: (mobile: boolean) =>
        mobile ? "Enter a decklist or upload files in the upload tab to get started" : "Enter a decklist or upload files to the left to get started",
    /** For a game with no card search */
    pictures: (mobile: boolean) =>
        mobile ? "Upload your pictures in the upload tab to get started" : "Upload your pictures on the left, or drop them here, to get started",
};
