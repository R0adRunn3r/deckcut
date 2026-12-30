import type { GameId, GameIdentity, PictureSourceInfo, SourceId } from "../types";

export const LORCANA: GameId = "lorcana";
export const LORCAST: SourceId = "lorcast";

const HOST = "cards.lorcast.io";
const PICTURES = `https://${HOST}/card/digital/`;
const CARD = "crd_[0-9a-f]{32}";
/** The query is a bare timestamp of the picture's last change */
const CHANGED = { "": "^[0-9]{9,11}$" };

/** Every printing in one response. The API allows browser requests (CORS); the picture host does not, hence the relay. */
export const CARD_LIST = "https://api.lorcast.com/v0/cards/search?q=c%3E%3D0&unique=prints";

/** "full" is a JPEG up to 1468 x 2048 px; "large" (674 x 940) and "normal" (488 x 681) are AVIF. */
export const pictureAddress = (size: "full" | "large" | "normal", id: string, changed: string) =>
    `${PICTURES}${size}/${id}.${size === "full" ? "jpg" : "avif"}?${changed}`;

const FULL = new RegExp(`^${PICTURES.replace(/\./g, "\\.")}full/(${CARD})\\.jpg\\?(\\d+)$`);

export const lorcast: PictureSourceInfo = {
    id: LORCAST,
    name: "Lorcast",
    site: "https://lorcast.com",
    goodFor: "Large English pictures of every set, with enchanted, epic, iconic and promo cards. The bleed is added for you.",
    accent: "#7c3aed",
    needsServer: false,
    bleed: "none",
    group: "catalogue",
    hosts: [HOST],
    owns: (address) => address.startsWith(PICTURES),
    pictureId: (url) => url,
    relay: [
        { host: HOST, path: `^/card/digital/full/${CARD}\\.jpg$`, query: CHANGED, gives: "picture", keep: { days: 30 }, maxBytes: 5_000_000 },
        { host: HOST, path: `^/card/digital/(normal|large)/${CARD}\\.avif$`, query: CHANGED, gives: "picture", keep: { days: 30 }, maxBytes: 2_000_000 },
    ],
    // The card list does not mention the "full" size, so it may be missing; "large" is the largest listed
    alternatives: (address) => {
        const [, id, changed] = FULL.exec(address) ?? [];
        return id ? [pictureAddress("large", id, changed)] : [];
    },
};

const SOURCE_LINK = { label: "Lorcast", url: "https://lorcast.com" };

export const lorcanaIdentity: GameIdentity = {
    id: LORCANA,
    name: "Disney Lorcana",
    knownAs: ["Lorcana"],
    kind: "catalogue",
    usualCardSize: "standard",
    sources: [lorcast],
    notices: {
        pictures: ["Not published, endorsed or approved by Disney or Ravensburger. Pictures: ", SOURCE_LINK, "."],
        about: [
            "Deckcut uses trademarks and/or copyrights associated with Disney Lorcana TCG, used under Ravensburger’s Community Code Policy. "
            + "We are expressly prohibited from charging you to use or access this content. "
            + "Deckcut is not published, endorsed, or specifically approved by Disney or Ravensburger. Card data and pictures: ", SOURCE_LINK,
            ". Printed cards are for personal playtesting only, not for sale.",
        ],
    },
};
