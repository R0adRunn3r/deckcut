import type { GameId, GameIdentity, PictureSourceInfo, SourceId } from "../types";

export const RIFTBOUND: GameId = "riftbound";
export const RIFTCODEX: SourceId = "riftcodex";

const HOST = "cmsassets.rgpub.io";
const FOLDER = "/sanity/images/dsfx7636/game_data_live/";
const PICTURES = `https://${HOST}${FOLDER}`;
const SITE = "https://riftcodex.com";

/** Thumbnail widths in px, for portrait and landscape pictures. */
const STANDING = 372;
const LYING = 520;
export const SMALL_WIDTH = STANDING;

/** `file` is a name like "0a1b…-744x1039". */
export const pictureAddress = (size: "full" | "thumb", file: string, isLying = false) =>
    `${PICTURES}${file}.png?accountingTag=RB${size === "thumb" ? `&w=${isLying ? LYING : STANDING}&fm=webp` : ""}`;

export const riftcodex: PictureSourceInfo = {
    id: RIFTCODEX,
    name: "RiftCodex",
    site: SITE,
    goodFor: "The publisher's own English pictures, with alternate art, overnumbered and signed cards. A new set can take a while to appear.",
    accent: "#0369a1",
    needsServer: false,
    bleed: "none",
    group: "catalogue",
    hosts: [HOST],
    owns: (address) => address.startsWith(PICTURES),
    pictureId: (url) => url,
    // The host does not answer browsers. File names are content hashes, so a file never changes.
    relay: [{
        host: HOST,
        path: `^${FOLDER}[0-9a-f]{40}-[0-9]{3,4}x[0-9]{3,4}\\.png$`,
        query: { accountingTag: "^RB$", w: `^(${STANDING}|${LYING})$`, fm: "^webp$" },
        gives: "picture",
        keep: { days: 365 },
        maxBytes: 5_000_000,
    }],
    // Battlefields are landscape. Where the publisher shows them upright, their top is at the left.
    turnsLandscape: 270,
};

/** Wording required by the publisher's policy. */
const STATEMENT = "Deckcut was created under Riot Games' \"Legal Jibber Jabber\" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.";
const CREDIT = { label: "RiftCodex", url: SITE };

export const riftboundIdentity: GameIdentity = {
    id: RIFTBOUND,
    name: "Riftbound",
    knownAs: [],
    kind: "catalogue",
    usualCardSize: "standard",
    sources: [riftcodex],
    notices: {
        pictures: [`${STATEMENT} Card data: `, CREDIT, "."],
        about: [`${STATEMENT} Card data: `, CREDIT, ". Printed cards are for personal playtesting only, not for sale."],
    },
};
