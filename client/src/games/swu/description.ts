import type { GameId, GameIdentity, PictureSourceInfo, SourceId } from "../types";

export const SWU: GameId = "swu";
export const SWUAPI: SourceId = "swuapi";

/** 716 x 1000 px, with small copies. */
export const LARGE = "https://cdn.svc.asmodee.net/production-payload-swu/card_medias/";
/** 286 x 400 px: for tokens, and for printings newer than data/pictures.json. */
export const SMALL = "https://cdn.starwarsunlimited.com/";

const BACK = "/back";

/**
 * The fragment, which is never sent, holds the printing and the face: a card and its foil can share
 * a file, and file names do not identify backs. Most small file names begin with a slash.
 */
export function pictureAddress(file: string, print: string, face: number, size: "large" | "small"): string {
    return `${size === "large" ? LARGE : SMALL}${file.split("/").map(encodeURIComponent).join("/")}#${print}${face > 0 ? BACK : ""}`;
}

const DATA_LINK = { label: "SWUAPI", url: "https://swuapi.com" };

export const swuapi: PictureSourceInfo = {
    id: SWUAPI,
    name: DATA_LINK.label,
    site: DATA_LINK.url,
    goodFor: "The publisher's own English pictures of every printing, promos included. The bleed is added for you.",
    accent: "#0369a1",
    needsServer: false,
    bleed: "none",
    group: "catalogue",
    hosts: [LARGE, SMALL].map((place) => new URL(place).hostname),
    // Not by hostname: the first host also serves other games
    owns: (address) => address.startsWith(LARGE) || address.startsWith(SMALL),
    pictureId: (url) => url,
    isSecondFace: (address) => address.endsWith(BACK),
    // Some leader and base files are landscape, others upright with the card's top at the left: this matches the latter
    turnsLandscape: 270,
};

export const swuIdentity: GameIdentity = {
    id: SWU,
    name: "Star Wars: Unlimited",
    knownAs: ["Star Wars Unlimited", "Star Wars", "SWU"],
    kind: "catalogue",
    usualCardSize: "standard",
    sources: [swuapi],
    notices: {
        pictures: ["Cards and pictures © & ™ Lucasfilm Ltd.; game by Fantasy Flight Games. Not affiliated with or endorsed by them. Card data: ", DATA_LINK, "."],
        about: [
            "Star Wars: Unlimited cards and images © & ™ Lucasfilm Ltd.; game by Fantasy Flight Games. "
            + "Deckcut is not affiliated with or endorsed by Lucasfilm, Disney, Fantasy Flight Games or Asmodee. Card data: ", DATA_LINK, ".",
        ],
    },
};
