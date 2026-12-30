import type { GameId, GameIdentity, PictureSourceInfo, SourceId } from "../types";

export const FAB: GameId = "fab";
export const FABRARY: SourceId = "fabrary";

export const PICTURES = "https://content.fabrary.net/cards/";

const site = { label: "FaBrary", url: "https://fabrary.net" };

const fabrary: PictureSourceInfo = {
    id: FABRARY,
    name: "FaBrary",
    site: site.url,
    goodFor: "Pictures of every printing. The bleed is added for you.",
    accent: "#a16207",
    needsServer: false,
    bleed: "none",
    group: "catalogue",
    hosts: ["content.fabrary.net"],
    owns: (address) => address.startsWith(PICTURES),
    pictureId: (url) => url,
    // Front "UPR009.webp", back "UPR009_BACK.webp"
    isSecondFace: (address) => /_BACK\.webp$/.test(address),
};

export const fabIdentity: GameIdentity = {
    id: FAB,
    name: "Flesh and Blood",
    knownAs: ["FaB"],
    kind: "catalogue",
    usualCardSize: "standard",
    sources: [fabrary],
    notices: {
        pictures: ["© Legend Story Studios. Pictures: ", site, "."],
        about: [
            "Deckcut is in no way affiliated with Legend Story Studios. Legend Story Studios®, Flesh and Blood™, and set names are trademarks of Legend Story Studios. "
            + "Flesh and Blood characters, cards, logos, and art are property of Legend Story Studios. © Legend Story Studios. Card data: ",
            { label: "@flesh-and-blood/cards", url: "https://www.npmjs.com/package/@flesh-and-blood/cards" },
            " by FaBrary, from ",
            { label: "the-fab-cube", url: "https://github.com/the-fab-cube/flesh-and-blood-cards" },
            ". Pictures: ", site, ".",
        ],
    },
};
