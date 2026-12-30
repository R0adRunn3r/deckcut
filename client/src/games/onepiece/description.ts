import type { GameId, GameIdentity, PictureSourceInfo, SourceId } from "../types";

export const ONE_PIECE: GameId = "onepiece";
export const OPTCG_API: SourceId = "optcgapi";

const HOST = "optcgapi.com";
export const PICTURES = `https://${HOST}/media/static/Card_Images/`;
/** Booster sets, starter decks, promos, DON!! cards. bulk.ts relies on the order. */
export const CARD_LISTS = ["allSetCards", "allSTCards", "allPromos", "allDonCards"].map((list) => `https://${HOST}/api/${list}/`);

/** Regular expression source for a printed card number: "OP01-016", "ST01-012", "EB04-058", "PRB02-008", "P-001" */
export const NUMBER = "(?:[A-Z]{2,4}\\d{2}|P)-\\d{3}";

export const optcgApi: PictureSourceInfo = {
    id: OPTCG_API,
    name: "OPTCG API",
    site: "https://optcgapi.com",
    goodFor: "English pictures of every set, with alternate art and promotion cards. The pictures the publisher gives out carry the word SAMPLE. The bleed is added for you.",
    accent: "#b91c1c",
    needsServer: false,
    bleed: "none",
    group: "catalogue",
    hosts: [HOST],
    owns: (address) => address.startsWith(PICTURES),
    pictureId: (url) => url,
    relay: [
        { host: HOST, path: "^/media/static/Card_Images/[A-Za-z0-9_.\\-]{1,120}\\.(jpg|png)$", gives: "picture", keep: { days: 30 }, maxBytes: 4_000_000 },
        { host: HOST, path: "^/api/(allSetCards|allSTCards|allPromos|allDonCards)/$", gives: "json", keep: { days: 1 }, maxBytes: 8_000_000, orDirect: true },
    ],
};

const SOURCE_LINK = { label: "OPTCG API", url: "https://optcgapi.com" };

export const onePieceIdentity: GameIdentity = {
    id: ONE_PIECE,
    name: "One Piece Card Game",
    knownAs: ["OPTCG"],
    kind: "catalogue",
    usualCardSize: "standard",
    sources: [optcgApi],
    notices: {
        pictures: ["Card data and pictures: ", SOURCE_LINK, ". © Eiichiro Oda/Shueisha, Toei Animation, Bandai. For personal playtesting, not for sale or tournament use."],
        about: [
            "Card data and pictures: ", SOURCE_LINK,
            ". ONE PIECE Card Game © Eiichiro Oda/Shueisha, Toei Animation, Bandai. Deckcut is not produced, endorsed or supported by Bandai. Printed cards are for personal playtesting: not for sale, and not for tournament use.",
        ],
    },
};
