import type { GameId, GameIdentity, PictureSourceInfo, SourceId } from "../types";

export const YUGIOH: GameId = "yugioh";
export const YGOPRODECK: SourceId = "ygoprodeck";

const PICTURES = "images.ygoprodeck.com";
const SITE = "https://ygoprodeck.com";

const ygoprodeck: PictureSourceInfo = {
    id: YGOPRODECK,
    name: "YGOPRODeck",
    site: SITE,
    goodFor: "One clean English picture of every card, and of every other artwork it has.",
    accent: "#b45309",
    needsServer: false,
    bleed: "none",
    group: "catalogue",
    hosts: [PICTURES],
    owns: (address) => address.startsWith(`https://${PICTURES}/`),
    pictureId: (url) => url,
    // The source asks clients to download each picture once, keep it, and not hotlink
    relay: [{ host: PICTURES, path: "^/images/cards(_small)?/[0-9]{3,9}\\.jpg$", gives: "picture", keep: "once", maxBytes: 3_000_000 }],
};

export const yugiohIdentity: GameIdentity = {
    id: YUGIOH,
    name: "Yu-Gi-Oh!",
    knownAs: ["Yu-Gi-Oh", "Yugioh", "YuGiOh", "YGO"],
    kind: "catalogue",
    usualCardSize: "japanese",
    sources: [ygoprodeck],
    notices: {
        pictures: ["© Konami. Not affiliated with or endorsed by Konami. Pictures: ", { label: "YGOPRODeck", url: SITE }, "."],
        about: [
            "Card data and images: ", { label: "YGOPRODeck", url: SITE },
            ". Yu-Gi-Oh! is © and ™ Konami Digital Entertainment / 4K Media. Deckcut is not affiliated with or endorsed by Konami or YGOPRODeck.",
        ],
    },
};
